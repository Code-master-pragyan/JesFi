'use strict';

/**
 * Deterministic Multi-Channel Evidence Relevance Ranker (Phase 2B.4)
 *
 * Explicit Documented Score Tiers & Bounded Secondary Signals:
 * - Primary relevance tier determines hierarchy cleanly (secondary bonus capped at 15 pts
 *   so high-selling or nearby unrelated products NEVER override relevance).
 *
 * Tiers:
 *   850 : Exact normalized product name match
 *   800 : Exact curated product-line match
 *   720 : Explicit brand + matching leaf taxonomy / product type
 *   690 : Contextual typo-corrected brand + matching leaf taxonomy
 *   620 : Verified leaf taxonomy + name phrase match
 *   580 : Verified leaf taxonomy match (e.g. description/variant/multilingual alias)
 *   500 : Verified category branch descendant match (e.g. "skin care", "dairy products")
 *   420 : Verified typo-corrected product type / suggestion match
 *   360 : Curated occasion / safe need discovery match
 *   280 : Strong ambiguous or lexical multi-token name match
 *   180 : Weak partial lexical match
 *
 * Secondary Signals (Max 15 pts total):
 *   +4  : Shop isAcceptingOrders !== false
 *   +5  : Direct normalized phrase in product name / verified fresh metadata
 *   +3  : Rating & delivered soldCount quality signal
 *   +3  : Nearest distance bonus (<=2km:+3, <=5km:+2, <=10km:+1)
 */

const { normalizeSearchText, containsPhraseWithBoundary } = require('../enrichment/normalizer');

const CONTROLLED_RANKING_CANONICAL_TOKENS = Object.freeze({
  briyani: 'biryani',
  sabdwich: 'sandwich',
  magii: 'maggi',
  maggie: 'maggi',
  dail: 'dal',
  mong: 'moong',
  masur: 'masoor',
  ata: 'atta',
  ashirwad: 'aashirvaad',
  ashirvaad: 'aashirvaad',
  poori: 'puri',
  chiken: 'chicken',
  chilly: 'chilli',
  lolipop: 'lollipop',
  omlette: 'omelette',
  pokora: 'pakoda'
});

function canonicalizeControlledTokens(normText) {
  if (!normText) return '';
  return normText
    .split(' ')
    .map((tok) => CONTROLLED_RANKING_CANONICAL_TOKENS[tok] || tok)
    .join(' ');
}

const RANKING_TIER_WEIGHTS = Object.freeze({
  EXACT_PRODUCT_IDENTITY: 850,
  EXACT_PRODUCT_LINE: 800,
  EXPLICIT_BRAND_AND_TYPE: 720,
  CORRECTED_BRAND_AND_TYPE: 690,
  LEAF_TAXONOMY_NAME_PHRASE: 620,
  LEAF_TAXONOMY_MATCH: 580,
  CATEGORY_DESCENDANT_MATCH: 500,
  TYPO_PRODUCT_TYPE_MATCH: 420,
  OCCASION_OR_NEED_MATCH: 360,
  EXPLICIT_BRAND_ONLY: 330,
  STRONG_AMBIGUOUS_OR_LEXICAL: 280,
  PARTIAL_LEXICAL_FALLBACK: 180,
  MAX_SECONDARY_BONUS: 15
});

