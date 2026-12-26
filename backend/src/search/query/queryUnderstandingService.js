'use strict';

/**
 * Intelligent Customer Query Understanding Service (Phase 2B.3)
 *
 * Orchestrates deterministic, pure, side-effect-free conversion of a raw customer
 * search string into a validated structured query frame (`QUERY_VERSION = '2026-12.1'`).
 *
 * NOT YET CONNECTED to live public search routes (`GET /api/products` or
 * `GET /api/products/suggestions`). Pure offline engine ready for Phase 2B.4 retrieval.
 */

const { normalizeCustomerQuery, stripSpansFromText } = require('./queryNormalizer');
const { parsePriceConstraints } = require('./priceConstraintParser');
const { parseQuantityConstraints } = require('./quantityConstraintParser');
const { parseElectronicsSpecs } = require('./electronicsSpecParser');
const { parseAttributesAndNegation } = require('./attributeConstraintParser');
const { generateCorrectionCandidates } = require('./spellingCorrectionService');
const {
  resolveEntitiesAndIntents,
  isPlausibleGibberishOnly,
  CONVERSATIONAL_STOPWORDS
} = require('./entityIntentResolver');
const {
  QUERY_VERSION,
  buildVariantBinding,
  validateQueryFrame
} = require('./queryFrameValidator');
const { normalizeSearchText } = require('../enrichment/normalizer');

function computeFrameConfidence({
  intentType,
  interpretationStatus,
  hasTaxonomy,
  hasBrand,
  hasProductLine,
  hasPrice,
  hasQuantity,
  hasElectronics,
  hasAttributes,
  unresolvedCount,
  correctionCount
}) {
  if (interpretationStatus === 'invalid' || intentType === 'invalid_query') return 0.0;
  if (interpretationStatus === 'unknown' || intentType === 'unknown_intent') return 0.08;
  if (interpretationStatus === 'conflicting_constraints') return 0.15;
  if (intentType === 'ambiguous_search') return 0.48;

  let score = 0.35;
  if (hasProductLine) score += 0.38;
  if (hasTaxonomy) score += 0.34;
  if (hasBrand) score += 0.20;
  if (hasPrice) score += 0.08;
  if (hasQuantity) score += 0.08;
  if (hasElectronics) score += 0.08;
  if (hasAttributes) score += 0.06;

  score -= Math.min(0.25, unresolvedCount * 0.07);
  score -= Math.min(0.15, correctionCount * 0.08);

  if (intentType === 'lexical_fallback' && !hasTaxonomy && !hasBrand) {
    score = correctionCount > 0 ? 0.56 : 0.32;
  }

  return Math.round(Math.max(0.05, Math.min(0.98, score)) * 100) / 100;
}

/**
 * Understand a raw customer search query into a structured, validated query frame.
 *
 * @param {*} rawQuery
 * @param {object} [options] - Optional deterministic context `{ activeTownId, activeShopId }` (unused for filtering, carried cleanly as context hints)
 * @returns {object} Validated query understanding intermediate representation
 */
