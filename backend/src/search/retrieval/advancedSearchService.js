'use strict';

/**
 * Advanced Multi-Channel Product Search & Retrieval Service (Phase 2B.4)
 *
 * Orchestrates the complete bounded search pipeline:
 * 1. Parse customer query via Phase 2B.3 `understandQuery()`.
 * 2. Build bounded multi-channel plan (`retrievalPlanner.js`).
 * 3. Stream lightweight candidates via cursor with explicit batch, scan, merged, and CPU budgets.
 * 4. Resolve trustworthy metadata (`metadataResolver.js` — ignores stale stored taxonomy).
 * 5. Enforce hard constraints & joint purchasable variants (`eligibilityAndConstraintEvaluator.js`).
 * 6. Rank deterministically (`relevanceRanker.js`).
 * 7. Paginate and hydrate ONLY final selected document IDs with authoritative eligibility revalidation.
 *
 * Strictly offline-testable; relies only on injected ProductModel / models.
 */

const { understandQuery } = require('../query/queryUnderstandingService');
const {
  ADVANCED_RETRIEVAL_BUDGETS,
  CURRENT_SEARCH_CONTRACT_VERSION,
  SearchBudgetExceededError,
  SearchClientAbortedError,
  createRequestDeadline
} = require('./searchConfig');
const {
  ADVANCED_CANDIDATE_PROJECTION,
  buildRetrievalPlan
} = require('./retrievalPlanner');
const { resolveCandidateMetadata } = require('./metadataResolver');
const { evaluateCandidateEligibilityAndConstraints } = require('./eligibilityAndConstraintEvaluator');
const { evaluateVariantConstraints, buildSearchMatchMeta } = require('./variantConstraintEvaluator');
const { computeCandidateRelevanceScore, rankAdvancedCandidates } = require('./relevanceRanker');
const { damerauLevenshtein } = require('../query/spellingCorrectionService');
const { normalizeSearchText } = require('../enrichment/normalizer');

async function closeCursorQuietly(cursor) {
  if (!cursor || typeof cursor.close !== 'function') return;
  try {
    await cursor.close();
  } catch {
    // Ignore close errors cleanly
  }
}

function combineAndFilters(baseFilter = {}, extraClause = null) {
  if (!extraClause || typeof extraClause !== 'object' || Object.keys(extraClause).length === 0) {
    return baseFilter;
  }
  const existingAnd = Array.isArray(baseFilter.$and) ? [...baseFilter.$and] : [];
  const rest = { ...baseFilter };
  delete rest.$and;
  const parts = [];
  if (Object.keys(rest).length > 0) parts.push(rest);
  parts.push(...existingAnd, extraClause);
  return { $and: parts };
}

/**
 * Streams, filters, and ranks compact eligible candidates using bounded budgets.
 */
