const router = require('express').Router();
const mongoose = require('mongoose');
const Product = require('../models/Product');
const Shop = require('../models/Shop');
const Town = require('../models/Town');
const Review = require('../models/Review');
const { auth, allow } = require('../middleware');
const { isValidCoordinate, calculateDistanceKm } = require('../utils/geo');
const { getRoadDistanceAndDuration } = require('../services/googleRoutesService');
const {
  SEARCH_RESOURCE_LIMITS,
  SEARCH_CANDIDATE_PROJECTION,
  SEARCH_PUBLIC_HYDRATION_SELECT,
  SUGGESTIONS_HYDRATION_SELECT,
  buildCompactRankEntry,
  analyzeSearchQuery,
  buildCandidateMongoFilter,
  scoreProductMatch,
  rankSearchResults,
  normalizeText
} = require('../services/productSearchService');
const {
  ADVANCED_RETRIEVAL_BUDGETS,
  isAdvancedSearchEnabled,
  shouldUseAdvancedSearchForRequest,
  resolveClientSearchContract,
  createRequestDeadline,
  SearchBudgetExceededError,
  SearchTemporarilyBusyError,
  SearchClientAbortedError
} = require('../search/retrieval/searchConfig');
const { defaultSearchAdmissionController } = require('../search/retrieval/searchAdmissionController');
const { defaultSearchTelemetry } = require('../search/retrieval/searchTelemetryService');
const {
  executeAdvancedProductSearch,
  executeAdvancedSuggestions
} = require('../search/retrieval/advancedSearchService');
const { understandQuery } = require('../search/query/queryUnderstandingService');
const {
  prepareProductCreationMetadata,
  prepareProductUpdateLifecycle,
  executePostUpdateMetadataSync
} = require('../search/enrichment/productMetadataLifecycleService');

class SearchResourceBudgetError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'SearchResourceBudgetError';
    this.status = 503;
    this.code = 'SEARCH_RESOURCE_BUDGET_EXCEEDED';
    this.details = details;
  }
}

async function closeCursorSafely(cursor) {
  if (!cursor || typeof cursor.close !== 'function') return;
  try {
    await cursor.close();
  } catch {
    // Best-effort cleanup; preserve primary execution outcome/error
  }
}

function attachShopAndTownRefs(doc, shopMap = {}, townMap = {}) {
  if (!doc || typeof doc !== 'object') return doc;
  const sId = doc.shop?._id ? String(doc.shop._id) : (doc.shop ? String(doc.shop) : '');
  const tId = doc.town?._id ? String(doc.town._id) : (doc.town ? String(doc.town) : '');
  return {
    ...doc,
    shop: shopMap[sId] || doc.shop,
    town: townMap[tId] || doc.town
  };
}

function combineMongoFilters(baseFilter = {}, extraClause = {}) {
  const cleanExtra = extraClause && typeof extraClause === 'object' ? extraClause : {};
  const extraKeys = Object.keys(cleanExtra);
  if (extraKeys.length === 0) return baseFilter;
  const baseKeys = Object.keys(baseFilter);
  const hasConflict = extraKeys.some((k) => k in baseFilter);
  if (!hasConflict && !('catalogSource' in cleanExtra)) {
    return { ...baseFilter, ...cleanExtra };
  }
  const existingAnd = Array.isArray(baseFilter.$and) ? [...baseFilter.$and] : [];
  const baseRest = { ...baseFilter };
  delete baseRest.$and;
  const andParts = [];
  if (baseKeys.length > 0 && Object.keys(baseRest).length > 0) andParts.push(baseRest);
  andParts.push(...existingAnd, cleanExtra);
  return { $and: andParts };
}

/**
 * Streams lightweight search candidates deterministically via a bounded MongoDB cursor,
 * scoring candidates incrementally per batch so full Product documents are never held in memory.
 */
async function streamScoredCandidates({
  filter,
  queryInfo,
  allowFuzzy,
  shopMap = {},
  shopDistanceMap = {},
  maxScanDocs = SEARCH_RESOURCE_LIMITS.PRIMARY_MAX_SCAN_DOCS,
  cpuBudgetMs = SEARCH_RESOURCE_LIMITS.CPU_TIME_BUDGET_MS,
  batchSize = SEARCH_RESOURCE_LIMITS.CANDIDATE_BATCH_SIZE,
  maxTimeMS = SEARCH_RESOURCE_LIMITS.QUERY_MAX_TIME_MS,
  deadline = null,
  req = null,
  res = null
}) {
  const scoredEntries = [];
  let examinedCount = 0;
  let clientAborted = Boolean(req?.aborted);
  const startMs = Date.now();

  const onClientClose = () => {
    if (req?.aborted || (res && !res.writableEnded)) {
      clientAborted = true;
    }
  };
  if (res && typeof res.on === 'function') {
    res.on('close', onClientClose);
  }
  if (req && typeof req.on === 'function') {
    req.on('aborted', onClientClose);
  }

  let cursor = null;
  try {
    if (deadline) deadline.assertWithinBudget('legacy_cursor_open');
    const mongoTimeoutMs = deadline
      ? deadline.remainingMongoMs(25, maxTimeMS)
      : maxTimeMS;
    cursor = Product.find(filter)
      .sort({ _id: 1 })
      .select(SEARCH_CANDIDATE_PROJECTION)
      .batchSize(batchSize)
      .maxTimeMS(mongoTimeoutMs)
      .lean()
      .cursor({ batchSize });

    while (true) {
      if (clientAborted) break;

      if (deadline && examinedCount > 0 && examinedCount % 25 === 0) {
        deadline.assertWithinBudget('legacy_cursor_loop');
      }

      const doc = await cursor.next();
      if (doc === null || doc === undefined) break;

      examinedCount += 1;
      if (examinedCount > maxScanDocs) {
        throw new SearchResourceBudgetError(
          'Search query exceeded maximum scan budget. Please use more specific search terms.',
          { reason: 'scan_budget_exceeded', maxScanDocs, examinedCount }
        );
      }

      if (examinedCount % 50 === 0 && Date.now() - startMs > cpuBudgetMs) {
        throw new SearchResourceBudgetError(
          'Search query exceeded processing time budget. Please refine your search terms.',
          { reason: 'cpu_budget_exceeded', cpuBudgetMs, examinedCount }
        );
      }

      const sId = doc.shop?._id ? String(doc.shop._id) : (doc.shop ? String(doc.shop) : '');
      const shopMeta = shopMap[sId];
      const scoringInput = shopMeta
        ? { ...doc, shop: { _id: shopMeta._id, name: shopMeta.name, category: shopMeta.category } }
        : doc;

      const score = scoreProductMatch(scoringInput, queryInfo, { allowFuzzy });
      if (score <= 0) continue;

      const dist = shopDistanceMap[sId] !== undefined ? shopDistanceMap[sId] : null;
      scoredEntries.push(buildCompactRankEntry(doc, score, dist));
    }
  } finally {
    if (res && typeof res.removeListener === 'function') {
      res.removeListener('close', onClientClose);
    }
    if (req && typeof req.removeListener === 'function') {
      req.removeListener('aborted', onClientClose);
    }
    await closeCursorSafely(cursor);
  }

  return {
    scoredEntries,
    examinedCount,
    clientAborted
  };
}

const PUBLIC_CATALOG_ELIGIBILITY_CLAUSE = Object.freeze({
  catalogSource: { $ne: 'shopping_slip_internal' }
});

const MAX_SEARCH_QUERY_LENGTH = 120;
const MAX_SEARCH_TOKENS = 16;
const MAX_CATEGORY_PARAM_LENGTH = 80;

function applyPublicCatalogFilter(filter = {}) {
  const base = filter && typeof filter === 'object' ? { ...filter } : {};
  if ('catalogSource' in base || Array.isArray(base.$and)) {
    const existingAnd = Array.isArray(base.$and) ? [...base.$and] : [];
    delete base.$and;
    existingAnd.push(PUBLIC_CATALOG_ELIGIBILITY_CLAUSE);
    return { ...base, $and: existingAnd };
  }
  return { ...base, ...PUBLIC_CATALOG_ELIGIBILITY_CLAUSE };
}

function validateStringQueryParam(rawVal, paramName, maxLen = MAX_SEARCH_QUERY_LENGTH, maxTokens = null) {
  if (rawVal === undefined || rawVal === null || rawVal === '') {
    return { ok: true, value: '' };
  }
  if (typeof rawVal !== 'string') {
    return { ok: false, status: 400, message: `Invalid ${paramName} parameter format.` };
  }
  const trimmed = rawVal.trim();
  if (trimmed.length > maxLen) {
    return {
      ok: false,
      status: 400,
      message: `${paramName} parameter cannot exceed ${maxLen} characters.`
    };
  }
  if (maxTokens && trimmed) {
    const tokenCount = trimmed.split(/\s+/).filter(Boolean).length;
    if (tokenCount > maxTokens) {
      return {
        ok: false,
        status: 400,
        message: `${paramName} parameter cannot exceed ${maxTokens} words.`
      };
    }
  }
  return { ok: true, value: trimmed };
}

const hasSearchableUnicodeContent = (str) => /[\p{L}\p{N}]/u.test(String(str || ''));

function buildUnicodeLiteralFallbackFilter(rawQuery) {
  const safe = String(rawQuery || '').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (!safe) return null;
  const rx = new RegExp(safe, 'i');
  return {
    $or: [
      { name: rx },
      { category: rx },
      { description: rx }
    ]
  };
}

function findMatchingShopIdsForQuery(shops, queryInfo) {
  if (!Array.isArray(shops) || !queryInfo || !queryInfo.primaryVariants.length) return [];
  const terms = [...queryInfo.primaryVariants];
  if (queryInfo.normalizedPhrase) terms.push(queryInfo.normalizedPhrase);

  return shops
    .filter((s) => {
      const hay = normalizeText(`${s.name || ''} ${s.category || ''}`);
      if (!hay) return false;
      return terms.some((t) => {
        if (t.length <= 3) return ` ${hay} `.includes(` ${t} `) || hay.startsWith(`${t} `);
        return hay.includes(t);
      });
    })
    .map((s) => s._id);
}