function understandQuery(rawQuery, options = {}) {
  const norm = normalizeCustomerQuery(rawQuery, options);

  if (!norm.ok) {
    const invalidFrame = {
      queryVersion: QUERY_VERSION,
      originalQuery: norm.originalQuery,
      normalizedQuery: '',
      intentType: 'invalid_query',
      interpretationStatus: 'invalid',
      recognizedEntities: [],
      taxonomyTargets: [],
      expandedTaxonomyTargets: [],
      excludedTaxonomyTargets: [],
      taxonomyMatchMode: 'none',
      brandTargets: [],
      productLineTargets: [],
      productTypeTargets: [],
      lexicalTerms: [],
      unresolvedTerms: [],
      priceConstraint: null,
      quantityConstraint: null,
      electronicsConstraint: null,
      variantBinding: null,
      requiredAttributes: [],
      excludedAttributes: [],
      excludedTerms: [],
      negativeConstraints: [],
      occasionTargets: [],
      needTargets: [],
      correctionCandidates: [],
      ambiguityCandidates: [],
      confidence: 0,
      warnings: [...norm.warnings, ...(norm.errorReason ? [norm.errorReason] : [])],
      diagnostics: {
        tokenCount: 0,
        normalizedLength: 0,
        hadConstraintConflict: false,
        medicalClaimAbstention: false,
        validationPassed: true
      }
    };
    const v = validateQueryFrame(invalidFrame);
    invalidFrame.diagnostics.validationPassed = v.valid;
    return invalidFrame;
  }

  // Stage 1: Deterministic numeric, price, electronics spec, quantity, attribute, and negation extraction
  const priceRes = parsePriceConstraints(norm.constraintSafeText);
  const elecRes = parseElectronicsSpecs(norm.constraintSafeText, priceRes.consumedSpans);
  const qtyRes = parseQuantityConstraints(norm.constraintSafeText, [
    ...priceRes.consumedSpans,
    ...elecRes.consumedSpans
  ]);
  const consumedNumericSpans = [
    ...priceRes.consumedSpans,
    ...elecRes.consumedSpans,
    ...qtyRes.consumedSpans
  ];
  const attrRes = parseAttributesAndNegation(norm.constraintSafeText, consumedNumericSpans);

  const allConsumedSpans = [...consumedNumericSpans, ...attrRes.consumedSpans];
  const residualText = stripSpansFromText(norm.constraintSafeText, allConsumedSpans);
  const residualNormalized = normalizeSearchText(residualText);

  // Stage 2: Check constraint validity (NEVER silently drop a hard constraint!)
  const hasConstraintConflict = !priceRes.valid || !qtyRes.valid || !elecRes.valid;
  if (hasConstraintConflict) {
    const conflictWarnings = [
      ...norm.warnings,
      ...priceRes.warnings,
      ...elecRes.warnings,
      ...qtyRes.warnings,
      ...attrRes.warnings
    ];
    const conflictFrame = {
      queryVersion: QUERY_VERSION,
      originalQuery: norm.originalQuery,
      normalizedQuery: norm.normalizedQuery,
      intentType: 'invalid_query',
      interpretationStatus: 'conflicting_constraints',
      recognizedEntities: [],
      taxonomyTargets: [],
      expandedTaxonomyTargets: [],
      excludedTaxonomyTargets: [],
      taxonomyMatchMode: 'none',
      brandTargets: [],
      productLineTargets: [],
      productTypeTargets: [],
      lexicalTerms: residualNormalized ? residualNormalized.split(/\s+/).filter(Boolean) : [],
      unresolvedTerms: residualNormalized ? residualNormalized.split(/\s+/).filter(Boolean) : [],
      priceConstraint: null,
      quantityConstraint: null,
      electronicsConstraint: null,
      variantBinding: null,
      requiredAttributes: attrRes.requiredAttributes,
      excludedAttributes: attrRes.excludedAttributes,
      excludedTerms: attrRes.excludedTerms,
      negativeConstraints: attrRes.negativeConstraints,
      occasionTargets: [],
      needTargets: [],
      correctionCandidates: [],
      ambiguityCandidates: [],
      confidence: 0.15,
      warnings: conflictWarnings,
      diagnostics: {
        tokenCount: norm.tokens.length,
        normalizedLength: norm.normalizedQuery.length,
        hadConstraintConflict: true,
        priceConflictReason: priceRes.conflictReason,
        quantityConflictReason: qtyRes.conflictReason,
        electronicsConflictReason: elecRes.conflictReason,
        medicalClaimAbstention: attrRes.medicalClaimAbstention,
        validationPassed: true
      }
    };
    const v = validateQueryFrame(conflictFrame);
    conflictFrame.diagnostics.validationPassed = v.valid;
    return conflictFrame;
  }

  // Stage 3: Entity, taxonomy, occasion, need, and ambiguity resolution on residual query
  const resolved = resolveEntitiesAndIntents(residualNormalized, norm.normalizedQuery);
  const medicalClaimAbstention = Boolean(attrRes.medicalClaimAbstention || resolved.medicalAbstention);

  // Exclude negated terms from lexicalTerms (so "shampoo without fragrance" doesn't treat "fragrance" as positive)
  const excludedSet = new Set(attrRes.excludedTerms.map((t) => normalizeSearchText(t)));
  const cleanUnresolved = resolved.unresolvedTerms.filter((t) => !excludedSet.has(t));

  // Stage 4: Conservative spelling correction candidates ONLY on unresolved terms
  // (never silently rewrite brands unless matched high-confidence; expose as correctionCandidates!)
  const correctionCandidates = medicalClaimAbstention || resolved.outOfDomainDetected
    ? []
    : generateCorrectionCandidates(cleanUnresolved, 3);

  // Derive positive lexical search terms (keep matched product phrases + brands + clean unresolved non-stopword terms)
  const lexicalSet = new Set();
  for (const b of resolved.brandTargets) lexicalSet.add(normalizeSearchText(b));
  for (const p of resolved.matchedPhrases) {
    const np = normalizeSearchText(p);
    if (np && !excludedSet.has(np)) lexicalSet.add(np);
  }
  for (const u of cleanUnresolved) {
    if (!CONVERSATIONAL_STOPWORDS.has(u) && !excludedSet.has(u)) {
      lexicalSet.add(u);
    }
  }
  const lexicalTerms = Array.from(lexicalSet).filter(Boolean);

  // Stage 5: Deterministic Intent Classification & Interpretation Status
  const hasPrice = Boolean(priceRes.priceConstraint);
  const hasQuantity = Boolean(qtyRes.quantityConstraint);
  const hasElectronics = Boolean(elecRes.electronicsConstraint);
  const hasAttributes = attrRes.requiredAttributes.length > 0 || attrRes.excludedAttributes.length > 0 || attrRes.excludedTerms.length > 0;
  const hasConstraints = hasPrice || hasQuantity || hasElectronics || hasAttributes;
  const hasBrand = resolved.brandTargets.length > 0;
  const hasProductLine = resolved.productLineTargets.length > 0;
  const hasTaxonomy = resolved.taxonomyTargets.length > 0;
  const hasOccasionOrNeed = resolved.occasionTargets.length > 0 || resolved.needTargets.length > 0;

  let intentType = 'unknown_intent';
  let interpretationStatus = 'unknown';

  if (medicalClaimAbstention || resolved.outOfDomainDetected) {
    intentType = 'unknown_intent';
    interpretationStatus = 'unknown';
  } else if (resolved.ambiguityTriggered && !hasTaxonomy) {
    intentType = 'ambiguous_search';
    interpretationStatus = 'ambiguous';
  } else if (hasOccasionOrNeed) {
    intentType = 'occasion_discovery';
    interpretationStatus = cleanUnresolved.length > 0 && correctionCandidates.length === 0
      ? 'partially_resolved'
      : 'resolved';
  } else if (priceRes.priceOnlyQuery && !hasTaxonomy && !hasBrand && !hasProductLine) {
    // Price-only query like "under 50" is partially resolved / open-budget filter
    intentType = 'constrained_product_search';
    interpretationStatus = 'partially_resolved';
  } else if (hasConstraints) {
    if (hasAttributes && !hasTaxonomy && !hasBrand && !hasProductLine && !hasPrice && !hasQuantity && cleanUnresolved.length === 0) {
      intentType = 'attribute_search';
      interpretationStatus = 'resolved';
    } else {
      intentType = 'constrained_product_search';
      if ((hasTaxonomy || hasBrand || hasProductLine) && correctionCandidates.length === 0 && cleanUnresolved.length === 0) {
        interpretationStatus = 'resolved';
      } else if (hasTaxonomy || hasBrand || hasProductLine || correctionCandidates.length > 0) {
        interpretationStatus = 'partially_resolved';
      } else {
        interpretationStatus = cleanUnresolved.length > 0 ? 'partially_resolved' : 'unresolved';
      }
    }
  } else if (hasProductLine) {
    intentType = 'exact_product_search';
    interpretationStatus = 'resolved';
  } else if (hasBrand && hasTaxonomy) {
    intentType = 'brand_product_search';
    interpretationStatus = cleanUnresolved.length === 0 ? 'resolved' : 'partially_resolved';
  } else if (hasBrand && !hasTaxonomy) {
    intentType = 'brand_search';
    interpretationStatus = cleanUnresolved.length === 0 ? 'resolved' : 'partially_resolved';
  } else if (hasTaxonomy) {
    intentType = resolved.taxonomyMatchMode === 'descendants'
      ? 'category_discovery'
      : 'product_type_search';
    interpretationStatus = cleanUnresolved.length === 0 ? 'resolved' : 'partially_resolved';
  } else if (correctionCandidates.length > 0) {
    intentType = 'lexical_fallback';
    interpretationStatus = 'partially_resolved';
  } else if (isPlausibleGibberishOnly(norm.tokens)) {
    intentType = 'unknown_intent';
    interpretationStatus = 'unknown';
  } else if (cleanUnresolved.length > 0) {
    intentType = 'lexical_fallback';
    interpretationStatus = 'unresolved';
  } else {
    intentType = 'unknown_intent';
    interpretationStatus = 'unknown';
  }

  const allWarnings = Array.from(new Set([
    ...norm.warnings,
    ...priceRes.warnings,
    ...elecRes.warnings,
    ...qtyRes.warnings,
    ...attrRes.warnings,
    ...resolved.warnings,
    ...(correctionCandidates.length > 0
      ? [`Spelling suggestions generated (${correctionCandidates.map((c) => `${c.originalToken}->${c.suggestedToken}`).join(', ')}); not treated as confirmed explicit entities`]
      : [])
  ]));

  const variantBinding = buildVariantBinding(
    priceRes.priceConstraint,
    qtyRes.quantityConstraint,
    elecRes.electronicsConstraint
  );
  const confidence = computeFrameConfidence({
    intentType,
    interpretationStatus,
    hasTaxonomy,
    hasBrand,
    hasProductLine,
    hasPrice,
    hasQuantity,
    hasElectronics,
    hasAttributes,
    unresolvedCount: cleanUnresolved.length,
    correctionCount: correctionCandidates.length
  });

  const frame = {
    queryVersion: QUERY_VERSION,
    originalQuery: norm.originalQuery,
    normalizedQuery: norm.normalizedQuery,
    intentType,
    interpretationStatus,
    recognizedEntities: resolved.recognizedEntities,
    taxonomyTargets: resolved.taxonomyTargets,
    expandedTaxonomyTargets: resolved.expandedTaxonomyTargets,
    excludedTaxonomyTargets: resolved.excludedTaxonomyTargets,
    taxonomyMatchMode: resolved.taxonomyMatchMode,
    brandTargets: resolved.brandTargets,
    productLineTargets: resolved.productLineTargets,
    productTypeTargets: resolved.productTypeTargets,
    lexicalTerms,
    unresolvedTerms: cleanUnresolved,
    priceConstraint: priceRes.priceConstraint,
    quantityConstraint: qtyRes.quantityConstraint,
    electronicsConstraint: elecRes.electronicsConstraint,
    variantBinding,
    requiredAttributes: attrRes.requiredAttributes,
    excludedAttributes: attrRes.excludedAttributes,
    excludedTerms: attrRes.excludedTerms,
    negativeConstraints: attrRes.negativeConstraints,
    occasionTargets: resolved.occasionTargets,
    needTargets: resolved.needTargets,
    correctionCandidates,
    ambiguityCandidates: resolved.ambiguityCandidates,
    confidence,
    warnings: allWarnings,
    diagnostics: {
      tokenCount: norm.tokens.length,
      normalizedLength: norm.normalizedQuery.length,
      hasNonAsciiScript: norm.hasNonAsciiScript,
      hadConstraintConflict: false,
      medicalClaimAbstention,
      outOfDomainDetected: resolved.outOfDomainDetected,
      ambiguousCountHint: qtyRes.ambiguousCountHint,
      validationPassed: true
    }
  };

  const validation = validateQueryFrame(frame);
  if (!validation.valid) {
    throw new Error(`Internal query frame validation failure: ${validation.errors.join('; ')}`);
  }

  return frame;
}

module.exports = {
  understandQuery
};
