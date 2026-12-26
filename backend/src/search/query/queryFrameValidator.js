'use strict';

/**
 * Structured Query Intermediate Representation (IR) Schema & Validator (Phase 2B.3)
 *
 * Canonical Conventions:
 * - Missing scalar constraints (`priceConstraint`, `quantityConstraint`, `variantBinding`) MUST be `null`.
 * - Missing list fields MUST be `[]` (empty array), never `undefined` or `null`.
 * - `priceConstraint` stores both rupees (`min`, `max`) and integer paise (`minPaise`, `maxPaise`)
 *   to keep comparisons safe from float drift and backward-compatible with readable IR JSON.
 * - `variantBinding`: explicit indicator telling future Phase 2B.4 execution whether
 *   quantity/unit & price constraints must be satisfied on the SAME purchasable SKU/variant.
 */

const { getTaxonomyNode } = require('../taxonomy/taxonomyService');
const { QUERY_BOUNDS } = require('./queryNormalizer');

const QUERY_VERSION = '2026-12.3';

const VALID_INTENT_TYPES = Object.freeze([
  'exact_product_search',
  'product_type_search',
  'category_discovery',
  'brand_search',
  'brand_product_search',
  'constrained_product_search',
  'attribute_search',
  'occasion_discovery',
  'ambiguous_search',
  'lexical_fallback',
  'unknown_intent',
  'invalid_query'
]);

const VALID_INTERPRETATION_STATUSES = Object.freeze([
  'resolved',
  'partially_resolved',
  'ambiguous',
  'conflicting_constraints',
  'unresolved',
  'unknown',
  'invalid'
]);

const VALID_TAXONOMY_MATCH_MODES = Object.freeze([
  'none',
  'exact',
  'descendants',
  'occasion_expansion'
]);

/**
 * Build explicit variant-binding metadata (Section 13).
 *
 * Future retrieval MUST NOT satisfy size from variant A (e.g., 1L = ₹90) and
 * price from variant B (e.g., 500ml = ₹35) when both constraints co-occur.
 */
function buildVariantBinding(priceConstraint, quantityConstraint, electronicsConstraint = null) {
  if (!priceConstraint && !quantityConstraint && !electronicsConstraint) {
    return null;
  }

  const hasMulti =
    Boolean(priceConstraint && quantityConstraint) ||
    Boolean(priceConstraint && electronicsConstraint) ||
    Boolean(quantityConstraint && electronicsConstraint);

  const requiredElectronicsFields = electronicsConstraint
    ? Object.freeze(
        ['ramGb', 'storageGb', 'wattageW', 'wireThicknessMm', 'connectivity']
          .filter((k) => electronicsConstraint[k] !== null && electronicsConstraint[k] !== undefined)
      )
    : Object.freeze([]);

  return Object.freeze({
    scope: 'same_purchasable_variant',
    enforceJointWithPrice: Boolean(priceConstraint && (quantityConstraint || electronicsConstraint)),
    enforceJointWithElectronics: Boolean(electronicsConstraint && (priceConstraint || quantityConstraint)),
    requiredUnitDimension: quantityConstraint ? quantityConstraint.dimension : null,
    requiredElectronicsFields,
    priceSourcePrecedence: Object.freeze(['matchedVariant.price', 'matchedColor.price', 'retailPrice_or_price']),
    requirePositiveVariantStock: true,
    note: hasMulti
      ? 'Size/quantity/electronics specs and price MUST all match the exact same in-stock variant or base SKU'
      : 'Constraint applies at candidate variant/base SKU evaluation level'
  });
}