async function collectQualifiedRankedEntries({
  ProductModel,
  baseProductFilter,
  frame,
  plan,
  shopMap = {},
  shopDistanceMap = {},
  cleanSort = 'distance_asc',
  budgets = ADVANCED_RETRIEVAL_BUDGETS,
  deadline = null,
  req = null,
  res = null,
  signal = null
}) {
  if (plan.shouldSkipDatabase) {
    return {
      rankedEntries: [],
      diagnostics: {
        examinedCount: 0,
        mergedCount: 0,
        rejectedConstraintCount: 0,
        metadataRecomputedCount: 0,
        staleMetaIgnoredCount: 0,
        dbCursorQueriesExecuted: 0
      },
      clientAborted: false
    };
  }

  const activeDeadline = deadline || createRequestDeadline(budgets.REQUEST_DEADLINE_MS);
  activeDeadline.assertWithinBudget('stage1_start');

  const startMs = Date.now();
  let examinedCount = 0;
  let rejectedConstraintCount = 0;
  let metadataRecomputedCount = 0;
  let staleMetaIgnoredCount = 0;
  let dbCursorQueriesExecuted = 0;
  let clientAborted = Boolean(signal?.aborted || req?.aborted);
  const seenIds = new Set();
  const compactAccepted = [];

  const onClientClose = () => {
    if (signal?.aborted || req?.aborted || (res && !res.writableEnded)) {
      clientAborted = true;
    }
  };
  if (res && typeof res.on === 'function') {
    res.on('close', onClientClose);
  }
  if (req && typeof req.on === 'function') {
    req.on('aborted', onClientClose);
  }
  if (signal && typeof signal.addEventListener === 'function') {
    signal.addEventListener('abort', onClientClose, { once: true });
  }

  const scanCursor = async (mongoFilter, maxScan) => {
    activeDeadline.assertWithinBudget('stage1_cursor_open');
    if (clientAborted) return;
    dbCursorQueriesExecuted += 1;
    let cursor = null;
    try {
      const mongoTimeoutMs = activeDeadline.remainingMongoMs(25, budgets.QUERY_MAX_TIME_MS);
      cursor = ProductModel.find(mongoFilter)
        .sort({ _id: 1 })
        .select(ADVANCED_CANDIDATE_PROJECTION)
        .batchSize(budgets.CANDIDATE_BATCH_SIZE)
        .maxTimeMS(mongoTimeoutMs)
        .lean()
        .cursor({ batchSize: budgets.CANDIDATE_BATCH_SIZE });

      while (true) {
        if (clientAborted) break;
        if (examinedCount > 0 && examinedCount % 25 === 0) {
          activeDeadline.assertWithinBudget('stage1_cursor_loop');
          if (Date.now() - startMs > budgets.CPU_BUDGET_MS) {
            throw new SearchBudgetExceededError(
              'Search query exceeded CPU processing budget.',
              { reason: 'cpu_budget_exceeded', cpuBudgetMs: budgets.CPU_BUDGET_MS, examinedCount }
            );
          }
        }

        const doc = await cursor.next();
        if (doc === null || doc === undefined) break;

        examinedCount += 1;
        if (examinedCount > maxScan) {
          throw new SearchBudgetExceededError(
            'Search query exceeded maximum scan budget. Please narrow your query.',
            { reason: 'scan_budget_exceeded', maxScan, examinedCount }
          );
        }

        const idStr = String(doc._id || '');
        if (!idStr || seenIds.has(idStr)) continue;

        const sId = doc.shop?._id ? String(doc.shop._id) : (doc.shop ? String(doc.shop) : '');
        const shopMeta = shopMap[sId];
        const enrichedCand = shopMeta ? { ...doc, shop: shopMeta } : doc;

        const resolvedMeta = resolveCandidateMetadata(enrichedCand);
        if (resolvedMeta.metadataSource.includes('recomputed') || resolvedMeta.metadataSource === 'ambiguous') {
          metadataRecomputedCount += 1;
        }
        if (resolvedMeta.staleMetaIgnored) {
          staleMetaIgnoredCount += 1;
        }

        // For non-dictionary pure unknown-token fuzzy fallback, check edit distance in-memory cleanly
        if (plan.allowBoundedFuzzyFallback && mongoFilter === baseProductFilter) {
          const nameWords = normalizeSearchText(doc.name || '').split(/\s+/).filter((w) => w.length >= 4);
          const qWords = (frame.unresolvedTerms || []).filter((t) => t.length >= 4);
          const fuzzyHit = qWords.some((qt) =>
            nameWords.some((nw) => damerauLevenshtein(qt, nw) <= (qt.length >= 7 ? 2 : 1))
          );
          if (!fuzzyHit) continue;
        }

        const elig = evaluateCandidateEligibilityAndConstraints(enrichedCand, resolvedMeta, frame);
        if (!elig.passed) {
          rejectedConstraintCount += 1;
          continue;
        }

        seenIds.add(idStr);
        if (compactAccepted.length >= budgets.MAX_MERGED_CANDIDATES) {
          throw new SearchBudgetExceededError(
            'Search matched more candidates than the single-request merge budget permits. Please filter by category or price.',
            { reason: 'merged_candidate_budget_exceeded', cap: budgets.MAX_MERGED_CANDIDATES }
          );
        }

        const distanceKm = shopDistanceMap[sId] !== undefined ? shopDistanceMap[sId] : null;
        const rel = computeCandidateRelevanceScore({
          product: enrichedCand,
          meta: resolvedMeta,
          frame,
          distanceKm
        });

        compactAccepted.push({
          idStr,
          _id: doc._id,
          name: String(doc.name || ''),
          score: rel.totalScore,
          tierScore: rel.tierScore,
          matchedTier: rel.matchedTier,
          evidenceReasons: rel.evidenceReasons,
          metadataSource: resolvedMeta.metadataSource,
          primaryTaxonomyId: resolvedMeta.primaryTaxonomyId,
          matchedVariant: elig.variantEval?.bestOption || null,
          effectiveMinPrice: elig.variantEval?.effectiveMinPrice ?? Number(doc.retailPrice ?? doc.price ?? 0),
          basePrice: Number(doc.retailPrice ?? doc.price ?? 0),
          soldCount: Number(doc.soldCount || 0),
          distanceKm
        });
      }
    } finally {
      await closeCursorQuietly(cursor);
    }
  };

  try {
    const primaryMongoFilter = combineAndFilters(baseProductFilter, plan.mongoCandidateClause);
    await scanCursor(primaryMongoFilter, budgets.PRIMARY_MAX_SCAN_DOCS);

    if (!clientAborted && compactAccepted.length === 0 && plan.allowBoundedFuzzyFallback) {
      await scanCursor(baseProductFilter, budgets.FUZZY_MAX_SCAN_DOCS);
    }
  } finally {
    if (res && typeof res.removeListener === 'function') {
      res.removeListener('close', onClientClose);
    }
    if (req && typeof req.removeListener === 'function') {
      req.removeListener('aborted', onClientClose);
    }
    if (signal && typeof signal.removeEventListener === 'function') {
      signal.removeEventListener('abort', onClientClose);
    }
  }

  activeDeadline.assertWithinBudget('ranking');
  const rankedEntries = rankAdvancedCandidates(compactAccepted, cleanSort);

  return {
    rankedEntries,
    diagnostics: {
      examinedCount,
      mergedCount: compactAccepted.length,
      rejectedConstraintCount,
      metadataRecomputedCount,
      staleMetaIgnoredCount,
      dbCursorQueriesExecuted,
      activeChannels: plan.activeChannels,
      elapsedMs: activeDeadline.elapsedMs()
    },
    clientAborted
  };
}