function sanitizeVariantList(rawVariants, fallbackWholesale = 0) {
  if (!Array.isArray(rawVariants)) return [];
  return rawVariants
    .filter((v) => v && String(v.label || '').trim() && Number.isFinite(Number(v.price)) && Number(v.price) >= 0)
    .map((v) => ({
      label: String(v.label).trim(),
      price: Number(v.price),
      originalPrice:
        v.originalPrice !== undefined && v.originalPrice !== null && v.originalPrice !== '' && Number(v.originalPrice) >= 0
          ? Number(v.originalPrice)
          : undefined,
      wholesalePrice:
        v.wholesalePrice !== undefined && v.wholesalePrice !== null && v.wholesalePrice !== '' && Number(v.wholesalePrice) >= 0
          ? Number(v.wholesalePrice)
          : fallbackWholesale,
      stock:
        v.stock !== undefined && v.stock !== null && v.stock !== '' && Number(v.stock) >= 0
          ? Number(v.stock)
          : undefined
    }));
}

function sanitizeColorVariantList(rawColorVariants, fallbackWholesale = 0) {
  if (!Array.isArray(rawColorVariants)) return [];
  return rawColorVariants
    .filter((cv) => cv && String(cv.colorName || '').trim() && Number.isFinite(Number(cv.price)) && Number(cv.price) >= 0)
    .map((cv) => {
      const cvWholesale =
        cv.wholesalePrice !== undefined && cv.wholesalePrice !== null && cv.wholesalePrice !== '' && Number(cv.wholesalePrice) >= 0
          ? Number(cv.wholesalePrice)
          : fallbackWholesale;
      const cvImages = Array.isArray(cv.images)
        ? cv.images.map((u) => String(u || '').trim()).filter(Boolean)
        : [];
      return {
        colorName: String(cv.colorName).trim(),
        images: cvImages,
        price: Number(cv.price),
        originalPrice:
          cv.originalPrice !== undefined && cv.originalPrice !== null && cv.originalPrice !== '' && Number(cv.originalPrice) >= 0
            ? Number(cv.originalPrice)
            : undefined,
        wholesalePrice: cvWholesale,
        stock:
          cv.stock !== undefined && cv.stock !== null && cv.stock !== '' && Number(cv.stock) >= 0
            ? Number(cv.stock)
            : undefined,
        variants: sanitizeVariantList(cv.variants, cvWholesale)
      };
    });
}

/**
 * Format a sanitized Product payload for public/customer discovery.
 * Strips sensitive internal costPrice and financial metadata.
 */
function sanitizeProduct(product, distanceKm = null) {
  const shopObj = product.shop && typeof product.shop === 'object'
    ? {
      id: product.shop._id || product.shop.id,
      name: product.shop.name,
      category: product.shop.category,
      address: product.shop.address,
      location: product.shop.location,
      isAcceptingOrders: product.shop.isAcceptingOrders !== false
    }
    : {
      id: product.shop
    };

  const townObj = product.town && typeof product.town === 'object'
    ? {
      id: product.town._id || product.town.id,
      name: product.town.name,
      district: product.town.district
    }
    : {
      id: product.town
    };

  // Universal 5.0-star default rating (real delivered soldCount & ratingCount only; no mock counts)
  const idStr = String(product._id || product.id || product.name || '');
  let hash = 0;
  for (let i = 0; i < idStr.length; i++) {
    hash = (hash << 5) - hash + idStr.charCodeAt(i);
    hash |= 0;
  }
  const abs = Math.abs(hash);
  const defaultRating = 5.0;

  let defaultDelivery = '10 mins';
  if (distanceKm !== null && Number.isFinite(distanceKm)) {
    if (distanceKm < 1.5) defaultDelivery = '10 mins';
    else if (distanceKm < 3.0) defaultDelivery = '12 mins';
    else if (distanceKm < 5.0) defaultDelivery = '15 mins';
    else defaultDelivery = `${Math.round(distanceKm * 4 + 6)} mins`;
  } else {
    const times = ['8 mins', '10 mins', '12 mins', '15 mins'];
    defaultDelivery = times[abs % times.length];
  }

  const resolvedPrice = product.retailPrice !== undefined ? product.retailPrice : product.price;
  const resolvedOriginal = product.originalPrice !== undefined ? product.originalPrice : null;
  const resolvedDiscountPercent =
    resolvedOriginal && resolvedOriginal > resolvedPrice
      ? Math.round(((resolvedOriginal - resolvedPrice) / resolvedOriginal) * 100)
      : 0;
  const resolvedImages = Array.isArray(product.images) && product.images.length > 0
    ? product.images
    : (product.image ? [product.image] : []);
  const resolvedVariants = Array.isArray(product.variants)
    ? product.variants.map((v) => ({
        label: v.label,
        price: Number(v.price),
        originalPrice: v.originalPrice !== undefined && v.originalPrice !== null ? Number(v.originalPrice) : null,
        stock: v.stock !== undefined && v.stock !== null ? Number(v.stock) : null
      }))
    : [];
  const resolvedColorVariants = Array.isArray(product.colorVariants)
    ? product.colorVariants.map((cv) => ({
        colorName: cv.colorName,
        images: Array.isArray(cv.images) ? cv.images.filter(Boolean) : [],
        price: Number(cv.price),
        originalPrice: cv.originalPrice !== undefined && cv.originalPrice !== null ? Number(cv.originalPrice) : null,
        stock: cv.stock !== undefined && cv.stock !== null ? Number(cv.stock) : null,
        variants: Array.isArray(cv.variants)
          ? cv.variants.map((v) => ({
              label: v.label,
              price: Number(v.price),
              originalPrice: v.originalPrice !== undefined && v.originalPrice !== null ? Number(v.originalPrice) : null,
              stock: v.stock !== undefined && v.stock !== null ? Number(v.stock) : null
            }))
          : []
      }))
    : [];

  const formatted = {
    id: product._id || product.id,
    name: product.name,
    category: product.category,
    description: product.description || '',
    unit: product.unit || '1 unit',
    price: resolvedPrice,
    retailPrice: resolvedPrice,
    originalPrice: resolvedOriginal,
    discountPercent: resolvedDiscountPercent,
    stock: product.stock,
    image: product.image || resolvedImages[0] || '',
    images: resolvedImages,
    variants: resolvedVariants,
    defaultColorName: product.defaultColorName || '',
    colorVariants: resolvedColorVariants,
    isAvailable: product.isAvailable,
    openBoxDelivery: Boolean(product.openBoxDelivery),
    isReturnable: Boolean(product.isReturnable),
    rating: product.rating !== undefined && product.rating !== null ? Number(product.rating) : defaultRating,
    ratingCount: Number(product.ratingCount || 0),
    reviewCount: Number(product.reviewCount || product.ratingCount || 0),
    soldCount: Number(product.soldCount || 0),
    deliveryEstimate: product.deliveryEstimate || product.deliveryTime || defaultDelivery,
    deliveryTime: product.deliveryTime || product.deliveryEstimate || defaultDelivery,
    shop: shopObj,
    town: townObj
  };

  if (distanceKm !== null && Number.isFinite(distanceKm)) {
    formatted.distanceKm = distanceKm;
  }

  return formatted;
}

/**
 * GET /api/products/categories
 * Returns distinct available product categories, optionally filtered by town or shop.
 */
router.get('/categories', async (req, res) => {
  try {
    const { townId, shopId } = req.query;
    const filter = { isAvailable: true, stock: { $gt: 0 } };

    if (townId) {
      if (typeof townId !== 'string' || !mongoose.Types.ObjectId.isValid(townId)) {
        return res.status(400).json({ success: false, message: 'Invalid town ID format.' });
      }
      filter.town = new mongoose.Types.ObjectId(townId);
    }

    if (shopId) {
      if (typeof shopId !== 'string' || !mongoose.Types.ObjectId.isValid(shopId)) {
        return res.status(400).json({ success: false, message: 'Invalid shop ID format.' });
      }
      filter.shop = new mongoose.Types.ObjectId(shopId);
    }

    const categories = await Product.distinct('category', applyPublicCatalogFilter(filter));
    const sorted = ['All', ...categories.filter(Boolean).sort((a, b) => a.localeCompare(b))];

    res.json({
      success: true,
      data: sorted
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve product categories.'
    });
  }
});

/**
 * GET /api/products/suggestions
 * Returns live product and category search suggestions matching user query prefix.
 * Strips sensitive data and includes image thumbnail and nearest distance when coords are available.
 */