function validateQueryFrame(frame) {
  const errors = [];

  if (!frame || typeof frame !== 'object' || Array.isArray(frame)) {
    return { valid: false, errors: ['Frame must be a non-null plain object'] };
  }

  if (frame.queryVersion !== QUERY_VERSION) {
    errors.push(`Unsupported or missing queryVersion: ${frame.queryVersion}`);
  }

  if (!VALID_INTENT_TYPES.includes(frame.intentType)) {
    errors.push(`Invalid intentType: ${frame.intentType}`);
  }

  if (!VALID_INTERPRETATION_STATUSES.includes(frame.interpretationStatus)) {
    errors.push(`Invalid interpretationStatus: ${frame.interpretationStatus}`);
  }

  if (!VALID_TAXONOMY_MATCH_MODES.includes(frame.taxonomyMatchMode)) {
    errors.push(`Invalid taxonomyMatchMode: ${frame.taxonomyMatchMode}`);
  }

  const requiredArrays = [
    'recognizedEntities',
    'taxonomyTargets',
    'expandedTaxonomyTargets',
    'excludedTaxonomyTargets',
    'brandTargets',
    'productLineTargets',
    'productTypeTargets',
    'lexicalTerms',
    'unresolvedTerms',
    'requiredAttributes',
    'excludedAttributes',
    'excludedTerms',
    'negativeConstraints',
    'occasionTargets',
    'needTargets',
    'correctionCandidates',
    'ambiguityCandidates',
    'warnings'
  ];

  for (const field of requiredArrays) {
    if (!Array.isArray(frame[field])) {
      errors.push(`Field '${field}' must be an Array`);
    }
  }

  if (Array.isArray(frame.taxonomyTargets)) {
    for (const id of frame.taxonomyTargets) {
      if (!getTaxonomyNode(id)) {
        errors.push(`Unknown taxonomyTarget '${id}' for taxonomy version`);
      }
    }
    if (frame.taxonomyTargets.length === 0 && frame.taxonomyMatchMode !== 'none') {
      errors.push(`taxonomyMatchMode must be 'none' when taxonomyTargets is empty`);
    }
    if (frame.taxonomyTargets.length > 0 && frame.taxonomyMatchMode === 'none') {
      errors.push(`taxonomyMatchMode cannot be 'none' when taxonomyTargets is non-empty`);
    }
  }

  if (typeof frame.confidence !== 'number' || Number.isNaN(frame.confidence) || frame.confidence < 0 || frame.confidence > 1) {
    errors.push(`confidence must be a finite number in [0, 1]; got ${frame.confidence}`);
  }

  if (frame.priceConstraint !== null) {
    const pc = frame.priceConstraint;
    if (typeof pc !== 'object' || Array.isArray(pc)) {
      errors.push('priceConstraint must be null or a plain object');
    } else {
      if (pc.currency !== 'INR') errors.push(`priceConstraint.currency must be 'INR', got ${pc.currency}`);
      if (pc.min !== null && (typeof pc.min !== 'number' || !Number.isFinite(pc.min) || pc.min <= 0 || pc.min > QUERY_BOUNDS.MAX_PRICE_RUPEES)) {
        errors.push(`Invalid priceConstraint.min: ${pc.min}`);
      }
      if (pc.max !== null && (typeof pc.max !== 'number' || !Number.isFinite(pc.max) || pc.max <= 0 || pc.max > QUERY_BOUNDS.MAX_PRICE_RUPEES)) {
        errors.push(`Invalid priceConstraint.max: ${pc.max}`);
      }
      if (pc.min !== null && pc.max !== null) {
        if (pc.min > pc.max) errors.push('priceConstraint.min cannot exceed priceConstraint.max');
        if (pc.min === pc.max && (!pc.minInclusive || !pc.maxInclusive)) {
          errors.push('Empty single-point exclusive price range cannot exist');
        }
      }
    }
  }

  if (frame.quantityConstraint !== null) {
    const qc = frame.quantityConstraint;
    if (typeof qc !== 'object' || Array.isArray(qc)) {
      errors.push('quantityConstraint must be null or a plain object');
    } else {
      if (!['weight', 'volume', 'count'].includes(qc.dimension)) {
        errors.push(`Invalid quantityConstraint.dimension: ${qc.dimension}`);
      }
      if (typeof qc.value !== 'number' || !Number.isFinite(qc.value) || qc.value <= 0) {
        errors.push(`Invalid quantityConstraint.value: ${qc.value}`);
      }
    }
  }

  if (frame.electronicsConstraint !== undefined && frame.electronicsConstraint !== null) {
    const ec = frame.electronicsConstraint;
    if (typeof ec !== 'object' || Array.isArray(ec)) {
      errors.push('electronicsConstraint must be null or a plain object');
    } else {
      for (const numField of ['ramGb', 'storageGb', 'wattageW', 'wireThicknessMm']) {
        if (ec[numField] !== null && ec[numField] !== undefined && (typeof ec[numField] !== 'number' || !Number.isFinite(ec[numField]) || ec[numField] <= 0)) {
          errors.push(`Invalid electronicsConstraint.${numField}: ${ec[numField]}`);
        }
      }
      if (ec.connectivity !== null && ec.connectivity !== undefined && !['5G', '4G', 'Bluetooth', 'USB-C'].includes(ec.connectivity)) {
        errors.push(`Invalid electronicsConstraint.connectivity: ${ec.connectivity}`);
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

module.exports = {
  QUERY_VERSION,
  VALID_INTENT_TYPES,
  VALID_INTERPRETATION_STATUSES,
  VALID_TAXONOMY_MATCH_MODES,
  buildVariantBinding,
  validateQueryFrame
};