function shouldAttachMatchMeta(clientSearchContract) {
  return clientSearchContract === CURRENT_SEARCH_CONTRACT_VERSION;
}

async function resolveLiveParentsForHydratedDocs({
  hydratedDocs,
  ShopModel,
  TownModel,
  fallbackShopMap,
  fallbackTownMap,
  deadline
}) {
  const uniqueShopIds = [];
  const uniqueTownIds = [];
  const seenShops = new Set();
  const seenTowns = new Set();

  for (const doc of hydratedDocs) {
    const sId = doc.shop?._id ? String(doc.shop._id) : (doc.shop ? String(doc.shop) : '');
    const tId = doc.town?._id ? String(doc.town._id) : (doc.town ? String(doc.town) : '');
    if (sId && !seenShops.has(sId)) {
      seenShops.add(sId);
      uniqueShopIds.push(doc.shop?._id || doc.shop);
    }
    if (tId && !seenTowns.has(tId)) {
      seenTowns.add(tId);
      uniqueTownIds.push(doc.town?._id || doc.town);
    }
  }

  let liveShopMap = fallbackShopMap || {};
  let liveTownMap = fallbackTownMap || {};

  if (ShopModel && uniqueShopIds.length > 0 && typeof ShopModel.find === 'function') {
    deadline.assertWithinBudget('stage2_parent_shops');
    const freshShops = await ShopModel.find({ _id: { $in: uniqueShopIds }, isActive: true })
      .select('_id name category location isAcceptingOrders town')
      .maxTimeMS(deadline.remainingMongoMs(25, ADVANCED_RETRIEVAL_BUDGETS.QUERY_MAX_TIME_MS))
      .lean();
    liveShopMap = {};
    for (const s of freshShops) {
      liveShopMap[String(s._id)] = s;
      const stId = s.town?._id ? String(s.town._id) : (s.town ? String(s.town) : '');
      if (stId && !seenTowns.has(stId)) {
        seenTowns.add(stId);
        uniqueTownIds.push(s.town?._id || s.town);
      }
    }
  }

  if (TownModel && uniqueTownIds.length > 0 && typeof TownModel.find === 'function') {
    deadline.assertWithinBudget('stage2_parent_towns');
    const freshTowns = await TownModel.find({ _id: { $in: uniqueTownIds }, isActive: true })
      .select('_id name district')
      .maxTimeMS(deadline.remainingMongoMs(25, ADVANCED_RETRIEVAL_BUDGETS.QUERY_MAX_TIME_MS))
      .lean();
    liveTownMap = {};
    for (const t of freshTowns) {
      liveTownMap[String(t._id)] = t;
    }
  }

  return { liveShopMap, liveTownMap };
}