router.get('/suggestions', async (req, res) => {
  try {
    const { q, townId, lat, lng, limit = 8 } = req.query;
    const qCheck = validateStringQueryParam(q, 'q', MAX_SEARCH_QUERY_LENGTH, MAX_SEARCH_TOKENS);
    if (!qCheck.ok) {
      return res.status(qCheck.status).json({ success: false, message: qCheck.message });
    }
    if (townId !== undefined && townId !== null && townId !== '' && typeof townId !== 'string') {
      return res.status(400).json({ success: false, message: 'Invalid town ID format.' });
    }

    if (!qCheck.value || qCheck.value.length < 2) {
      return res.json({ success: true, data: [] });
    }

    const rawLimitVal = Array.isArray(limit) || (limit && typeof limit === 'object') ? 8 : parseInt(limit, 10);
    const parsedLimit = Math.min(20, Math.max(1, Number.isFinite(rawLimitVal) ? rawLimitVal : 8));

    // Validate coordinates if provided
    let customerLat = null;
    let customerLng = null;
    let hasCoords = false;
    if (
      typeof lat !== 'object' &&
      typeof lng !== 'object' &&
      lat !== undefined &&
      lng !== undefined &&
      isValidCoordinate(lat, lng)
    ) {
      hasCoords = true;
      customerLat = Number(lat);
      customerLng = Number(lng);
    }

    // Resolve active towns
    const activeTownQuery = { isActive: true };
    if (townId && typeof townId === 'string' && mongoose.Types.ObjectId.isValid(townId)) {
      activeTownQuery._id = new mongoose.Types.ObjectId(townId);
    }
    const activeTowns = await Town.find(activeTownQuery).select('_id').lean();
    const activeTownIds = activeTowns.map(t => t._id);

    if (activeTownIds.length === 0) {
      return res.json({ success: true, data: [] });
    }

    // Resolve active shops
    const activeShops = await Shop.find({
      town: { $in: activeTownIds },
      isActive: true
    }).select('_id name category location isAcceptingOrders').lean();

    const activeShopIds = activeShops.map(s => s._id);
    if (activeShopIds.length === 0) {
      return res.json({ success: true, data: [] });
    }

    // Distance & shop lookup maps
    const shopDistanceMap = {};
    const shopMap = {};
    for (const s of activeShops) {
      shopMap[s._id.toString()] = s;
      if (hasCoords && s.location && Array.isArray(s.location.coordinates)) {
        const sLng = s.location.coordinates[0];
        const sLat = s.location.coordinates[1];
        shopDistanceMap[s._id.toString()] = calculateDistanceKm(customerLat, customerLng, sLat, sLng);
      }
    }

    // Pure punctuation/symbols (no letters or digits in any script) must return empty without catalog scan
    if (!hasSearchableUnicodeContent(qCheck.value)) {
      return res.json({ success: true, data: [] });
    }

    const baseFilter = applyPublicCatalogFilter({
      shop: { $in: activeShopIds },
      town: { $in: activeTownIds },
      isAvailable: true,
      stock: { $gt: 0 }
    });

    const suggStartMs = Date.now();
    const contractVersion = resolveClientSearchContract(req);
    const useAdvancedSuggestions = shouldUseAdvancedSearchForRequest(req);
    const suggSurface = useAdvancedSuggestions ? 'suggestions_v2' : 'suggestions_legacy';
    let suggTelemetryRecorded = false;

    try {
      await defaultSearchAdmissionController.withAdmission('suggestions', { req, res }, async () => {
        const suggDeadline = createRequestDeadline(ADVANCED_RETRIEVAL_BUDGETS.SUGGESTIONS_DEADLINE_MS);

        if (useAdvancedSuggestions) {
          try {
            const advSugg = await executeAdvancedSuggestions({
              ProductModel: Product,
              ShopModel: Shop,
              TownModel: Town,
              applyPublicCatalogFilter,
              suggestionsSelect: SUGGESTIONS_HYDRATION_SELECT,
              activeShopIds,
              activeTownIds,
              shopMap,
              shopDistanceMap,
              baseFilter,
              rawQuery: qCheck.value,
              parsedLimit,
              deadline: suggDeadline,
              req,
              res
            });
            if (advSugg.clientAborted) {
              suggTelemetryRecorded = true;
              defaultSearchTelemetry.recordSearchOutcome({
                surface: 'suggestions_v2',
                contractVersion,
                status: 'aborted',
                durationMs: Date.now() - suggStartMs
              });
              return;
            }
            suggTelemetryRecorded = true;
            defaultSearchTelemetry.recordSearchOutcome({
              surface: 'suggestions_v2',
              contractVersion,
              status: 'completed',
              resultCount: advSugg.data.length,
              intentType: advSugg.frame?.intentType,
              activeChannels: advSugg.diagnostics?.activeChannels,
              examinedCount: advSugg.diagnostics?.examinedCount,
              metadataRecomputedCount: advSugg.diagnostics?.metadataRecomputedCount,
              staleMetaIgnoredCount: advSugg.diagnostics?.staleMetaIgnoredCount,
              durationMs: Date.now() - suggStartMs
            });
            res.json({ success: true, data: advSugg.data });
            return;
          } catch (advSuggErr) {
            if (
              advSuggErr instanceof SearchClientAbortedError ||
              advSuggErr instanceof SearchTemporarilyBusyError ||
              advSuggErr instanceof SearchBudgetExceededError
            ) {
              throw advSuggErr;
            }
            let frame = null;
            try { frame = understandQuery(qCheck.value); } catch { frame = null; }
            const hasConstrainedSugg = Boolean(
              frame && (
                frame.priceConstraint ||
                frame.quantityConstraint ||
                (frame.brandTargets && frame.brandTargets.length > 0) ||
                (frame.productLineTargets && frame.productLineTargets.length > 0) ||
                (frame.requiredAttributes && frame.requiredAttributes.length > 0) ||
                (frame.negativeConstraints && frame.negativeConstraints.length > 0) ||
                (frame.excludedTerms && frame.excludedTerms.length > 0)
              )
            );
            if (hasConstrainedSugg || !frame) {
              suggTelemetryRecorded = true;
              defaultSearchTelemetry.recordSearchOutcome({
                surface: 'suggestions_v2',
                contractVersion,
                status: 'error',
                durationMs: Date.now() - suggStartMs
              });
              res.status(500).json({
                success: false,
                message: 'Failed to retrieve constrained search suggestions.'
              });
              return;
            }
          }
        }

        // Legacy query analysis & candidate retrieval (bounded by shared admission & deadline)
        const queryInfo = analyzeSearchQuery(qCheck.value);
        if (!queryInfo.normalizedPhrase) {
          suggDeadline.assertWithinBudget('legacy_suggestions_unicode');
          const unicodeClause = buildUnicodeLiteralFallbackFilter(qCheck.value);
          const unicodeMatches = await Product.find(applyPublicCatalogFilter(combineMongoFilters(baseFilter, unicodeClause)))
            .sort({ _id: 1 })
            .select(SUGGESTIONS_HYDRATION_SELECT)
            .maxTimeMS(suggDeadline.remainingMongoMs(25, SEARCH_RESOURCE_LIMITS.QUERY_MAX_TIME_MS))
            .limit(parsedLimit)
            .lean();
          const uData = unicodeMatches.map((p) => {
            const sId = p.shop?._id ? p.shop._id.toString() : (p.shop ? p.shop.toString() : '');
            const sMeta = shopMap[sId];
            const resolvedPrice = p.retailPrice !== undefined ? p.retailPrice : p.price;
            return {
              id: p._id.toString(),
              name: (p.name || '').trim(),
              category: p.category,
              image: p.imageUrl || p.image || '',
              price: resolvedPrice,
              unit: p.unit || '',
              shopName: sMeta?.name || p.shop?.name || '',
              shopIsAcceptingOrders: (sMeta ? sMeta.isAcceptingOrders : p.shop?.isAcceptingOrders) !== false,
              distanceKm: shopDistanceMap[sId] !== undefined ? shopDistanceMap[sId] : null
            };
          });
          suggTelemetryRecorded = true;
          defaultSearchTelemetry.recordSearchOutcome({
            surface: 'suggestions_legacy',
            contractVersion,
            status: 'completed',
            resultCount: uData.length,
            durationMs: Date.now() - suggStartMs
          });
          res.json({ success: true, data: uData });
          return;
        }

        const matchingShopIds = findMatchingShopIdsForQuery(activeShops, queryInfo);
        const candidateClause = buildCandidateMongoFilter(queryInfo, matchingShopIds);

        const primaryStream = await streamScoredCandidates({
          filter: applyPublicCatalogFilter(combineMongoFilters(baseFilter, candidateClause)),
          queryInfo,
          allowFuzzy: false,
          shopMap,
          shopDistanceMap,
          maxScanDocs: SEARCH_RESOURCE_LIMITS.PRIMARY_MAX_SCAN_DOCS,
          deadline: suggDeadline,
          req,
          res
        });
        if (primaryStream.clientAborted) {
          suggTelemetryRecorded = true;
          defaultSearchTelemetry.recordSearchOutcome({
            surface: 'suggestions_legacy',
            contractVersion,
            status: 'aborted',
            examinedCount: primaryStream.examinedCount,
            durationMs: Date.now() - suggStartMs
          });
          return;
        }

        let totalExamined = primaryStream.examinedCount;
        let scoredEntries = primaryStream.scoredEntries;
        if (primaryStream.examinedCount === 0 && queryInfo.normalizedPhrase.length >= 4) {
          const fuzzyStream = await streamScoredCandidates({
            filter: baseFilter,
            queryInfo,
            allowFuzzy: true,
            shopMap,
            shopDistanceMap,
            maxScanDocs: SEARCH_RESOURCE_LIMITS.FUZZY_MAX_SCAN_DOCS,
            deadline: suggDeadline,
            req,
            res
          });
          totalExamined += fuzzyStream.examinedCount;
          if (fuzzyStream.clientAborted) {
            suggTelemetryRecorded = true;
            defaultSearchTelemetry.recordSearchOutcome({
              surface: 'suggestions_legacy',
              contractVersion,
              status: 'aborted',
              examinedCount: totalExamined,
              durationMs: Date.now() - suggStartMs
            });
            return;
          }
          scoredEntries = fuzzyStream.scoredEntries;
        }

        const rankedEntries = rankSearchResults(scoredEntries, 'distance_asc');
        const seenNames = new Set();
        const winningEntries = [];
        for (const entry of rankedEntries) {
          const cleanName = entry.product.name ? entry.product.name.trim() : '';
          if (!cleanName) continue;
          const key = cleanName.toLowerCase();
          if (seenNames.has(key)) continue;
          seenNames.add(key);
          winningEntries.push(entry);
          if (winningEntries.length >= parsedLimit) break;
        }

        if (winningEntries.length === 0) {
          suggTelemetryRecorded = true;
          defaultSearchTelemetry.recordSearchOutcome({
            surface: 'suggestions_legacy',
            contractVersion,
            status: 'completed',
            resultCount: 0,
            examinedCount: totalExamined,
            durationMs: Date.now() - suggStartMs
          });
          res.json({ success: true, data: [] });
          return;
        }

        suggDeadline.assertWithinBudget('legacy_suggestions_hydration');
        const winnerIds = winningEntries.map((e) => e.product._id);
        const hydratedWinners = await Product.find(
          applyPublicCatalogFilter({
            _id: { $in: winnerIds },
            shop: { $in: activeShopIds },
            town: { $in: activeTownIds },
            isAvailable: true,
            stock: { $gt: 0 }
          })
        )
          .select(SUGGESTIONS_HYDRATION_SELECT)
          .maxTimeMS(suggDeadline.remainingMongoMs(25, SEARCH_RESOURCE_LIMITS.QUERY_MAX_TIME_MS))
          .limit(winnerIds.length)
          .lean();

        const hydratedById = new Map(hydratedWinners.map((doc) => [String(doc._id), doc]));
        const suggestions = [];

        for (const entry of winningEntries) {
          const p = hydratedById.get(entry.idStr);
          if (!p) continue;
          const cleanName = p.name ? p.name.trim() : '';
          if (!cleanName) continue;
          const sId = p.shop?._id ? p.shop._id.toString() : (p.shop ? p.shop.toString() : '');
          const sMeta = shopMap[sId];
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
            distanceKm: entry.distanceKm
          });
        }

        suggTelemetryRecorded = true;
        defaultSearchTelemetry.recordSearchOutcome({
          surface: 'suggestions_legacy',
          contractVersion,
          status: 'completed',
          resultCount: suggestions.length,
          examinedCount: totalExamined,
          durationMs: Date.now() - suggStartMs
        });
        res.json({ success: true, data: suggestions });
      });
      return;
    } catch (suggPipeErr) {
      if (!suggTelemetryRecorded) {
        if (suggPipeErr instanceof SearchClientAbortedError) {
          defaultSearchTelemetry.recordSearchOutcome({
            surface: suggSurface,
            contractVersion,
            status: 'aborted',
            durationMs: Date.now() - suggStartMs
          });
        } else if (suggPipeErr instanceof SearchTemporarilyBusyError) {
          defaultSearchTelemetry.recordSearchOutcome({
            surface: suggSurface,
            contractVersion,
            status: 'busy_rejected',
            busyReason: suggPipeErr.details?.reason,
            durationMs: Date.now() - suggStartMs
          });
        } else if (suggPipeErr instanceof SearchBudgetExceededError || suggPipeErr instanceof SearchResourceBudgetError) {
          defaultSearchTelemetry.recordSearchOutcome({
            surface: suggSurface,
            contractVersion,
            status: 'budget_exceeded',
            durationMs: Date.now() - suggStartMs
          });
        } else {
          defaultSearchTelemetry.recordSearchOutcome({
            surface: suggSurface,
            contractVersion,
            status: 'error',
            durationMs: Date.now() - suggStartMs
          });
        }
      }
      throw suggPipeErr;
    }
  } catch (err) {
    if (err instanceof SearchClientAbortedError) {
      return;
    }
    if (err instanceof SearchResourceBudgetError || err instanceof SearchBudgetExceededError || err instanceof SearchTemporarilyBusyError) {
      if (typeof res.set === 'function') {
        res.set('Retry-After', String(err.retryAfterSeconds || 2));
      }
      return res.status(err.status).json({
        success: false,
        code: err.code,
        message: err.message
      });
    }
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve search suggestions.'
    });
  }
});

