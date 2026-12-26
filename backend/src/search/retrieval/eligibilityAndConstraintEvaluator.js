'use strict';

/**
 * Authoritative Eligibility, Taxonomy, Brand, Attribute & Negation Gate (Phase 2B.4)
 *
 * Applied AFTER multi-channel candidate merging and BEFORE ranking/pagination.
 * Hard constraints CANNOT be overridden by relevance score or popularity.
 */

const { normalizeSearchText, containsPhraseWithBoundary } = require('../enrichment/normalizer');
const { evaluateVariantConstraints } = require('./variantConstraintEvaluator');

/**
 * Strip explicit absence phrases before checking ingredient substring violations
 * (Section 3B: "Fragrance Free Shampoo" must NOT be rejected for containing "fragrance").
 */
function stripAffirmativeAbsencePhrases(normText) {
  return normText
    .replace(/\b(?:fragrance\s+free|zero\s+fragrance|without\s+(?:added\s+)?fragrance|no\s+(?:added\s+)?fragrance)\b/g, ' ')
    .replace(/\b(?:sugar\s+free|zero\s+sugar|no\s+added\s+sugar|without\s+(?:added\s+)?sugar)\b/g, ' ')
    .replace(/\b(?:sulfate\s+free|sulphate\s+free|paraben\s+free|sls\s+free)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function evaluateAttributesAndNegation(product, meta, frame) {
  const reqAttrs = Array.isArray(frame?.requiredAttributes) ? frame.requiredAttributes : [];
  const negList = Array.isArray(frame?.negativeConstraints) ? frame.negativeConstraints : [];
  const corpus = normalizeSearchText(`${product?.name || ''} ${product?.description || ''}`);
  const corpusStripped = stripAffirmativeAbsencePhrases(corpus);

  // 1. Required affirmative attributes
  for (const req of reqAttrs) {
    if (req.key === 'sugar_free') {
      if (!meta.attributes.sugarFree) {
        return { passed: false, reason: 'missing_affirmative_sugar_free_evidence' };
      }
    } else if (req.key === 'unsweetened') {
      if (!meta.attributes.unsweetened) {
        return { passed: false, reason: 'missing_affirmative_unsweetened_evidence' };
      }
    } else if (req.key === 'fragrance_free') {
      if (!meta.attributes.fragranceFree) {
        return { passed: false, reason: 'missing_affirmative_fragrance_free_evidence' };
      }
    } else if (req.key === 'spf') {
      const targetSpf = Number(req.value);
      const spfs = meta.attributes.spfValues || [];
      if (spfs.length === 0) {
        return { passed: false, reason: 'missing_affirmative_spf_evidence' };
      }
      const matched = spfs.some((s) => {
        if (req.operator === 'eq') return s === targetSpf;
        if (req.operator === 'gte') return s >= targetSpf;
        if (req.operator === 'gt') return s > targetSpf;
        return s === targetSpf;
      });
      if (!matched) {
        return { passed: false, reason: `spf_value_mismatch_expected_${req.operator}_${targetSpf}` };
      }
    }
  }

  // 2. Semantic negation roles (Section 3B & Section 13)
  for (const neg of negList) {
    const term = normalizeSearchText(neg.term);
    if (!term) continue;

    if (neg.semanticRole === 'affirmative_absence_claim') {
      // Required absence attribute already checked above; only reject if stripped corpus STILL positively mentions the unwanted component
      if (
        (term === 'fragrance' && containsPhraseWithBoundary(corpusStripped, 'fragrance')) ||
        (term === 'added sugar' && containsPhraseWithBoundary(corpusStripped, 'added sugar'))
      ) {
        return { passed: false, reason: `affirmative_presence_conflicts_with_${neg.attributeKey || term}` };
      }
      continue;
    }

    if (neg.semanticRole === 'ingredient_exclusion') {
      // Reject if ingredient is present OR if affirmative "<ingredient> free / no <ingredient>" claim is missing
      if (containsPhraseWithBoundary(corpusStripped, term)) {
        return { passed: false, reason: `excluded_ingredient_present_${term}` };
      }
      const hasAbsenceProof =
        containsPhraseWithBoundary(corpus, `${term} free`) ||
        containsPhraseWithBoundary(corpus, `no ${term}`) ||
        containsPhraseWithBoundary(corpus, `without ${term}`);
      if (!hasAbsenceProof) {
        return { passed: false, reason: `missing_verified_absence_evidence_for_${term}` };
      }
      continue;
    }

    // negated_product_type or lexical_exclusion
    if (
      containsPhraseWithBoundary(corpusStripped, term) ||
      (meta.productType && containsPhraseWithBoundary(normalizeSearchText(meta.productType), term))
    ) {
      return { passed: false, reason: `excluded_lexical_or_type_${term}` };
    }
  }

  // Fallback compatibility if excludedTerms populated directly without negativeConstraints
  if (negList.length === 0 && Array.isArray(frame?.excludedTerms)) {
    for (const rawEx of frame.excludedTerms) {
      const term = normalizeSearchText(rawEx);
      if (!term) continue;
      if (containsPhraseWithBoundary(corpusStripped, term)) {
        return { passed: false, reason: `excluded_term_${term}` };
      }
    }
  }

  return { passed: true, reason: 'attributes_and_negation_satisfied' };
}

function evaluateCandidateEligibilityAndConstraints(product, meta, frame) {
  if (!product || typeof product !== 'object') {
    return { passed: false, reason: 'invalid_product', variantEval: null };
  }

  if (product.catalogSource === 'shopping_slip_internal') {
    return { passed: false, reason: 'internal_shopping_slip_product_excluded', variantEval: null };
  }

  if (product.isAvailable !== true || !(Number(product.stock) > 0)) {
    return { passed: false, reason: 'unavailable_or_zero_stock', variantEval: null };
  }

  if (!frame || frame.interpretationStatus === 'invalid' || frame.interpretationStatus === 'conflicting_constraints') {
    return { passed: false, reason: 'invalid_or_conflicting_query_frame', variantEval: null };
  }

  const nameNorm = normalizeSearchText(product.name || '');

  // Unknown / out-of-domain / medical abstained queries
  if (frame.intentType === 'unknown_intent') {
    if (frame.diagnostics?.medicalClaimAbstention) {
      return { passed: false, reason: 'medical_abstention_no_results', variantEval: null };
    }
    // Permit ONLY genuine exact/all-token catalog name matches if present in catalog ("Helicopter Spare Parts")
    const queryTokens = (frame.normalizedQuery || '').split(/\s+/).filter((t) => t.length >= 2);
    const hasExactNameMatch = queryTokens.length > 0 && queryTokens.every((t) => containsPhraseWithBoundary(nameNorm, t));
    if (!hasExactNameMatch) {
      return { passed: false, reason: 'unsupported_out_of_domain_or_gibberish', variantEval: null };
    }
  }

  // Explicit brand hard constraint
  if (Array.isArray(frame.brandTargets) && frame.brandTargets.length > 0) {
    const prodBrandNorm = normalizeSearchText(meta.brand || '');
    const descNorm = normalizeSearchText(product.description || '');
    const hasCompositeTaxTarget = (frame.expandedTaxonomyTargets || []).some((tid) =>
      ['prepared_food.fast_food_noodles.burgers_sandwiches', 'prepared_food.fast_food_noodles.pizza', 'prepared_food.rice_meals.thali_meals', 'prepared_food.fast_food_noodles.rolls_wraps_shawarma'].includes(tid)
    );
    const productIsComposite = hasCompositeTaxTarget && (meta.taxonomyIds || []).some((tid) =>
      ['prepared_food.fast_food_noodles.burgers_sandwiches', 'prepared_food.fast_food_noodles.pizza', 'prepared_food.rice_meals.thali_meals', 'prepared_food.fast_food_noodles.rolls_wraps_shawarma'].includes(tid)
    );
    const brandMatched = frame.brandTargets.some((bt) => {
      const btNorm = normalizeSearchText(bt);
      if ((prodBrandNorm && prodBrandNorm === btNorm) || containsPhraseWithBoundary(nameNorm, btNorm)) {
        return true;
      }
      if (productIsComposite && descNorm) {
        if (containsPhraseWithBoundary(descNorm, btNorm)) return true;
        if (btNorm === 'coca cola' && containsPhraseWithBoundary(descNorm, 'coke')) return true;
      }
      return false;
    });
    if (!brandMatched) {
      return { passed: false, reason: 'explicit_brand_mismatch', variantEval: null };
    }
  }

  // Explicit product-line constraint
  if (Array.isArray(frame.productLineTargets) && frame.productLineTargets.length > 0) {
    const lineMatched = frame.productLineTargets.some((lt) => {
      const ltNorm = normalizeSearchText(lt);
      return (meta.productLine && normalizeSearchText(meta.productLine) === ltNorm) ||
        containsPhraseWithBoundary(nameNorm, ltNorm);
    });
    if (!lineMatched) {
      return { passed: false, reason: 'explicit_product_line_mismatch', variantEval: null };
    }
  }

  // Taxonomy & excludedTaxonomy constraint (using ONLY verified/recomputed metadata, NEVER stale!)
  const expTargets = Array.isArray(frame.expandedTaxonomyTargets) ? frame.expandedTaxonomyTargets : [];
  const exclTargets = Array.isArray(frame.excludedTaxonomyTargets) ? frame.excludedTaxonomyTargets : [];

  if (exclTargets.length > 0 && meta.primaryTaxonomyId && exclTargets.includes(meta.primaryTaxonomyId)) {
    return { passed: false, reason: `excluded_taxonomy_${meta.primaryTaxonomyId}`, variantEval: null };
  }

  // Guard skincare need against non-skincare hardware like "Dry Iron"
  if (Array.isArray(frame.needTargets) && frame.needTargets.includes('dry_skin_care')) {
    if (meta.primaryTaxonomyId && !meta.primaryTaxonomyId.startsWith('beauty.skin_care')) {
      return { passed: false, reason: 'dry_skin_requires_skincare_taxonomy', variantEval: null };
    }
  }

  // Guard 'chicken_dishes' occasion strictly to chicken-containing dishes
  if (Array.isArray(frame.occasionTargets) && frame.occasionTargets.includes('chicken_dishes')) {
    const chickenCorpus = normalizeSearchText(`${product.name || ''} ${product.description || ''}`);
    if (!/\b(?:chicken|chiken)\b/i.test(chickenCorpus)) {
      return { passed: false, reason: 'chicken_dishes_requires_chicken_dish', variantEval: null };
    }
  }

  if (expTargets.length > 0 && frame.intentType !== 'ambiguous_search') {
    const targetSet = new Set(expTargets);
    const hasTaxMatch = (meta.taxonomyIds || []).some((id) => targetSet.has(id));
    if (!hasTaxMatch) {
      return { passed: false, reason: 'taxonomy_target_mismatch', variantEval: null };
    }

    // Shared-leaf subtype disambiguation: when query asks for an explicit subtype within a multi-type
    // taxonomy leaf (e.g. 'jam' vs 'ketchup'/'honey', 'atta' vs 'besan'/'sooji', 'mustard oil' vs 'refined oil'),
    // prevent returning sibling subtypes inside the same leaf container.
    const leafNameAndDesc = normalizeSearchText(`${product.name || ''} ${product.description || ''}`);
    const reqTypesNorm = (frame.productTypeTargets || []).map((t) => normalizeSearchText(t));
    const qNormForLeaf = normalizeSearchText(frame.normalizedQuery || '');
    if ((reqTypesNorm.includes('jam') || qNormForLeaf === 'jam' || containsPhraseWithBoundary(qNormForLeaf, 'fruit jam')) && !containsPhraseWithBoundary(leafNameAndDesc, 'jam')) {
      return { passed: false, reason: 'shared_leaf_subtype_mismatch_jam', variantEval: null };
    }
    if ((reqTypesNorm.includes('honey') || qNormForLeaf === 'honey') && !containsPhraseWithBoundary(leafNameAndDesc, 'honey')) {
      return { passed: false, reason: 'shared_leaf_subtype_mismatch_honey', variantEval: null };
    }
    if ((qNormForLeaf === 'peanut butter' || qNormForLeaf === 'ketchup' || qNormForLeaf === 'tomato ketchup') && !containsPhraseWithBoundary(leafNameAndDesc, qNormForLeaf === 'tomato ketchup' ? 'ketchup' : qNormForLeaf)) {
      return { passed: false, reason: 'shared_leaf_subtype_mismatch_spread_or_sauce', variantEval: null };
    }
    if ((reqTypesNorm.includes('mustard oil') || containsPhraseWithBoundary(frame.normalizedQuery || '', 'mithatel')) && !containsPhraseWithBoundary(leafNameAndDesc, 'mustard')) {
      return { passed: false, reason: 'shared_leaf_subtype_mismatch_mustard_oil', variantEval: null };
    }
    if ((qNormForLeaf === 'atta' || qNormForLeaf === 'ata') && !(containsPhraseWithBoundary(leafNameAndDesc, 'atta') || containsPhraseWithBoundary(leafNameAndDesc, 'ata'))) {
      return { passed: false, reason: 'shared_leaf_subtype_mismatch_atta', variantEval: null };
    }

    // Compound multi-item discovery (e.g., "aloo pyaz"): keep only items matching at least
    // one requested sub-item concept, rejecting sibling items in the same shared leaf (e.g. ginger).
    const isCompoundMultiItemQuery =
      reqTypesNorm.length >= 2 &&
      (!frame.brandTargets || frame.brandTargets.length === 0) &&
      (!frame.occasionTargets || frame.occasionTargets.length === 0) &&
      (!frame.needTargets || frame.needTargets.length === 0) &&
      frame.taxonomyMatchMode !== 'descendants' &&
      (!frame.unresolvedTerms || frame.unresolvedTerms.length === 0);

    if (isCompoundMultiItemQuery) {
      const metaTypeNorm = normalizeSearchText(meta.productType || '');
      const acceptableTokens = new Set([
        ...reqTypesNorm,
        ...((frame.recognizedEntities || [])
          .filter((e) => e.type === 'taxonomy' && e.matchedText)
          .map((e) => normalizeSearchText(e.matchedText)))
      ]);
      const matchedAnyItem = Array.from(acceptableTokens).some((tok) =>
        tok && (
          (metaTypeNorm && metaTypeNorm === tok) ||
          containsPhraseWithBoundary(leafNameAndDesc, tok)
        )
      );
      if (!matchedAnyItem) {
        return { passed: false, reason: 'compound_multi_item_subtype_mismatch', variantEval: null };
      }
    }
  }

  // Ambiguous query (e.g. "coconut oil"): keep lexical candidates across valid ambiguous meanings, reject non-matching items
  if (frame.intentType === 'ambiguous_search') {
    const normQ = normalizeSearchText(frame.normalizedQuery || '');
    const ambTerms = normQ ? normQ.split(/\s+/).filter(Boolean) : [];
    const tokensPresent = ambTerms.length > 0 && ambTerms.every((t) =>
      containsPhraseWithBoundary(nameNorm, t) ||
      containsPhraseWithBoundary(normalizeSearchText(product.description || ''), t)
    );
    if (!tokensPresent) {
      return { passed: false, reason: 'ambiguous_lexical_mismatch', variantEval: null };
    }
  }

  // Unresolved multi-token lexical_fallback (unknown SKU / long unmapped phrases): require strong multi-token coverage
  if (frame.intentType === 'lexical_fallback' && (!frame.correctionCandidates || frame.correctionCandidates.length === 0)) {
    const qTokens = (frame.unresolvedTerms || []).filter((t) => t.length >= 2);
    if (qTokens.length >= 2) {
      const fullHay = normalizeSearchText(`${product.name || ''} ${product.description || ''}`);
      const hitCount = qTokens.filter((t) => containsPhraseWithBoundary(fullHay, t)).length;
      const requiredHits = Math.max(2, Math.ceil(qTokens.length * 0.6));
      if (hitCount < requiredHits) {
        return { passed: false, reason: 'insufficient_multi_token_lexical_overlap', variantEval: null };
      }
    }
  }

  // Attribute & negation enforcement
  const attrCheck = evaluateAttributesAndNegation(product, meta, frame);
  if (!attrCheck.passed) {
    return { passed: false, reason: attrCheck.reason, variantEval: null };
  }

  // Hard price / quantity / joint purchasable variant evaluation
  const variantEval = evaluateVariantConstraints(product, frame);
  if (!variantEval.passed) {
    return { passed: false, reason: variantEval.reason, variantEval };
  }

  return {
    passed: true,
    reason: 'eligible',
    variantEval
  };
}

module.exports = {
  evaluateCandidateEligibilityAndConstraints,
  evaluateAttributesAndNegation,
  stripAffirmativeAbsencePhrases
};