function computeCandidateRelevanceScore({ product, meta, frame, distanceKm = null }) {
  const normName = normalizeSearchText(product?.name || '');
  const normQuery = normalizeSearchText(frame?.normalizedQuery || '');

  let tierScore = 0;
  let matchedTier = 'PARTIAL_LEXICAL_FALLBACK';
  const evidenceReasons = [];

  // 1. Exact product identity
  if (normQuery && normName === normQuery) {
    tierScore = RANKING_TIER_WEIGHTS.EXACT_PRODUCT_IDENTITY;
    matchedTier = 'EXACT_PRODUCT_IDENTITY';
    evidenceReasons.push('exact_normalized_name');
  } else if (
    Array.isArray(frame?.productLineTargets) &&
    frame.productLineTargets.length > 0 &&
    meta.productLine &&
    frame.productLineTargets.some((l) => normalizeSearchText(l) === normalizeSearchText(meta.productLine))
  ) {
    tierScore = RANKING_TIER_WEIGHTS.EXACT_PRODUCT_LINE;
    matchedTier = 'EXACT_PRODUCT_LINE';
    evidenceReasons.push(`product_line:${meta.productLine}`);
  } else {
    const prodBrandNorm = normalizeSearchText(meta.brand || '');
    const explicitBrandMatch = (frame?.brandTargets || []).some((b) => normalizeSearchText(b) === prodBrandNorm);
    const corrBrands = (frame?.correctionCandidates || []).filter((c) => c.targetType === 'brand');
    const correctedBrandMatch = corrBrands.some(
      (c) => normalizeSearchText(c.suggestedToken) === prodBrandNorm || containsPhraseWithBoundary(normName, normalizeSearchText(c.normalizedSuggestion))
    );
    const expTargets = new Set(frame?.expandedTaxonomyTargets || []);
    const taxMatch = (meta.taxonomyIds || []).some((id) => expTargets.has(id));
    const exactPhraseHit = (frame?.productTypeTargets || []).some((pt) => containsPhraseWithBoundary(normName, normalizeSearchText(pt)));

    if (explicitBrandMatch && taxMatch && frame?.taxonomyMatchMode === 'exact') {
      tierScore = RANKING_TIER_WEIGHTS.EXPLICIT_BRAND_AND_TYPE;
      matchedTier = 'EXPLICIT_BRAND_AND_TYPE';
      evidenceReasons.push(`brand:${meta.brand}`, `taxonomy:${meta.primaryTaxonomyId}`);
    } else if (correctedBrandMatch && taxMatch) {
      tierScore = RANKING_TIER_WEIGHTS.CORRECTED_BRAND_AND_TYPE;
      matchedTier = 'CORRECTED_BRAND_AND_TYPE';
      evidenceReasons.push(`typo_brand:${meta.brand || prodBrandNorm}`, `taxonomy:${meta.primaryTaxonomyId}`);
    } else if (taxMatch && frame?.taxonomyMatchMode === 'exact') {
      tierScore = exactPhraseHit || (normQuery && normName.includes(normQuery))
        ? RANKING_TIER_WEIGHTS.LEAF_TAXONOMY_NAME_PHRASE
        : RANKING_TIER_WEIGHTS.LEAF_TAXONOMY_MATCH;
      matchedTier = 'LEAF_TAXONOMY_MATCH';
      evidenceReasons.push(`leaf_taxonomy:${meta.primaryTaxonomyId}`);
    } else if (taxMatch && frame?.taxonomyMatchMode === 'descendants') {
      tierScore = RANKING_TIER_WEIGHTS.CATEGORY_DESCENDANT_MATCH;
      matchedTier = 'CATEGORY_DESCENDANT_MATCH';
      evidenceReasons.push(`category_descendant:${meta.primaryTaxonomyId}`);
    } else if (taxMatch && frame?.taxonomyMatchMode === 'occasion_expansion') {
      tierScore = RANKING_TIER_WEIGHTS.OCCASION_OR_NEED_MATCH;
      matchedTier = 'OCCASION_OR_NEED_MATCH';
      evidenceReasons.push(`occasion_need:${meta.primaryTaxonomyId}`);
    } else if (explicitBrandMatch) {
      tierScore = RANKING_TIER_WEIGHTS.EXPLICIT_BRAND_ONLY;
      matchedTier = 'EXPLICIT_BRAND_ONLY';
      evidenceReasons.push(`brand_only:${meta.brand}`);
    } else {
      const corrTypes = (frame?.correctionCandidates || []).filter((c) => c.targetType === 'product_type');
      const corrTypeHit = corrTypes.some((c) => containsPhraseWithBoundary(normName, normalizeSearchText(c.normalizedSuggestion)));
      if (corrTypeHit || correctedBrandMatch) {
        tierScore = RANKING_TIER_WEIGHTS.TYPO_PRODUCT_TYPE_MATCH;
        matchedTier = 'TYPO_PRODUCT_TYPE_MATCH';
        evidenceReasons.push('typo_candidate_hit');
      } else {
        const queryTokens = (frame?.normalizedQuery || '').split(/\s+/).filter((t) => t.length >= 2);
        const allInName = queryTokens.length > 0 && queryTokens.every((t) => containsPhraseWithBoundary(normName, t));
        if (allInName || (normQuery && containsPhraseWithBoundary(normName, normQuery))) {
          tierScore = RANKING_TIER_WEIGHTS.STRONG_AMBIGUOUS_OR_LEXICAL;
          matchedTier = 'STRONG_AMBIGUOUS_OR_LEXICAL';
          evidenceReasons.push('all_lexical_tokens_in_name');
        } else {
          const someInName = queryTokens.some((t) => containsPhraseWithBoundary(normName, t));
          tierScore = someInName ? RANKING_TIER_WEIGHTS.PARTIAL_LEXICAL_FALLBACK : 110;
          matchedTier = 'PARTIAL_LEXICAL_FALLBACK';
        }
      }
    }
  }

  // Exact sub-query / canonical modifier bonus (keeps "Amul Taaza Milk" above "Amul Gold UHT Milk",
  // "Mamaearth Tea Tree Face Wash" above Neem, and controlled spelling equivalents top-ranked)
  if (normQuery && normQuery.length >= 3) {
    const canonName = canonicalizeControlledTokens(normName);
    const canonQuery = canonicalizeControlledTokens(normQuery);
    const qTokens = canonQuery.split(/\s+/).filter((t) => t.length >= 3);
    if (qTokens.length >= 2 && qTokens.every((t) => containsPhraseWithBoundary(canonName, t))) {
      tierScore += 120;
      evidenceReasons.push('all_query_tokens_in_name_boost');
    } else if (normName.includes(normQuery) || canonName.includes(canonQuery)) {
      tierScore += 60;
      evidenceReasons.push('query_phrase_in_name_boost');
    }
  }

  // 2. Bounded Secondary Signals (Strictly <= MAX_SECONDARY_BONUS = 15)
  let secondary = 0;
  if (!product.shop || product.shop.isAcceptingOrders !== false) {
    secondary += 4;
  }
  if (meta.metadataSource === 'valid_protected' || meta.metadataSource === 'valid_fresh' || (normQuery && normName.includes(normQuery))) {
    secondary += 5;
  } else if (meta.metadataSource === 'missing_recomputed' || meta.metadataSource === 'stale_recomputed') {
    secondary += 2;
  }
  const ratingVal = Number(product.rating || 0);
  const soldVal = Number(product.soldCount || 0);
  secondary += Math.min(3, (ratingVal >= 4 ? 1.5 : 0) + Math.min(1.5, soldVal / 100));
  if (distanceKm !== null && Number.isFinite(distanceKm)) {
    if (distanceKm <= 2) secondary += 3;
    else if (distanceKm <= 5) secondary += 2;
    else if (distanceKm <= 10) secondary += 1;
  }
  secondary = Math.min(RANKING_TIER_WEIGHTS.MAX_SECONDARY_BONUS, secondary);

  return {
    totalScore: Math.round((tierScore + secondary) * 100) / 100,
    tierScore,
    secondaryScore: Math.round(secondary * 100) / 100,
    matchedTier,
    evidenceReasons
  };
}