/**
 * GET /api/products
 * Discovers products with multi-store isolation, town/shop scoping,
 * search, pagination, and customer distance enrichment.
 */
router.get('/', async (req, res) => {
  try {
    const {
      townId,
      shopId,
      category,
      search,
      lat,
      lng,
      page = 1,
      limit = 20,
      sort = 'name_asc'
    } = req.query;

    const searchCheck = validateStringQueryParam(search, 'search', MAX_SEARCH_QUERY_LENGTH, MAX_SEARCH_TOKENS);
    if (!searchCheck.ok) {
      return res.status(searchCheck.status).json({ success: false, message: searchCheck.message });
    }
    const categoryCheck = validateStringQueryParam(category, 'category', MAX_CATEGORY_PARAM_LENGTH);
    if (!categoryCheck.ok) {
      return res.status(categoryCheck.status).json({ success: false, message: categoryCheck.message });
    }
    const sortCheck = validateStringQueryParam(sort, 'sort', 32);
    if (!sortCheck.ok) {
      return res.status(sortCheck.status).json({ success: false, message: sortCheck.message });
    }
    const cleanSort = sortCheck.value || 'name_asc';

    // Validate coordinates if supplied
    const hasLat = lat !== undefined && lat !== null && lat !== '';
    const hasLng = lng !== undefined && lng !== null && lng !== '';

    if ((hasLat && !hasLng) || (!hasLat && hasLng)) {
      return res.status(400).json({
        success: false,
        message: 'Both lat and lng coordinates must be provided for distance calculations.'
      });
    }

    let hasCoords = false;
    let customerLat = null;
    let customerLng = null;

    if (hasLat && hasLng) {
      if (typeof lat === 'object' || typeof lng === 'object' || !isValidCoordinate(lat, lng)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid coordinate values. Latitude must be between -90 and 90; longitude between -180 and 180.'
        });
      }
      hasCoords = true;
      customerLat = Number(lat);
      customerLng = Number(lng);
    }

    // Multi-store tenancy validation
    let targetTownId = null;
    if (townId) {
      if (typeof townId !== 'string' || !mongoose.Types.ObjectId.isValid(townId)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid town ID format.'
        });
      }
      const townDoc = await Town.findOne({ _id: townId, isActive: true }).lean();
      if (!townDoc) {
        return res.status(404).json({
          success: false,
          message: 'Town not found or is currently inactive.'
        });
      }
      targetTownId = townDoc._id;
    }

    let targetShopId = null;
    if (shopId) {
      if (typeof shopId !== 'string' || !mongoose.Types.ObjectId.isValid(shopId)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid shop ID format.'
        });
      }
      const shopDoc = await Shop.findOne({ _id: shopId, isActive: true }).lean();
      if (!shopDoc) {
        return res.status(404).json({
          success: false,
          message: 'Shop not found or is currently inactive.'
        });
      }

      // Enforce cross-town isolation
      if (targetTownId && shopDoc.town.toString() !== targetTownId.toString()) {
        return res.status(400).json({
          success: false,
          message: 'Requested shop does not belong to the designated town.'
        });
      }
      targetShopId = shopDoc._id;
      if (!targetTownId) {
        targetTownId = shopDoc.town;
      }
    }

    // Resolve active shops and towns to prevent displaying products from inactive entities
    const activeTownQuery = { isActive: true };
    if (targetTownId) {
      activeTownQuery._id = targetTownId;
    }
    const activeTowns = await Town.find(activeTownQuery).select('_id name district').lean();
    const activeTownIds = activeTowns.map(t => t._id);

    if (activeTownIds.length === 0) {
      return res.json({
        success: true,
        data: [],
        pagination: {
          page: 1,
          limit: Math.max(1, parseInt(limit) || 20),
          total: 0,
          totalPages: 0
        }
      });
    }

    const activeShopQuery = {
      town: { $in: activeTownIds },
      isActive: true
    };
    if (targetShopId) {
      activeShopQuery._id = targetShopId;
    }
    const activeShops = await Shop.find(activeShopQuery)
      .select('_id name category address location town isAcceptingOrders')
      .lean();
    const activeShopIds = activeShops.map(s => s._id);

    if (activeShopIds.length === 0) {
      return res.json({
        success: true,
        data: [],
        pagination: {
          page: 1,
          limit: Math.max(1, parseInt(limit) || 20),
          total: 0,
          totalPages: 0
        }
      });
    }

    // Build distance and town lookup maps for active shops
    const shopDistanceMap = {};
    const shopMap = {};
    const townMap = {};
    for (const t of activeTowns) {
      townMap[t._id.toString()] = t;
    }
    for (const s of activeShops) {
      shopMap[s._id.toString()] = s;
      if (hasCoords && s.location && Array.isArray(s.location.coordinates)) {
        const sLng = s.location.coordinates[0];
        const sLat = s.location.coordinates[1];
        shopDistanceMap[s._id.toString()] = calculateDistanceKm(customerLat, customerLng, sLat, sLng);
      }
    }

    // Construct Product Query Filter (excludes internal Shopping Slip generated products)
    const productFilter = applyPublicCatalogFilter({
      shop: { $in: activeShopIds },
      town: { $in: activeTownIds },
      isAvailable: true,
      stock: { $gt: 0 }
    });

    if (categoryCheck.value && categoryCheck.value !== 'All') {
      const catTrim = categoryCheck.value;
      if (/fish.*meat|meat.*fish/i.test(catTrim)) {
        productFilter.category = { $regex: 'fish|meat', $options: 'i' };
      } else if (/beauty.*fashion|fashion.*beauty/i.test(catTrim)) {
        productFilter.category = { $regex: 'beauty|fashion|personal', $options: 'i' };
      } else if (/vegetable/i.test(catTrim)) {
        productFilter.category = { $regex: 'vegetable', $options: 'i' };
      } else if (/fruit/i.test(catTrim)) {
        productFilter.category = { $regex: 'fruit', $options: 'i' };
      } else if (/food/i.test(catTrim)) {
        productFilter.category = { $regex: 'food|bakery|snacks|instant|meals|dairy', $options: 'i' };
      } else if (/pharmacy|medicine/i.test(catTrim)) {
        productFilter.category = { $regex: 'med|health|pharma', $options: 'i' };
      } else if (/electronic/i.test(catTrim)) {
        productFilter.category = { $regex: 'electronic', $options: 'i' };
      } else if (/furniture/i.test(catTrim)) {
        productFilter.category = { $regex: 'furniture', $options: 'i' };
      } else if (/gift.*cake|cake.*gift/i.test(catTrim)) {
        productFilter.category = { $regex: 'gift|cake|bakery', $options: 'i' };
      } else if (/grocery/i.test(catTrim)) {
        productFilter.category = { $regex: 'grocery|daily essentials', $options: 'i' };
      } else {
        productFilter.category = { $regex: catTrim.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
      }
    }

    // Pagination numbers (reject object/array & protect against deep numeric overflow)
    const rawPageVal = typeof page === 'object' ? 1 : parseInt(page, 10);
    const rawLimitVal = typeof limit === 'object' ? 20 : parseInt(limit, 10);
    const parsedPage = Number.isFinite(rawPageVal) && rawPageVal >= 1
      ? Math.min(Number.MAX_SAFE_INTEGER, rawPageVal)
      : 1;
    const parsedLimit = Math.min(100, Math.max(1, Number.isFinite(rawLimitVal) ? rawLimitVal : 20));
    const safeSkipOffset = (parsedPage - 1) * parsedLimit;
    const isOffsetSafe = Number.isSafeInteger(safeSkipOffset) && safeSkipOffset >= 0;

    if (searchCheck.value) {
      if (!hasSearchableUnicodeContent(searchCheck.value)) {
        return res.json({
          success: true,
          data: [],
          pagination: {
            page: parsedPage,
            limit: parsedLimit,
            total: 0,
            totalPages: 0
          }
        });
      }

      const searchStartMs = Date.now();
      const contractVersion = resolveClientSearchContract(req);
      const useAdvancedSearch = shouldUseAdvancedSearchForRequest(req);
      const searchSurface = useAdvancedSearch ? 'search_v2' : 'search_legacy';
      let searchTelemetryRecorded = false;

      try {
        await defaultSearchAdmissionController.withAdmission('search', { req, res }, async () => {
          const searchDeadline = createRequestDeadline(ADVANCED_RETRIEVAL_BUDGETS.REQUEST_DEADLINE_MS);

          if (useAdvancedSearch) {
            try {
              const advResult = await executeAdvancedProductSearch({
                ProductModel: Product,
                ShopModel: Shop,
                TownModel: Town,
                applyPublicCatalogFilter,
                attachShopAndTownRefs,
                sanitizeProduct,
                hydrationSelect: SEARCH_PUBLIC_HYDRATION_SELECT,
                activeShopIds,
                activeTownIds,
                shopMap,
                townMap,
                shopDistanceMap,
                productFilter,
                rawSearch: searchCheck.value,
                cleanSort,
                parsedPage,
                parsedLimit,
                deadline: searchDeadline,
                clientSearchContract: contractVersion,
                req,
                res
              });
              if (advResult.clientAborted) {
                searchTelemetryRecorded = true;
                defaultSearchTelemetry.recordSearchOutcome({
                  surface: 'search_v2',
                  contractVersion,
                  status: 'aborted',
                  durationMs: Date.now() - searchStartMs
                });
                return;
              }
              searchTelemetryRecorded = true;
              defaultSearchTelemetry.recordSearchOutcome({
                surface: 'search_v2',
                contractVersion,
                status: 'completed',
                resultCount: advResult.data.length,
                intentType: advResult.frame?.intentType,
                activeChannels: advResult.diagnostics?.activeChannels,
                examinedCount: advResult.diagnostics?.examinedCount,
                metadataRecomputedCount: advResult.diagnostics?.metadataRecomputedCount,
                staleMetaIgnoredCount: advResult.diagnostics?.staleMetaIgnoredCount,
                parentEligibilityDroppedCount: advResult.diagnostics?.parentEligibilityDroppedCount,
                durationMs: Date.now() - searchStartMs
              });
              res.json({
                success: true,
                data: advResult.data,
                pagination: advResult.pagination
              });
              return;
            } catch (advErr) {
              if (
                advErr instanceof SearchClientAbortedError ||
                advErr instanceof SearchTemporarilyBusyError ||
                advErr instanceof SearchBudgetExceededError
              ) {
                throw advErr;
              }
              let parsedFrame = null;
              try { parsedFrame = understandQuery(searchCheck.value); } catch { parsedFrame = null; }
              const hasHardConstraints = Boolean(
                parsedFrame && (
                  parsedFrame.priceConstraint ||
                  parsedFrame.quantityConstraint ||
                  (parsedFrame.brandTargets && parsedFrame.brandTargets.length > 0) ||
                  (parsedFrame.productLineTargets && parsedFrame.productLineTargets.length > 0) ||
                  (parsedFrame.requiredAttributes && parsedFrame.requiredAttributes.length > 0) ||
                  (parsedFrame.negativeConstraints && parsedFrame.negativeConstraints.length > 0) ||
                  (parsedFrame.excludedTerms && parsedFrame.excludedTerms.length > 0)
                )
              );
              if (hasHardConstraints || !parsedFrame) {
                searchTelemetryRecorded = true;
                defaultSearchTelemetry.recordSearchOutcome({
                  surface: 'search_v2',
                  contractVersion,
                  status: 'error',
                  durationMs: Date.now() - searchStartMs
                });
                res.status(500).json({
                  success: false,
                  message: 'Failed to safely satisfy constrained product search.'
                });
                return;
              }
            }
          }

          // Legacy search execution (bounded by shared admission & end-to-end deadline)
          const queryInfo = analyzeSearchQuery(searchCheck.value);
          if (!queryInfo.normalizedPhrase) {
            searchDeadline.assertWithinBudget('legacy_search_unicode');
            const unicodeClause = buildUnicodeLiteralFallbackFilter(searchCheck.value);
            const unicodeFilter = applyPublicCatalogFilter(combineMongoFilters(productFilter, unicodeClause));
            const uTotal = await Product.countDocuments(unicodeFilter);
            const uDocs = isOffsetSafe
              ? await Product.find(unicodeFilter)
                  .sort({ _id: 1 })
                  .select(SEARCH_PUBLIC_HYDRATION_SELECT)
                  .maxTimeMS(searchDeadline.remainingMongoMs(25, SEARCH_RESOURCE_LIMITS.QUERY_MAX_TIME_MS))
                  .skip(safeSkipOffset)
                  .limit(parsedLimit)
                  .lean()
              : [];
            searchTelemetryRecorded = true;
            defaultSearchTelemetry.recordSearchOutcome({
              surface: 'search_legacy',
              contractVersion,
              status: 'completed',
              resultCount: uDocs.length,
              durationMs: Date.now() - searchStartMs
            });
            res.json({
              success: true,
              data: uDocs.map((p) => {
                const enriched = attachShopAndTownRefs(p, shopMap, townMap);
                const sId = p.shop?._id ? p.shop._id.toString() : (p.shop ? p.shop.toString() : '');
                return sanitizeProduct(enriched, shopDistanceMap[sId] !== undefined ? shopDistanceMap[sId] : null);
              }),
              pagination: {
                page: parsedPage,
                limit: parsedLimit,
                total: uTotal,
                totalPages: Math.ceil(uTotal / parsedLimit)
              }
            });
            return;
          }

          const matchingShopIds = findMatchingShopIdsForQuery(activeShops, queryInfo);
          const candidateClause = buildCandidateMongoFilter(queryInfo, matchingShopIds);
          const primaryFilter = applyPublicCatalogFilter(combineMongoFilters(productFilter, candidateClause));

          const primaryStream = await streamScoredCandidates({
            filter: primaryFilter,
            queryInfo,
            allowFuzzy: false,
            shopMap,
            shopDistanceMap,
            maxScanDocs: SEARCH_RESOURCE_LIMITS.PRIMARY_MAX_SCAN_DOCS,
            deadline: searchDeadline,
            req,
            res
          });
          if (primaryStream.clientAborted) {
            searchTelemetryRecorded = true;
            defaultSearchTelemetry.recordSearchOutcome({
              surface: 'search_legacy',
              contractVersion,
              status: 'aborted',
              examinedCount: primaryStream.examinedCount,
              durationMs: Date.now() - searchStartMs
            });
            return;
          }

          let totalExamined = primaryStream.examinedCount;
          let scoredEntries = primaryStream.scoredEntries;
          if (primaryStream.examinedCount === 0 && queryInfo.normalizedPhrase.length >= 4) {
            const fuzzyStream = await streamScoredCandidates({
              filter: productFilter,
              queryInfo,
              allowFuzzy: true,
              shopMap,
              shopDistanceMap,
              maxScanDocs: SEARCH_RESOURCE_LIMITS.FUZZY_MAX_SCAN_DOCS,
              deadline: searchDeadline,
              req,
              res
            });
            totalExamined += fuzzyStream.examinedCount;
            if (fuzzyStream.clientAborted) {
              searchTelemetryRecorded = true;
              defaultSearchTelemetry.recordSearchOutcome({
                surface: 'search_legacy',
                contractVersion,
                status: 'aborted',
                examinedCount: totalExamined,
                durationMs: Date.now() - searchStartMs
              });
              return;
            }
            scoredEntries = fuzzyStream.scoredEntries;
          }

          const ranked = rankSearchResults(scoredEntries, cleanSort);
          const total = ranked.length;
          const totalPages = Math.ceil(total / parsedLimit);

          if (!isOffsetSafe || safeSkipOffset >= total) {
            searchTelemetryRecorded = true;
            defaultSearchTelemetry.recordSearchOutcome({
              surface: 'search_legacy',
              contractVersion,
              status: 'completed',
              resultCount: 0,
              examinedCount: totalExamined,
              durationMs: Date.now() - searchStartMs
            });
            res.json({
              success: true,
              data: [],
              pagination: {
                page: parsedPage,
                limit: parsedLimit,
                total,
                totalPages
              }
            });
            return;
          }

          searchDeadline.assertWithinBudget('legacy_search_hydration');
          const pageEntries = ranked.slice(safeSkipOffset, safeSkipOffset + parsedLimit);
          const pageIds = pageEntries.map((e) => e.product._id);

          const hydratedDocs = pageIds.length > 0
            ? await Product.find(
                applyPublicCatalogFilter({
                  _id: { $in: pageIds },
                  shop: { $in: activeShopIds },
                  town: { $in: activeTownIds },
                  isAvailable: true,
                  stock: { $gt: 0 }
                })
              )
                .select(SEARCH_PUBLIC_HYDRATION_SELECT)
                .maxTimeMS(searchDeadline.remainingMongoMs(25, SEARCH_RESOURCE_LIMITS.QUERY_MAX_TIME_MS))
                .limit(pageIds.length)
                .lean()
            : [];

          const hydratedById = new Map(hydratedDocs.map((doc) => [String(doc._id), doc]));
          const data = [];
          for (const entry of pageEntries) {
            const hydrated = hydratedById.get(entry.idStr);
            if (!hydrated) continue;
            const enriched = attachShopAndTownRefs(hydrated, shopMap, townMap);
            data.push(sanitizeProduct(enriched, entry.distanceKm));
          }

          searchTelemetryRecorded = true;
          defaultSearchTelemetry.recordSearchOutcome({
            surface: 'search_legacy',
            contractVersion,
            status: 'completed',
            resultCount: data.length,
            examinedCount: totalExamined,
            durationMs: Date.now() - searchStartMs
          });
          res.json({
            success: true,
            data,
            pagination: {
              page: parsedPage,
              limit: parsedLimit,
              total,
              totalPages
            }
          });
        });
        return;
      } catch (searchPipeErr) {
        if (!searchTelemetryRecorded) {
          if (searchPipeErr instanceof SearchClientAbortedError) {
            defaultSearchTelemetry.recordSearchOutcome({
              surface: searchSurface,
              contractVersion,
              status: 'aborted',
              durationMs: Date.now() - searchStartMs
            });
          } else if (searchPipeErr instanceof SearchTemporarilyBusyError) {
            defaultSearchTelemetry.recordSearchOutcome({
              surface: searchSurface,
              contractVersion,
              status: 'busy_rejected',
              busyReason: searchPipeErr.details?.reason,
              durationMs: Date.now() - searchStartMs
            });
          } else if (searchPipeErr instanceof SearchBudgetExceededError || searchPipeErr instanceof SearchResourceBudgetError) {
            defaultSearchTelemetry.recordSearchOutcome({
              surface: searchSurface,
              contractVersion,
              status: 'budget_exceeded',
              durationMs: Date.now() - searchStartMs
            });
          } else {
            defaultSearchTelemetry.recordSearchOutcome({
              surface: searchSurface,
              contractVersion,
              status: 'error',
              durationMs: Date.now() - searchStartMs
            });
          }
        }
        throw searchPipeErr;
      }
    }

    // Handle distance-based sorting
    const isDistanceSort = cleanSort === 'distance_asc' || cleanSort === 'distance';

    if (isDistanceSort && hasCoords) {
      // Bounded two-stage distance pagination: sort lightweight tuples first so full catalog docs never flood RAM
      const lightweightCandidates = await Product.find(productFilter)
        .select('_id shop name')
        .limit(2000)
        .maxTimeMS(4000)
        .lean();

      const enriched = lightweightCandidates.map((p) => {
        const sId = p.shop ? p.shop.toString() : '';
        const dist = shopDistanceMap[sId] !== undefined ? shopDistanceMap[sId] : null;
        return {
          _id: p._id,
          name: p.name || '',
          distanceKm: dist
        };
      });

      enriched.sort((a, b) => {
        const distA = a.distanceKm !== null ? a.distanceKm : 999999;
        const distB = b.distanceKm !== null ? b.distanceKm : 999999;
        if (distA !== distB) return distA - distB;
        const nameCmp = a.name.localeCompare(b.name);
        if (nameCmp !== 0) return nameCmp;
        return String(a._id).localeCompare(String(b._id));
      });

      const total = enriched.length;
      const totalPages = Math.ceil(total / parsedLimit);
      const startIdx = (parsedPage - 1) * parsedLimit;
      const pageEntries = enriched.slice(startIdx, startIdx + parsedLimit);
      const pageIds = pageEntries.map((entry) => entry._id);

      let hydratedById = new Map();
      if (pageIds.length > 0) {
        const hydratedDocs = await Product.find({ _id: { $in: pageIds } })
          .populate('shop', 'name category address location isAcceptingOrders')
          .populate('town', 'name district')
          .select('-costPrice -wholesalePrice -catalogSource -searchMeta -__v')
          .lean();
        hydratedById = new Map(hydratedDocs.map((doc) => [String(doc._id), doc]));
      }

      const data = pageEntries
        .map((entry) => {
          const doc = hydratedById.get(String(entry._id));
          return doc ? sanitizeProduct(doc, entry.distanceKm) : null;
        })
        .filter(Boolean);

      return res.json({
        success: true,
        data,
        pagination: {
          page: parsedPage,
          limit: parsedLimit,
          total,
          totalPages
        }
      });
    }

    // Standard database-level sorting
    let sortObj = { name: 1 };
    if (cleanSort === 'price_asc') {
      sortObj = { price: 1, name: 1 };
    } else if (cleanSort === 'price_desc') {
      sortObj = { price: -1, name: 1 };
    }

    const total = await Product.countDocuments(productFilter);
    const products = isOffsetSafe
      ? await Product.find(productFilter)
          .populate('shop', 'name category address location isAcceptingOrders')
          .populate('town', 'name district')
          .select('-costPrice -wholesalePrice -catalogSource -searchMeta -__v')
          .sort(sortObj)
          .skip(safeSkipOffset)
          .limit(parsedLimit)
          .lean()
      : [];

    const totalPages = Math.ceil(total / parsedLimit);

    const data = products.map(p => {
      const sId = p.shop?._id ? p.shop._id.toString() : (p.shop ? p.shop.toString() : '');
      const dist = shopDistanceMap[sId] !== undefined ? shopDistanceMap[sId] : null;
      return sanitizeProduct(p, dist);
    });

    res.json({
      success: true,
      data,
      pagination: {
        page: parsedPage,
        limit: parsedLimit,
        total,
        totalPages
      }
    });
  } catch (err) {
    if (err instanceof SearchClientAbortedError) {
      return;
    }
    if (err instanceof SearchResourceBudgetError || err instanceof SearchBudgetExceededError || err instanceof SearchTemporarilyBusyError) {
      if (typeof res.set === 'function') {
        res.set('Retry-After', String(err.retryAfterSeconds || 2));
      }
      return res.status(err.status).json({
        success: false,
        code: err.code,
        message: err.message
      });
    }
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve products.'
    });
  }
});