/**
 * Full execution for GET /api/products when ADVANCED_SEARCH_V2_ENABLED is true.
 */
async function executeAdvancedProductSearch({
  ProductModel,
  ShopModel = null,
  TownModel = null,
  applyPublicCatalogFilter,
  attachShopAndTownRefs,
  sanitizeProduct,
  hydrationSelect,
  activeShopIds,
  activeTownIds,
  shopMap,
  townMap,
  shopDistanceMap,
  productFilter,
  rawSearch,
  cleanSort,
  parsedPage,
  parsedLimit,
  budgets = ADVANCED_RETRIEVAL_BUDGETS,
  deadline = null,
  clientSearchContract = 'compat',
  req = null,
  res = null,
  signal = null
}) {
  const activeDeadline = deadline || createRequestDeadline(budgets.REQUEST_DEADLINE_MS);
  activeDeadline.assertWithinBudget('query_understanding');

  const safeLimit = Math.min(budgets.MAX_PAGE_LIMIT, Math.max(1, Number(parsedLimit) || 20));
  const safePage = Math.max(1, Number(parsedPage) || 1);
  const skipOffset = (safePage - 1) * safeLimit;
  const isOffsetSafe = Number.isSafeInteger(skipOffset) && skipOffset >= 0;

  const frame = understandQuery(rawSearch);
  if (frame.interpretationStatus === 'invalid' || frame.interpretationStatus === 'conflicting_constraints') {
    return {
      frame,
      data: [],
      pagination: { page: safePage, limit: safeLimit, total: 0, totalPages: 0 },
      diagnostics: { skipped: true, reason: frame.interpretationStatus, elapsedMs: activeDeadline.elapsedMs() },
      clientAborted: false
    };
  }

  const plan = buildRetrievalPlan(frame, { isSuggestions: false });
  const collected = await collectQualifiedRankedEntries({
    ProductModel,
    baseProductFilter: productFilter,
    frame,
    plan,
    shopMap,
    shopDistanceMap,
    cleanSort,
    budgets,
    deadline: activeDeadline,
    req,
    res,
    signal
  });

  if (collected.clientAborted || signal?.aborted) {
    return {
      frame,
      data: [],
      pagination: { page: safePage, limit: safeLimit, total: 0, totalPages: 0 },
      diagnostics: collected.diagnostics,
      clientAborted: true
    };
  }

  const total = collected.rankedEntries.length;
  const totalPages = Math.ceil(total / safeLimit);

  if (!isOffsetSafe || skipOffset >= total) {
    return {
      frame,
      data: [],
      pagination: { page: safePage, limit: safeLimit, total, totalPages },
      diagnostics: collected.diagnostics,
      clientAborted: false
    };
  }

  const pageEntries = collected.rankedEntries.slice(skipOffset, skipOffset + safeLimit);
  const pageIds = pageEntries.map((e) => e._id);

  activeDeadline.assertWithinBudget('stage2_hydration');
  const hydratedDocs = pageIds.length > 0
    ? await ProductModel.find(
        applyPublicCatalogFilter({
          _id: { $in: pageIds },
          shop: { $in: activeShopIds },
          town: { $in: activeTownIds },
          isAvailable: true,
          stock: { $gt: 0 }
        })
      )
        .select(hydrationSelect)
        .maxTimeMS(activeDeadline.remainingMongoMs(25, budgets.QUERY_MAX_TIME_MS))
        .limit(pageIds.length)
        .lean()
    : [];

  const { liveShopMap, liveTownMap } = await resolveLiveParentsForHydratedDocs({
    hydratedDocs,
    ShopModel,
    TownModel,
    fallbackShopMap: shopMap,
    fallbackTownMap: townMap,
    deadline: activeDeadline
  });

  const byId = new Map(hydratedDocs.map((d) => [String(d._id), d]));
  const data = [];
  const rankedEvidence = [];
  let parentEligibilityDroppedCount = 0;
  const attachMatchMeta = shouldAttachMatchMeta(clientSearchContract);

  for (const entry of pageEntries) {
    if (activeDeadline.isExpired()) {
      activeDeadline.assertWithinBudget('stage2_serialization');
    }
    const doc = byId.get(entry.idStr);
    if (!doc) continue;

    const sId = doc.shop?._id ? String(doc.shop._id) : (doc.shop ? String(doc.shop) : '');
    const tId = doc.town?._id ? String(doc.town._id) : (doc.town ? String(doc.town) : '');
    if (!liveShopMap[sId] || !liveTownMap[tId]) {
      parentEligibilityDroppedCount += 1;
      continue;
    }

    const enriched = attachShopAndTownRefs(doc, liveShopMap, liveTownMap);

    // Final hydration revalidation against authoritative hydrated price, variant stock & constraints
    const freshVariantEval = evaluateVariantConstraints(enriched, frame);
    if (!freshVariantEval.passed || !freshVariantEval.bestOption) {
      continue;
    }

    const dto = sanitizeProduct(enriched, entry.distanceKm);
    if (attachMatchMeta) {
      const searchMatchMeta = buildSearchMatchMeta(enriched, frame, freshVariantEval);
      if (searchMatchMeta) {
        dto.searchMatchMeta = searchMatchMeta;
      }
    }
    data.push(dto);

    rankedEvidence.push({
      id: entry.idStr,
      name: doc.name,
      score: entry.score,
      matchedTier: entry.matchedTier,
      metadataSource: entry.metadataSource,
      primaryTaxonomyId: entry.primaryTaxonomyId,
      matchedVariant: freshVariantEval.bestOption.variantLabel || null,
      effectiveMinPrice: freshVariantEval.effectiveMinPrice,
      evidenceReasons: entry.evidenceReasons
    });
  }

  return {
    frame,
    data,
    pagination: { page: safePage, limit: safeLimit, total, totalPages },
    diagnostics: {
      ...collected.diagnostics,
      hydratedCount: hydratedDocs.length,
      parentEligibilityDroppedCount,
      clientSearchContract,
      matchMetaAttached: attachMatchMeta,
      elapsedMs: activeDeadline.elapsedMs(),
      rankedEvidence
    },
    clientAborted: false
  };
}