/**
 * Deterministic comparator supporting explicit price sorts and relevance-first default sorting.
 */
function rankAdvancedCandidates(entries, sortMode = 'distance_asc') {
  return [...entries].sort((a, b) => {
    if (sortMode === 'price_asc') {
      const pA = Number(a.effectiveMinPrice ?? a.basePrice ?? 0);
      const pB = Number(b.effectiveMinPrice ?? b.basePrice ?? 0);
      if (pA !== pB) return pA - pB;
    } else if (sortMode === 'price_desc') {
      const pA = Number(a.effectiveMinPrice ?? a.basePrice ?? 0);
      const pB = Number(b.effectiveMinPrice ?? b.basePrice ?? 0);
      if (pA !== pB) return pB - pA;
    } else {
      // Relevance tier/score dominates first
      if (a.score !== b.score) return b.score - a.score;
      const dA = a.distanceKm !== null && a.distanceKm !== undefined ? a.distanceKm : 999999;
      const dB = b.distanceKm !== null && b.distanceKm !== undefined ? b.distanceKm : 999999;
      if (dA !== dB) return dA - dB;
    }

    if (a.score !== b.score) return b.score - a.score;
    const soldA = Number(a.soldCount || 0);
    const soldB = Number(b.soldCount || 0);
    if (soldA !== soldB) return soldB - soldA;
    const nameCmp = String(a.name || '').localeCompare(String(b.name || ''));
    if (nameCmp !== 0) return nameCmp;
    return String(a.idStr || '').localeCompare(String(b.idStr || ''));
  });
}

module.exports = {
  RANKING_TIER_WEIGHTS,
  computeCandidateRelevanceScore,
  rankAdvancedCandidates
};