// Internal Super-Admin Search Telemetry Snapshot (aggregate counters & latency buckets only; zero PII/raw queries)
router.get('/search-telemetry', auth, allow('super_admin'), (req, res) => {
  res.json({
    success: true,
    data: defaultSearchTelemetry.getSnapshot(defaultSearchAdmissionController)
  });
});

/**
 * Format a full Product payload for merchant / administrative management.
 * Includes wholesalePrice, retailPrice, productMargin, timestamps, and full inventory metadata.
 */
function formatMerchantProduct(product) {
  const p = product.toObject ? product.toObject() : product;
  const retail = p.retailPrice !== undefined ? p.retailPrice : p.price;
  const wholesale = p.wholesalePrice !== undefined ? p.wholesalePrice : (p.costPrice !== undefined ? p.costPrice : 0);
  const margin = Math.round((retail - wholesale) * 100) / 100;
  return {
    id: p._id ? p._id.toString() : p.id,
    _id: p._id ? p._id.toString() : p.id,
    name: p.name,
    category: p.category,
    description: p.description || '',
    unit: p.unit || '1 unit',
    retailPrice: retail,
    wholesalePrice: wholesale,
    productMargin: margin,
    price: retail,
    costPrice: wholesale,
    originalPrice: p.originalPrice !== undefined ? p.originalPrice : null,
    stock: p.stock !== undefined ? p.stock : 0,
    image: p.image || (Array.isArray(p.images) && p.images[0]) || '',
    images: Array.isArray(p.images) && p.images.length > 0 ? p.images : (p.image ? [p.image] : []),
    variants: Array.isArray(p.variants) ? p.variants : [],
    defaultColorName: p.defaultColorName || '',
    colorVariants: Array.isArray(p.colorVariants) ? p.colorVariants : [],
    isAvailable: p.isAvailable !== undefined ? p.isAvailable : true,
    openBoxDelivery: Boolean(p.openBoxDelivery),
    isReturnable: Boolean(p.isReturnable),
    shop: p.shop,
    town: p.town,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt
  };
}

