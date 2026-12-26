'use strict';

/**
 * Authoritative Search Metadata Resolver (Phase 2B.4)
 *
 * Enforces Section 3D & Section 7 invariants:
 * - Never trusts stale, malformed, or 'unclassified.unknown' stored `searchMeta`.
 * - Falls back to bounded in-memory deterministic classification when metadata is missing or stale.
 * - Never writes to MongoDB and never mutates input Product documents.
 */

const {
  classifyProduct,
  detectBrand,
  detectProductLine,
  extractProductAttributes,
  validateExistingSearchMetaForIdempotency,
  isSearchMetadataStale
} = require('../enrichment/enrichmentService');
const { normalizeSearchText } = require('../enrichment/normalizer');

function buildAttributeLookup(attributes = [], textCorpus = '') {
  const spfValues = [];
  let sugarFree = false;
  let unsweetened = false;
  let fragranceFree = false;

  for (const attr of Array.isArray(attributes) ? attributes : []) {
    if (!attr || !attr.key) continue;
    const k = String(attr.key).toLowerCase();
    const v = String(attr.value || '').toLowerCase();
    if (k === 'spf') {
      const n = Number(v);
      if (Number.isFinite(n)) spfValues.push(n);
    } else if (k === 'sugar_free' && v === 'true') {
      sugarFree = true;
    } else if (k === 'unsweetened' && v === 'true') {
      unsweetened = true;
    } else if (k === 'fragrance_free' && v === 'true') {
      fragranceFree = true;
    }
  }

  const normText = normalizeSearchText(textCorpus);
  if (normText) {
    for (const m of normText.matchAll(/\bspf\s*(\d{1,3})\b/g)) {
      const val = Number(m[1]);
      if (Number.isFinite(val) && !spfValues.includes(val)) spfValues.push(val);
    }
    if (/\b(?:sugar free|zero sugar|no added sugar)\b/.test(normText)) sugarFree = true;
    if (/\bunsweetened\b/.test(normText)) unsweetened = true;
    if (/\b(?:fragrance free|unscented|zero fragrance|without added fragrance|no added fragrance|without fragrance)\b/.test(normText)) {
      fragranceFree = true;
    }
  }

  return {
    spfValues,
    sugarFree,
    unsweetened,
    fragranceFree
  };
}

/**
 * Resolves trustworthy metadata for a single product candidate purely in memory.
 */
function resolveCandidateMetadata(product) {
  const rawMeta = product?.searchMeta || null;
  const textCorpus = `${product?.name || ''} ${product?.description || ''}`;

  if (rawMeta) {
    const validCheck = validateExistingSearchMetaForIdempotency(rawMeta);
    const staleCheck = isSearchMetadataStale(product);
    const isUnclassified = rawMeta.primaryTaxonomyId === 'unclassified.unknown';

    if (validCheck.valid && !staleCheck.isStale && !isUnclassified) {
      const lineRes = detectProductLine(product);
      const isProtected = rawMeta.isManuallyVerified === true ||
        ['manual_review', 'merchant_provided', 'ai_assisted'].includes(rawMeta.source);

      return {
        metadataSource: isProtected ? 'valid_protected' : 'valid_fresh',
        staleMetaIgnored: false,
        taxonomyIds: [...rawMeta.taxonomyIds],
        primaryTaxonomyId: rawMeta.primaryTaxonomyId,
        brand: rawMeta.brand || (detectBrand(product).brand || null),
        productLine: lineRes.matched ? lineRes.line.lineName : null,
        productType: rawMeta.productType || null,
        attributes: buildAttributeLookup(rawMeta.attributes, textCorpus),
        confidence: typeof rawMeta.confidence === 'number' ? rawMeta.confidence : 0.85,
        isAmbiguous: false,
        isUnclassified: false
      };
    }
  }

  // Fallback: run bounded deterministic in-memory enrichment (stale or missing meta is NEVER trusted)
  const staleMetaIgnored = Boolean(rawMeta);
  const brandRes = detectBrand(product);
  const lineRes = detectProductLine(product);
  const attrList = extractProductAttributes(product);
  let clsRes = classifyProduct(product);

  // Title authority recovery: if full-text classification flagged AMBIGUOUS only due to a
  // name-vs-description split (e.g. "Face Wash" title vs "facial cleanser" description),
  // use name-only classification when the title itself is unambiguous.
  if (clsRes.outcome === 'AMBIGUOUS' && product?.description) {
    const nameOnlyCls = classifyProduct({ ...product, description: '' });
    if (nameOnlyCls.outcome === 'CLASSIFIED' || nameOnlyCls.outcome === 'MULTI_CATEGORY') {
      clsRes = nameOnlyCls;
    }
  }

  const isAmbiguous = clsRes.outcome === 'AMBIGUOUS';
  const isUnclassified = clsRes.outcome === 'UNCLASSIFIED';
  const taxonomyIds = Array.isArray(clsRes.taxonomyIds)
    ? clsRes.taxonomyIds.filter((id) => id && id !== 'unclassified.unknown')
    : [];

  let primaryTaxonomyId = clsRes.primaryTaxonomyId && clsRes.primaryTaxonomyId !== 'unclassified.unknown'
    ? clsRes.primaryTaxonomyId
    : null;

  // Preserve legitimate multi-meaning candidates when ambiguous so lexical search can evaluate them safely
  const ambiguityCandidateIds = isAmbiguous && Array.isArray(clsRes.ambiguityCandidates)
    ? clsRes.ambiguityCandidates
    : [];

  let metadataSource = 'missing_recomputed';
  if (staleMetaIgnored) metadataSource = 'stale_recomputed';
  if (isAmbiguous) metadataSource = staleMetaIgnored ? 'stale_recomputed_ambiguous' : 'ambiguous';
  else if (isUnclassified) metadataSource = staleMetaIgnored ? 'stale_recomputed_unclassified' : 'unclassified';

  return {
    metadataSource,
    staleMetaIgnored,
    taxonomyIds,
    primaryTaxonomyId,
    ambiguityCandidateIds,
    brand: brandRes.matched ? brandRes.brand : (product?.brand ? String(product.brand).trim() : null),
    productLine: lineRes.matched ? lineRes.line.lineName : null,
    productType: clsRes.productType || null,
    attributes: buildAttributeLookup(attrList, textCorpus),
    confidence: typeof clsRes.confidence === 'number' ? clsRes.confidence : 0,
    isAmbiguous,
    isUnclassified
  };
}

module.exports = {
  resolveCandidateMetadata,
  buildAttributeLookup
};
