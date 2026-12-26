'use strict';

/**
 * Bounded Multi-Channel Retrieval Planner & Atlas Search Port Abstraction (Phase 2B.4)
 *
 * Maps a validated Query Understanding Frame to bounded MongoDB candidate filters
 * without executing unbounded full-catalog scans on every request or inventing
 * unverified synonyms.
 *
 * Future Phase 2C / Atlas Search Readiness:
 * Swap `executeMongoCandidateScan` for an `$search` aggregation stage implementing
 * the same CandidateProvider interface without changing query understanding,
 * metadata resolution, variant constraints, eligibility, ranking, or DTO output.
 */

const { RAW_TAXONOMY_NODES } = require('../taxonomy/productTaxonomy');
const { CLASSIFICATION_RULES } = require('../enrichment/classificationRules');
const { PRODUCT_LINE_ENTRIES } = require('../enrichment/productLineDictionary');
const { BRAND_ENTRIES } = require('../enrichment/brandDictionary');
const { normalizeSearchText } = require('../enrichment/normalizer');

// Projection stays strictly compact: never fetches image arrays, internal audit fields,
// costPrice, or wholesalePrice beyond what ranking + joint variant + staleness check need.
const ADVANCED_CANDIDATE_PROJECTION =
  'name category description unit brand price retailPrice originalPrice stock isAvailable ' +
  'rating ratingCount soldCount shop town defaultColorName ' +
  'variants.label variants.price variants.originalPrice variants.stock ' +
  'colorVariants.colorName colorVariants.price colorVariants.originalPrice colorVariants.stock ' +
  'colorVariants.variants.label colorVariants.variants.price colorVariants.variants.stock ' +
  'catalogSource searchMeta';

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildSafePhraseRegex(phrase) {
  const clean = normalizeSearchText(phrase);
  if (!clean) return null;
  const escaped = escapeRegex(clean);
  if (clean.length <= 4) {
    // Prefix/word boundary for short words ('fan', 'tea', 'milk', 'oil', 'rice')
    return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}`, 'iu');
  }
  return new RegExp(escaped, 'i');
}

function getVerifiedPhrasesForTaxonomyIds(taxonomyIds = [], excludedIds = []) {
  const exclSet = new Set(excludedIds);
  const perTaxBuckets = new Map();
  const orderedTaxIds = [];

  const ensureBucket = (taxId) => {
    if (!perTaxBuckets.has(taxId)) {
      perTaxBuckets.set(taxId, []);
      orderedTaxIds.push(taxId);
    }
    return perTaxBuckets.get(taxId);
  };

  for (const rawId of taxonomyIds) {
    if (!exclSet.has(rawId)) ensureBucket(rawId);
  }

  const pushPhrase = (taxId, rawPhrase) => {
    const bucket = perTaxBuckets.get(taxId);
    if (!bucket) return;
    const np = normalizeSearchText(rawPhrase);
    if (np && !bucket.includes(np)) bucket.push(np);
  };

  for (const r of CLASSIFICATION_RULES) {
    if (!perTaxBuckets.has(r.targetTaxonomyId)) continue;
    for (const p of r.positivePhrases) pushPhrase(r.targetTaxonomyId, p);
  }

  for (const line of PRODUCT_LINE_ENTRIES) {
    if (!perTaxBuckets.has(line.taxonomyId)) continue;
    for (const p of line.phrases) pushPhrase(line.taxonomyId, p);
  }

  for (const node of RAW_TAXONOMY_NODES) {
    if (!perTaxBuckets.has(node.id)) continue;
    for (const al of node.aliases) {
      if (al && al.length >= 3) pushPhrase(node.id, al);
    }
  }

  // Interleave phrases round-robin across target taxonomy leaves so broad queries
  // (e.g. "personal care", "food", "electronics") represent every leaf fairly without cap starvation.
  const phrases = new Set();
  const MAX_COLLECTED_PHRASES = 360;
  let round = 0;
  let progressed = true;
  while (progressed && phrases.size < MAX_COLLECTED_PHRASES) {
    progressed = false;
    for (const taxId of orderedTaxIds) {
      const bucket = perTaxBuckets.get(taxId);
      if (bucket && round < bucket.length) {
        phrases.add(bucket[round]);
        progressed = true;
        if (phrases.size >= MAX_COLLECTED_PHRASES) break;
      }
    }
    round += 1;
  }

  return Array.from(phrases);
}

function getBrandAliasesForTargets(canonicalBrands = []) {
  const set = new Set(canonicalBrands.map((b) => normalizeSearchText(b)));
  const out = new Set();
  for (const entry of BRAND_ENTRIES) {
    if (set.has(normalizeSearchText(entry.canonicalBrand))) {
      out.add(normalizeSearchText(entry.canonicalBrand));
      for (const al of entry.aliases) {
        const na = normalizeSearchText(al);
        if (na) out.add(na);
      }
    }
  }
  return Array.from(out);
}

/**
 * Builds the consolidated bounded candidate retrieval plan and MongoDB `$or` clauses.
 */
function buildRetrievalPlan(frame, options = {}) {
  const activeChannels = [];
  const orClauses = [];
  const lexicalRegexes = [];
  const taxonomyPhrases = [];
  const brandRegexes = [];
  const productLineRegexes = [];
  const fuzzyCorrectionTerms = [];

  if (!frame || frame.interpretationStatus === 'invalid' || frame.interpretationStatus === 'conflicting_constraints') {
    return {
      shouldSkipDatabase: true,
      skipReason: 'invalid_or_conflicting_query',
      activeChannels: [],
      mongoCandidateClause: null,
      allowBoundedFuzzyFallback: false
    };
  }

  if (frame.diagnostics?.medicalClaimAbstention) {
    return {
      shouldSkipDatabase: true,
      skipReason: 'medical_abstention_no_results',
      activeChannels: [],
      mongoCandidateClause: null,
      allowBoundedFuzzyFallback: false
    };
  }

  const addTextClause = (rx) => {
    if (!rx) return;
    orClauses.push({ name: rx });
    orClauses.push({ description: rx });
    orClauses.push({ unit: rx });
  };

  // Channel A: Exact & clean lexical terms (skip broad expansion for unknown_intent, keep literal all-token anchor only)
  if (frame.intentType === 'unknown_intent') {
    const queryWords = (frame.normalizedQuery || '').split(/\s+/).filter((t) => t.length >= 2);
    if (queryWords.length === 0) {
      return {
        shouldSkipDatabase: true,
        skipReason: 'empty_unknown_tokens',
        activeChannels: [],
        mongoCandidateClause: null,
        allowBoundedFuzzyFallback: false
      };
    }
    activeChannels.push('exact_lexical_strict');
    // Match documents containing all literal tokens in name only
    const nameAnds = queryWords.map((w) => ({ name: buildSafePhraseRegex(w) }));
    orClauses.push({ $and: nameAnds });
    return {
      shouldSkipDatabase: false,
      activeChannels,
      mongoCandidateClause: { $or: orClauses },
      allowBoundedFuzzyFallback: false,
      taxonomyIds: [],
      brandTargets: [],
      productLineTargets: []
    };
  }

  const positiveLexical = new Set(frame.lexicalTerms || []);
  // Also preserve literal Unicode phrase if non-ASCII script present (e.g., 'গাখীৰ')
  if (frame.diagnostics?.hasNonAsciiScript && frame.normalizedQuery) {
    positiveLexical.add(frame.normalizedQuery);
  }
  if (positiveLexical.size > 0) {
    activeChannels.push('exact_lexical');
    for (const term of positiveLexical) {
      const rx = buildSafePhraseRegex(term);
      if (rx) {
        lexicalRegexes.push({ term, rx });
        addTextClause(rx);
      }
    }
  }

  // Channel B / F: Taxonomy & Occasion/Need expansion (structured searchMeta + legacy phrase expansion)
  const expTaxIds = Array.isArray(frame.expandedTaxonomyTargets) ? frame.expandedTaxonomyTargets : [];
  if (expTaxIds.length > 0 && frame.intentType !== 'ambiguous_search') {
    activeChannels.push(
      (frame.occasionTargets?.length || frame.needTargets?.length) ? 'occasion_need_discovery' : 'taxonomy_expansion'
    );
    orClauses.push({ 'searchMeta.primaryTaxonomyId': { $in: expTaxIds } });
    orClauses.push({ 'searchMeta.taxonomyIds': { $in: expTaxIds } });

    const phrases = getVerifiedPhrasesForTaxonomyIds(expTaxIds, frame.excludedTaxonomyTargets || []);
    for (const p of phrases) {
      const rx = buildSafePhraseRegex(p);
      if (rx) {
        taxonomyPhrases.push({ phrase: p, rx });
        orClauses.push({ name: rx });
        orClauses.push({ description: rx });
      }
    }
  }

  // Channel C: Explicit Brand retrieval
  const brandTargets = Array.isArray(frame.brandTargets) ? frame.brandTargets : [];
  if (brandTargets.length > 0) {
    activeChannels.push('brand');
    orClauses.push({ brand: { $in: brandTargets } });
    orClauses.push({ 'searchMeta.brand': { $in: brandTargets } });
    for (const al of getBrandAliasesForTargets(brandTargets)) {
      const rx = buildSafePhraseRegex(al);
      if (rx) {
        brandRegexes.push({ alias: al, rx });
        orClauses.push({ name: rx });
        orClauses.push({ description: rx });
      }
    }
  }

  // Channel D: Product-line retrieval
  const lineTargets = Array.isArray(frame.productLineTargets) ? frame.productLineTargets : [];
  if (lineTargets.length > 0) {
    activeChannels.push('product_line');
    for (const entry of PRODUCT_LINE_ENTRIES) {
      if (lineTargets.includes(entry.lineName)) {
        for (const p of entry.phrases) {
          const rx = buildSafePhraseRegex(p);
          if (rx) {
            productLineRegexes.push({ lineName: entry.lineName, rx });
            orClauses.push({ name: rx });
          }
        }
        if (Array.isArray(entry.regexPatterns)) {
          for (const pat of entry.regexPatterns) {
            const safeFlags = pat.flags.includes('i') ? 'i' : 'i';
            const rx = new RegExp(pat.source, safeFlags);
            productLineRegexes.push({ lineName: entry.lineName, rx });
            orClauses.push({ name: rx });
          }
        }
      }
    }
  }

  // Channel D2: Electronics hardware spec retrieval across variant labels and names
  const ec = frame.electronicsConstraint || null;
  if (ec) {
    activeChannels.push('electronics_spec');
    const pushSpecRx = (rx) => {
      if (!rx) return;
      orClauses.push({ name: rx });
      orClauses.push({ 'variants.label': rx });
      orClauses.push({ 'colorVariants.variants.label': rx });
    };
    if (ec.ramGb) pushSpecRx(new RegExp(`\\b${ec.ramGb}\\s*g\\s*b\\b`, 'i'));
    if (ec.storageGb) {
      if (ec.storageGb >= 1024 && ec.storageGb % 1024 === 0) {
        pushSpecRx(new RegExp(`\\b${ec.storageGb / 1024}\\s*t\\s*b\\b`, 'i'));
      }
      pushSpecRx(new RegExp(`\\b${ec.storageGb}\\s*g\\s*b\\b`, 'i'));
    }
    if (ec.wattageW) pushSpecRx(new RegExp(`\\b${escapeRegex(ec.wattageW)}\\s*(?:watts?|w)\\b`, 'i'));
    if (ec.wireThicknessMm) pushSpecRx(new RegExp(`\\b${escapeRegex(ec.wireThicknessMm)}\\s*(?:sq\\.?\\s*)?mm\\b`, 'i'));
    if (ec.connectivity) {
      const connPat = ec.connectivity === 'Bluetooth' ? '\\bbluetooth\\b' : `\\b${ec.connectivity.charAt(0)}\\s*g\\b`;
      pushSpecRx(new RegExp(connPat, 'i'));
    }
  }

  // Channel E: Bounded Fuzzy correction retrieval (runs ALWAYS alongside other channels, not just when lexical is 0 -> fixes DEFECT-03)
  const corrList = Array.isArray(frame.correctionCandidates) ? frame.correctionCandidates : [];
  if (corrList.length > 0) {
    activeChannels.push('fuzzy_correction');
    for (const c of corrList) {
      const normSug = normalizeSearchText(c.normalizedSuggestion || c.suggestedToken);
      if (!normSug) continue;
      fuzzyCorrectionTerms.push(c);
      const rx = buildSafePhraseRegex(normSug);
      if (rx) {
        orClauses.push({ name: rx });
        orClauses.push({ brand: rx });
        orClauses.push({ 'searchMeta.brand': rx });
      }
      if (c.targetType === 'brand') {
        for (const al of getBrandAliasesForTargets([c.suggestedToken])) {
          const alRx = buildSafePhraseRegex(al);
          if (alRx) orClauses.push({ name: alRx });
        }
      }
    }
  }

  // Pure price-only query like "under 50" -> scan eligible catalog bounded by maxPrice if possible
  const isPriceOnly = Boolean(
    orClauses.length === 0 &&
    frame.priceConstraint &&
    !expTaxIds.length &&
    !brandTargets.length
  );
  if (isPriceOnly) {
    activeChannels.push('price_only_open_discovery');
  }

  const shouldFallbackFuzzyStream =
    corrList.length === 0 &&
    expTaxIds.length === 0 &&
    brandTargets.length === 0 &&
    (frame.unresolvedTerms || []).some((t) => t.length >= 4);

  return {
    shouldSkipDatabase: orClauses.length === 0 && !isPriceOnly,
    activeChannels,
    mongoCandidateClause: orClauses.length > 0 ? { $or: orClauses } : {},
    allowBoundedFuzzyFallback: shouldFallbackFuzzyStream,
    taxonomyIds: expTaxIds,
    brandTargets,
    productLineTargets: lineTargets,
    correctionCandidates: fuzzyCorrectionTerms,
    suggestPrefixMode: Boolean(options.isSuggestions)
  };
}

module.exports = {
  ADVANCED_CANDIDATE_PROJECTION,
  buildRetrievalPlan,
  buildSafePhraseRegex,
  getVerifiedPhrasesForTaxonomyIds
};