/**
 * GET /api/products/merchant
 * Merchant Product Listing: returns products belonging to authenticated manager's assigned town and shops.
 * Supports optional ?shopId= query parameter to filter by a specific shop in their location.
 * Includes out-of-stock and unavailable products, accurate summary metrics, and costPrice.
 * Access: Authenticated shop_manager (scoped to assigned location/shops) or super_admin.
 */
router.get('/merchant', auth, allow('super_admin', 'shop_manager'), async (req, res) => {
  try {
    let targetShopIds = [];
    const managerTownId = (req.user.town?._id || req.user.town)?.toString();
    const managerShopId = (req.user.shop?._id || req.user.shop)?.toString();

    if (req.user.role === 'shop_manager') {
      let allowedShopIds = [];
      if (managerTownId) {
        const townShops = await Shop.find({ town: managerTownId }).select('_id').lean();
        allowedShopIds = townShops.map(s => s._id.toString());
      }
      if (managerShopId && !allowedShopIds.includes(managerShopId)) {
        allowedShopIds.push(managerShopId);
      }
      if (allowedShopIds.length === 0) {
        return res.status(403).json({ success: false, message: 'Location Manager has no assigned town or shops.' });
      }

      if (req.query.shopId && req.query.shopId !== 'all') {
        if (!allowedShopIds.includes(req.query.shopId.toString())) {
          return res.status(403).json({ success: false, message: 'Access denied: Shop does not belong to your assigned location.' });
        }
        targetShopIds = [new mongoose.Types.ObjectId(req.query.shopId)];
      } else {
        targetShopIds = allowedShopIds.map(id => new mongoose.Types.ObjectId(id));
      }
    } else {
      if (req.query.shopId && req.query.shopId !== 'all') {
        if (!mongoose.Types.ObjectId.isValid(req.query.shopId)) {
          return res.status(400).json({ success: false, message: 'Valid shopId query parameter is required for super_admin.' });
        }
        targetShopIds = [new mongoose.Types.ObjectId(req.query.shopId)];
      } else if (req.query.townId) {
        const townShops = await Shop.find({ town: req.query.townId }).select('_id').lean();
        targetShopIds = townShops.map(s => s._id);
      }
    }

    const {
      search,
      category,
      status, // 'in_stock' | 'low_stock' | 'out_of_stock' | 'available' | 'unavailable'
      sort = 'updated_desc',
      page = 1,
      limit = 50
    } = req.query;

    const baseShopFilter = targetShopIds.length === 1
      ? { shop: targetShopIds[0] }
      : (targetShopIds.length > 0 ? { shop: { $in: targetShopIds } } : {});
    const filter = { ...baseShopFilter };

    if (category && category !== 'All') {
      const catTrim = String(category).trim();
      if (/fish.*meat|meat.*fish/i.test(catTrim)) {
        filter.category = { $regex: 'fish|meat', $options: 'i' };
      } else if (/beauty.*fashion|fashion.*beauty/i.test(catTrim)) {
        filter.category = { $regex: 'beauty|fashion|personal', $options: 'i' };
      } else if (/vegetable/i.test(catTrim)) {
        filter.category = { $regex: 'vegetable', $options: 'i' };
      } else if (/fruit/i.test(catTrim)) {
        filter.category = { $regex: 'fruit', $options: 'i' };
      } else if (/food/i.test(catTrim)) {
        filter.category = { $regex: 'food|bakery|snacks|instant|meals|dairy', $options: 'i' };
      } else if (/medicine/i.test(catTrim)) {
        filter.category = { $regex: 'med|health|pharma', $options: 'i' };
      } else if (/electronic/i.test(catTrim)) {
        filter.category = { $regex: 'electronic', $options: 'i' };
      } else if (/grocery/i.test(catTrim)) {
        filter.category = { $regex: 'grocery|daily essentials', $options: 'i' };
      } else {
        filter.category = { $regex: catTrim.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
      }
    }

    if (search && String(search).trim()) {
      const safe = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { name: { $regex: safe, $options: 'i' } },
        { description: { $regex: safe, $options: 'i' } }
      ];
    }

    if (status) {
      if (status === 'in_stock') {
        filter.stock = { $gt: 5 };
        filter.isAvailable = true;
      } else if (status === 'low_stock') {
        filter.stock = { $gt: 0, $lte: 5 };
        filter.isAvailable = true;
      } else if (status === 'out_of_stock') {
        filter.stock = { $lte: 0 };
        filter.isAvailable = true;
      } else if (status === 'unavailable') {
        filter.isAvailable = false;
      } else if (status === 'available') {
        filter.isAvailable = true;
      }
    }

    // Sort order
    let sortObj = { updatedAt: -1 };
    if (sort === 'name_asc') sortObj = { name: 1 };
    else if (sort === 'name_desc') sortObj = { name: -1 };
    else if (sort === 'price_asc') sortObj = { price: 1 };
    else if (sort === 'price_desc') sortObj = { price: -1 };
    else if (sort === 'stock_asc') sortObj = { stock: 1 };
    else if (sort === 'stock_desc') sortObj = { stock: -1 };
    else if (sort === 'updated_desc') sortObj = { updatedAt: -1 };

    const parsedPage = Math.max(1, parseInt(page, 10) || 1);
    const parsedLimit = Math.min(100, Math.max(1, parseInt(limit, 10) || 50));
    const skip = (parsedPage - 1) * parsedLimit;

    // Run queries: matching products, total matching, and overall shop inventory summary
    const [matchingProducts, totalMatching, shopSummaryAgg] = await Promise.all([
      Product.find(filter)
        .populate('shop', 'name category address phone')
        .sort(sortObj)
        .skip(skip)
        .limit(parsedLimit)
        .lean(),
      Product.countDocuments(filter),
      Product.aggregate([
        { $match: baseShopFilter },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            available: { $sum: { $cond: ['$isAvailable', 1, 0] } },
            unavailable: { $sum: { $cond: ['$isAvailable', 0, 1] } },
            outOfStock: { $sum: { $cond: [{ $and: ['$isAvailable', { $lte: ['$stock', 0] }] }, 1, 0] } },
            lowStock: { $sum: { $cond: [{ $and: ['$isAvailable', { $gt: ['$stock', 0] }, { $lte: ['$stock', 5] }] }, 1, 0] } }
          }
        }
      ])
    ]);

    const summary = shopSummaryAgg[0] || {
      total: 0,
      available: 0,
      unavailable: 0,
      outOfStock: 0,
      lowStock: 0
    };

    res.json({
      success: true,
      data: matchingProducts.map(formatMerchantProduct),
      summary: {
        total: summary.total,
        available: summary.available,
        unavailable: summary.unavailable,
        outOfStock: summary.outOfStock,
        lowStock: summary.lowStock
      },
      pagination: {
        page: parsedPage,
        limit: parsedLimit,
        total: totalMatching,
        totalPages: Math.ceil(totalMatching / parsedLimit)
      }
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve merchant products.',
      error: err.message
    });
  }
});