/**
 * Compatible suggestions pipeline for GET /api/products/suggestions when enabled.
 * Preserves existing suggestion DTO fields & case-insensitive name deduplication.
 */
async function executeAdvancedSuggestions({
  ProductModel,
  ShopModel = null,
  TownModel = null,
  applyPublicCatalogFilter,
  suggestionsSelect,
  activeShopIds,
  activeTownIds,
  shopMap,
  townMap = {},
  shopDistanceMap,
  baseFilter,
  rawQuery,
  parsedLimit = 8,
  budgets = ADVANCED_RETRIEVAL_BUDGETS,
  deadline = null,
  req = null,
  res = null,
  signal = null
}) {
  const activeDeadline = deadline || createRequestDeadline(budgets.SUGGESTIONS_DEADLINE_MS);
  activeDeadline.assertWithinBudget('suggestions_query_understanding');

  const frame = understandQuery(rawQuery);
  if (frame.interpretationStatus === 'invalid' || frame.interpretationStatus === 'conflicting_constraints') {
    return {
      frame,
      data: [],
      diagnostics: { skipped: true, reason: frame.interpretationStatus },
      clientAborted: false
    };
  }

  const plan = buildRetrievalPlan(frame, { isSuggestions: true });
  const collected = await collectQualifiedRankedEntries({
    ProductModel,
    baseProductFilter: baseFilter,
    frame,
    plan,
    shopMap,
    shopDistanceMap,
    cleanSort: 'distance_asc',
    budgets,
    deadline: activeDeadline,
    req,
    res,
    signal
  });

  if (collected.clientAborted || signal?.aborted) {
    return { frame, data: [], diagnostics: collected.diagnostics, clientAborted: true };
  }

  const seenNames = new Set();
  const winners = [];
  for (const entry of collected.rankedEntries) {
    const clean = entry.name.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seenNames.has(key)) continue;
    seenNames.add(key);
    winners.push(entry);
    if (winners.length >= parsedLimit) break;
  }

  if (winners.length === 0) {
    return { frame, data: [], diagnostics: collected.diagnostics, clientAborted: false };
  }

  activeDeadline.assertWithinBudget('suggestions_stage2_hydration');
  const winnerIds = winners.map((w) => w._id);
  const hydrated = await ProductModel.find(
    applyPublicCatalogFilter({
      _id: { $in: winnerIds },
      shop: { $in: activeShopIds },
      town: { $in: activeTownIds },
      isAvailable: true,
      stock: { $gt: 0 }
    })
  )
    .select(suggestionsSelect)
    .maxTimeMS(activeDeadline.remainingMongoMs(25, budgets.QUERY_MAX_TIME_MS))
    .limit(winnerIds.length)
    .lean();

  const { liveShopMap, liveTownMap } = await resolveLiveParentsForHydratedDocs({
    hydratedDocs: hydrated,
    ShopModel,
    TownModel,
    fallbackShopMap: shopMap,
    fallbackTownMap: townMap,
    deadline: activeDeadline
  });

  const byId = new Map(hydrated.map((d) => [String(d._id), d]));
  const suggestions = [];
  for (const w of winners) {
    const p = byId.get(w.idStr);
    if (!p) continue;
    const sId = p.shop?._id ? p.shop._id.toString() : (p.shop ? p.shop.toString() : '');
    const sMeta = liveShopMap[sId];
    if (!sMeta) continue;
    const tId = p.town?._id
      ? p.town._id.toString()
      : (p.town ? p.town.toString() : (sMeta.town?._id ? String(sMeta.town._id) : (sMeta.town ? String(sMeta.town) : '')));
    if (TownModel && (!tId || !liveTownMap[tId])) continue;

    const cleanName = (p.name || '').trim();
    if (!cleanName) continue;
    const resolvedPrice = p.retailPrice !== undefined ? p.retailPrice : p.price;

    suggestions.push({
      id: p._id.toString(),
      name: cleanName,
      category: p.category,
      image: p.imageUrl || p.image || '',
      price: resolvedPrice,
      unit: p.unit || '',
      shopName: sMeta?.name || p.shop?.name || '',
      shopIsAcceptingOrders: (sMeta ? sMeta.isAcceptingOrders : p.shop?.isAcceptingOrders) !== false,
      distanceKm: w.distanceKm
    });
  }

  return {
    frame,
    data: suggestions,
    diagnostics: {
      ...collected.diagnostics,
      elapsedMs: activeDeadline.elapsedMs()
    },
    clientAborted: false
  };
}

module.exports = {
  executeAdvancedProductSearch,
  executeAdvancedSuggestions,
  collectQualifiedRankedEntries
};