/**
 * GET /api/products/:id
 * Retrieves individual product details for customers without costPrice.
 */
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { lat, lng } = req.query;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid product ID format.'
      });
    }

    const product = await Product.findOne(applyPublicCatalogFilter({ _id: id, isAvailable: true }))
      .populate('shop', 'name category address location isActive isAcceptingOrders')
      .populate('town', 'name district isActive')
      .select('-costPrice -wholesalePrice -catalogSource -searchMeta -__v')
      .lean();

    if (!product || !product.shop || !product.shop.isActive || !product.town || !product.town.isActive) {
      return res.status(404).json({
        success: false,
        message: 'Product not found or is currently unavailable.'
      });
    }

    let distanceKm = null;
    if (lat !== undefined && lng !== undefined && isValidCoordinate(lat, lng)) {
      if (product.shop?.location) {
        try {
          const road = await getRoadDistanceAndDuration(product.shop.location, { lat: Number(lat), lng: Number(lng) });
          if (road && typeof road.distanceKm === 'number') {
            distanceKm = road.distanceKm;
          }
        } catch (_) {}
      }
      if (distanceKm === null && product.shop?.location?.coordinates) {
        const sLng = product.shop.location.coordinates[0] || 0;
        const sLat = product.shop.location.coordinates[1] || 0;
        distanceKm = Math.round(calculateDistanceKm(Number(lat), Number(lng), sLat, sLng) * 100) / 100;
      }
    }

    const recentReviews = await Review.find({ product: product._id, comment: { $ne: '' } })
      .sort({ createdAt: -1 })
      .limit(10)
      .select('customerName rating comment createdAt')
      .lean();

    const formatted = sanitizeProduct(product, distanceKm);
    formatted.reviews = recentReviews.map((r) => ({
      id: r._id,
      customerName: r.customerName || 'Customer',
      rating: r.rating,
      comment: r.comment,
      createdAt: r.createdAt
    }));

    res.json({
      success: true,
      data: formatted
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve product details.'
    });
  }
});

function stripProtectedProductWriteFields(input, options = {}) {
  const { stripOwnership = false } = options;
  if (!input || typeof input !== 'object') return {};
  const blockedTop = new Set(['searchMeta', 'catalogSource']);
  if (stripOwnership) {
    blockedTop.add('shop');
    blockedTop.add('town');
  }

  const cleanObject = (obj) => {
    if (!obj || typeof obj !== 'object') return obj;
    if (Array.isArray(obj)) return obj.map(cleanObject);
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (
        k.startsWith('$') ||
        blockedTop.has(k) ||
        k.startsWith('searchMeta.') ||
        k.startsWith('catalogSource.')
      ) {
        continue;
      }
      out[k] = v && typeof v === 'object' ? cleanObject(v) : v;
    }
    return out;
  };

  return cleanObject(input);
}

/**
 * POST /api/products
 * Merchant Product Creation.
 * Access: super_admin or shop_manager.
 */
router.post('/', auth, allow('super_admin', 'shop_manager'), async (req, res) => {
  try {
    let targetShopId = req.body.shop || req.body.shopId;
    if (req.user.role === 'shop_manager') {
      if (!targetShopId) {
        targetShopId = req.user.shop?._id || req.user.shop;
      }
      if (!targetShopId && req.user.town) {
        const defaultShop = await Shop.findOne({ town: req.user.town, isActive: true });
        if (defaultShop) targetShopId = defaultShop._id;
      }
      if (!targetShopId) {
        return res.status(400).json({ success: false, message: 'Valid shop reference is required for product creation.' });
      }

      const shop = await Shop.findById(targetShopId);
      if (!shop) {
        return res.status(404).json({ success: false, message: 'Target shop does not exist.' });
      }

      const managerTownId = (req.user.town?._id || req.user.town)?.toString();
      const managerShopId = (req.user.shop?._id || req.user.shop)?.toString();
      const shopTownId = (shop.town?._id || shop.town)?.toString();
      const isAuthorized = (managerShopId && shop._id.toString() === managerShopId) ||
        (managerTownId && shopTownId === managerTownId);

      if (!isAuthorized) {
        return res.status(403).json({ success: false, message: 'You can only add products to shops located in your assigned town.' });
      }
    } else {
      if (!targetShopId || !mongoose.Types.ObjectId.isValid(targetShopId)) {
        return res.status(400).json({ success: false, message: 'Valid shop ID is required for product creation.' });
      }
      const shop = await Shop.findById(targetShopId);
      if (!shop) {
        return res.status(404).json({ success: false, message: 'Target shop does not exist.' });
      }
    }

    const shop = await Shop.findById(targetShopId);

    // Official Pricing Validation
    const retailPriceInput = req.body.retailPrice !== undefined ? req.body.retailPrice : req.body.price;
    const wholesalePriceInput = req.body.wholesalePrice !== undefined ? req.body.wholesalePrice : req.body.costPrice;

    if (retailPriceInput === undefined || retailPriceInput === null || retailPriceInput === '') {
      return res.status(400).json({ success: false, message: 'Retail price is required.' });
    }
    if (wholesalePriceInput === undefined || wholesalePriceInput === null || wholesalePriceInput === '') {
      return res.status(400).json({ success: false, message: 'Wholesale price is required.' });
    }

    const numRetail = Number(retailPriceInput);
    const numWholesale = Number(wholesalePriceInput);

    if (!Number.isFinite(numRetail) || numRetail < 0) {
      return res.status(400).json({ success: false, message: 'Retail price must be a valid non-negative number.' });
    }
    if (!Number.isFinite(numWholesale) || numWholesale < 0) {
      return res.status(400).json({ success: false, message: 'Wholesale price must be a valid non-negative number.' });
    }

    if (numRetail < numWholesale) {
      return res.status(400).json({
        success: false,
        message: 'Retail price cannot be less than wholesale price.'
      });
    }

    const sanitizedImages = Array.isArray(req.body.images)
      ? req.body.images.map((u) => String(u || '').trim()).filter(Boolean)
      : (req.body.image ? [String(req.body.image).trim()] : []);
    const primaryImage = sanitizedImages[0] || (req.body.image ? String(req.body.image).trim() : '');

    const sanitizedVariants = sanitizeVariantList(req.body.variants, numWholesale);
    const sanitizedColorVariants = sanitizeColorVariantList(req.body.colorVariants, numWholesale);

    const safeBody = stripProtectedProductWriteFields(req.body, { stripOwnership: false });
    const productData = {
      ...safeBody,
      catalogSource: 'merchant_catalog',
      image: primaryImage,
      images: sanitizedImages,
      variants: sanitizedVariants,
      defaultColorName: req.body.defaultColorName ? String(req.body.defaultColorName).trim() : '',
      colorVariants: sanitizedColorVariants,
      retailPrice: numRetail,
      wholesalePrice: numWholesale,
      price: numRetail,
      costPrice: numWholesale,
      shop: shop._id,
      town: shop.town
    };

    prepareProductCreationMetadata(productData, {
      logger: { warn: (...args) => console.warn(...args), info: () => {} }
    });

    const product = await Product.create(productData);
    res.status(201).json({
      success: true,
      data: formatMerchantProduct(product)
    });
  } catch (err) {
    res.status(400).json({
      success: false,
      message: err.message
    });
  }
});

/**
 * PATCH /api/products/:id
 * Merchant Product Update.
 * Access: super_admin or shop_manager.
 */
router.patch('/:id', auth, allow('super_admin', 'shop_manager'), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid product ID format.' });
    }

    const product = await Product.findById(id);
    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found.' });
    }

    // Enforce shop manager or location manager ownership
    if (req.user.role === 'shop_manager') {
      const managerShopId = (req.user.shop?._id || req.user.shop)?.toString();
      const managerTownId = (req.user.town?._id || req.user.town)?.toString();
      const productShop = await Shop.findById(product.shop);
      const productTownId = (product.town || productShop?.town)?.toString();

      const isAuthorized = (managerShopId && product.shop.toString() === managerShopId) ||
        (managerTownId && productTownId === managerTownId);

      if (!isAuthorized) {
        return res.status(403).json({ success: false, message: 'Access denied. You can only modify products belonging to shops in your assigned location.' });
      }
    }

    // Validate pricing modifications if prices are submitted
    const hasRetail = req.body.retailPrice !== undefined || req.body.price !== undefined;
    const hasWholesale = req.body.wholesalePrice !== undefined || req.body.costPrice !== undefined;

    if (hasRetail || hasWholesale) {
      const existingRetail = product.retailPrice !== undefined ? product.retailPrice : product.price;
      const existingWholesale = product.wholesalePrice !== undefined ? product.wholesalePrice : (product.costPrice || 0);

      const newRetail = hasRetail
        ? Number(req.body.retailPrice !== undefined ? req.body.retailPrice : req.body.price)
        : existingRetail;
      const newWholesale = hasWholesale
        ? Number(req.body.wholesalePrice !== undefined ? req.body.wholesalePrice : req.body.costPrice)
        : existingWholesale;

      if (!Number.isFinite(newRetail) || newRetail < 0) {
        return res.status(400).json({ success: false, message: 'Retail price must be a valid non-negative number.' });
      }
      if (!Number.isFinite(newWholesale) || newWholesale < 0) {
        return res.status(400).json({ success: false, message: 'Wholesale price must be a valid non-negative number.' });
      }

      if (newRetail < newWholesale) {
        return res.status(400).json({
          success: false,
          message: 'Retail price cannot be less than wholesale price.'
        });
      }

      req.body.retailPrice = newRetail;
      req.body.wholesalePrice = newWholesale;
      req.body.price = newRetail;
      req.body.costPrice = newWholesale;
    }

    // Sanitize images and variants on PATCH if provided
    if (Array.isArray(req.body.images)) {
      const cleanImages = req.body.images.map((u) => String(u || '').trim()).filter(Boolean);
      req.body.images = cleanImages;
      req.body.image = cleanImages[0] || req.body.image || '';
    } else if (req.body.image !== undefined) {
      const single = String(req.body.image || '').trim();
      req.body.image = single;
      req.body.images = single ? [single] : [];
    }

    if (Array.isArray(req.body.variants)) {
      const baseWholesale = req.body.wholesalePrice !== undefined
        ? req.body.wholesalePrice
        : (product.wholesalePrice !== undefined ? product.wholesalePrice : (product.costPrice || 0));
      req.body.variants = sanitizeVariantList(req.body.variants, baseWholesale);
    }

    if (req.body.defaultColorName !== undefined) {
      req.body.defaultColorName = String(req.body.defaultColorName || '').trim();
    }

    if (Array.isArray(req.body.colorVariants)) {
      const baseWholesale = req.body.wholesalePrice !== undefined
        ? req.body.wholesalePrice
        : (product.wholesalePrice !== undefined ? product.wholesalePrice : (product.costPrice || 0));
      req.body.colorVariants = sanitizeColorVariantList(req.body.colorVariants, baseWholesale);
    }

    if (req.body.openBoxDelivery !== undefined) {
      req.body.openBoxDelivery = Boolean(req.body.openBoxDelivery);
    }
    if (req.body.isReturnable !== undefined) {
      req.body.isReturnable = Boolean(req.body.isReturnable);
    }

    // Do not allow reassigning shop, town, internal provenance, or arbitrary searchMeta via PATCH (nested or operator forms)
    const safeUpdatePayload = stripProtectedProductWriteFields(req.body, { stripOwnership: true });
    const lifecyclePrep = prepareProductUpdateLifecycle({
      existingProduct: product,
      updatePayload: safeUpdatePayload
    });

    const updated = await Product.findByIdAndUpdate(id, lifecyclePrep.operationalPatch, { new: true, runValidators: true });
    if (lifecyclePrep.requiresPostSync && updated) {
      try {
        await executePostUpdateMetadataSync({
          ProductModel: Product,
          persistedProduct: updated,
          options: { logger: { warn: (...args) => console.warn(...args), info: () => {} } }
        });
      } catch (syncErr) {
        console.warn('[ProductMetadataLifecycle] Post-update sync skipped:', syncErr?.message || 'Unknown error');
      }
    }
    res.json({
      success: true,
      data: formatMerchantProduct(updated)
    });
  } catch (err) {
    res.status(400).json({
      success: false,
      message: err.message
    });
  }
});

/**
 * DELETE /api/products/:id
 * Merchant Product Deletion.
 * Access: super_admin or shop_manager.
 */
router.delete('/:id', auth, allow('super_admin', 'shop_manager'), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid product ID format.' });
    }

    const product = await Product.findById(id);
    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found.' });
    }

    // Enforce shop manager or location manager ownership
    if (req.user.role === 'shop_manager') {
      const managerShopId = (req.user.shop?._id || req.user.shop)?.toString();
      const managerTownId = (req.user.town?._id || req.user.town)?.toString();
      const productShop = await Shop.findById(product.shop);
      const productTownId = (product.town || productShop?.town)?.toString();

      const isAuthorized = (managerShopId && product.shop.toString() === managerShopId) ||
        (managerTownId && productTownId === managerTownId);

      if (!isAuthorized) {
        return res.status(403).json({ success: false, message: 'Access denied. You can only delete products belonging to shops in your assigned location.' });
      }
    }

    await Product.findByIdAndDelete(id);
    res.json({
      success: true,
      message: 'Product deleted successfully.'
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Failed to delete product.'
    });
  }
});

module.exports = router;
