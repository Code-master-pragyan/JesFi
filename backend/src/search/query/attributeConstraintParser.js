'use strict';

/**
 * Attribute & Negation Constraint Parser (Phase 2B.3)
 *
 * Parses strictly explicit required attributes (sugar_free, unsweetened, fragrance_free, SPF)
 * and explicit negation scopes ("without chocolate", "without fragrance", "without added sugar")
 * without inventing unsupported medical suitability or treating low-sugar/mild-fragrance as free.
 */

const { containsPhraseWithBoundary } = require('../enrichment/normalizer');

const INGREDIENT_EXCLUSION_TERMS = new Set([
  'sulfate', 'sulphate', 'sulfates', 'sulphates', 'sls', 'paraben', 'parabens',
  'silicone', 'silicones', 'alcohol', 'preservative', 'preservatives', 'caffeine',
  'onion', 'garlic', 'egg', 'eggs', 'dairy', 'milk', 'nuts', 'peanut', 'peanuts',
  'gluten', 'salt', 'oil', 'soap', 'colour', 'color'
]);

function parseAttributesAndNegation(constraintSafeText, consumedSpans = []) {
  const result = {
    requiredAttributes: [],
    excludedAttributes: [],
    excludedTerms: [],
    negativeConstraints: [],
    medicalClaimAbstention: false,
    consumedSpans: [],
    warnings: []
  };

  if (!constraintSafeText || typeof constraintSafeText !== 'string') return result;

  const isOverlapping = (s, e) =>
    [...consumedSpans, ...result.consumedSpans].some((p) => !(e <= p.start || s >= p.end));

  const seenAttr = new Set();
  const seenExclTerms = new Set();

  const addRequiredAttr = (attr) => {
    if (seenAttr.has(attr.key)) return;
    seenAttr.add(attr.key);
    result.requiredAttributes.push(attr);
  };

  const addNegativeConstraint = (rawTerm, semanticRole, attributeKey = null) => {
    const clean = String(rawTerm || '').trim().toLowerCase();
    if (!clean) return;
    if (!seenExclTerms.has(clean)) {
      seenExclTerms.add(clean);
      result.excludedTerms.push(clean);
    }
    if (!result.negativeConstraints.some((n) => n.term === clean && n.semanticRole === semanticRole)) {
      result.negativeConstraints.push({
        term: clean,
        semanticRole,
        attributeKey
      });
    }
  };

  // 1. Strict Medical Abstention Guard
  if (/\b(?:diabetic|diabetes|sugar\s+patient|hypertension|bp\s+patient)\b/i.test(constraintSafeText)) {
    result.medicalClaimAbstention = true;
    result.warnings.push('medical_suitability_not_inferred');
  }

  // 2. SPF Extraction (Section 3C: unqualified "SPF 50" & "exactly SPF 50" -> 'eq'; "above SPF 50" -> 'gt'; "at least SPF 50" / "SPF 50+" -> 'gte')
  const spfRx = /(?:(above|over|greater\s+than|more\s+than|at\s+least|min|minimum|exactly)\s+)?\bspf[\s-]*(\d{1,3})(\+?)(?=$|\s|[^0-9])/gi;
  for (const m of constraintSafeText.matchAll(spfRx)) {
    const s = m.index;
    const e = s + m[0].length;
    if (isOverlapping(s, e)) continue;
    const qualifier = (m[1] || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const val = Number(m[2]);
    const hasPlus = m[3] === '+';
    if (val >= 5 && val <= 100) {
      let operator = 'eq';
      if (['above', 'over', 'greater than', 'more than'].includes(qualifier)) {
        operator = 'gt';
      } else if (['at least', 'min', 'minimum'].includes(qualifier) || hasPlus) {
        operator = 'gte';
      } else if (qualifier === 'exactly' || !qualifier) {
        operator = 'eq';
      }
      result.consumedSpans.push({ start: s, end: e });
      addRequiredAttr({
        key: 'spf',
        value: String(val),
        operator,
        strictAffirmativeEvidenceRequired: true
      });
    }
  }

  // 3. Explicit Sugar-Free / Unsweetened (strictly reject "low sugar" as proof of sugar_free)
  const sugarFreeRx = /\b(?:sugar[\s-]*free|zero\s+sugar|no\s+added\s+sugar|without\s+(?:added\s+)?sugar)\b/gi;
  for (const m of constraintSafeText.matchAll(sugarFreeRx)) {
    const s = m.index;
    const e = s + m[0].length;
    if (isOverlapping(s, e)) continue;
    result.consumedSpans.push({ start: s, end: e });
    addRequiredAttr({
      key: 'sugar_free',
      value: 'true',
      operator: 'eq',
      strictAffirmativeEvidenceRequired: true
    });
    if (/without/i.test(m[0])) {
      addNegativeConstraint('added sugar', 'affirmative_absence_claim', 'sugar_free');
    }
  }
  if (!seenAttr.has('sugar_free') && /\b(?:low\s+sugar|reduced\s+sugar|less\s+sugar)\b/i.test(constraintSafeText)) {
    result.warnings.push('low_sugar_is_not_sugar_free');
  }

  const unsweetRx = /\bunsweetened\b/gi;
  for (const m of constraintSafeText.matchAll(unsweetRx)) {
    const s = m.index;
    const e = s + m[0].length;
    if (isOverlapping(s, e)) continue;
    result.consumedSpans.push({ start: s, end: e });
    addRequiredAttr({
      key: 'unsweetened',
      value: 'true',
      operator: 'eq',
      strictAffirmativeEvidenceRequired: true
    });
  }

  // 4. Explicit Fragrance-Free (strictly reject "mild fragrance" as proof of fragrance_free)
  const fragFreeRx = /\b(?:fragrance[\s-]*free|unscented|zero\s+fragrance|without\s+fragrance|no\s+fragrance)\b/gi;
  for (const m of constraintSafeText.matchAll(fragFreeRx)) {
    const s = m.index;
    const e = s + m[0].length;
    if (isOverlapping(s, e)) continue;
    result.consumedSpans.push({ start: s, end: e });
    addRequiredAttr({
      key: 'fragrance_free',
      value: 'true',
      operator: 'eq',
      strictAffirmativeEvidenceRequired: true
    });
    if (/without|no/i.test(m[0])) {
      addNegativeConstraint('fragrance', 'affirmative_absence_claim', 'fragrance_free');
    }
  }
  if (!seenAttr.has('fragrance_free') && /\b(?:mild\s+fragrance|light\s+fragrance|floral\s+fragrance)\b/i.test(constraintSafeText)) {
    result.warnings.push('mild_fragrance_is_not_fragrance_free');
  }

  // 5. General Negation Scope ("without <term>", "not <term>") preserving semantic negation role
  const negRx = /\b(without|not)\s+([\p{L}\p{N}]+(?:\s+[\p{L}\p{N}]+)?)(?=\s+(?:under|below|above|over|less|up|at|between|for)\b|$)/giu;
  for (const m of constraintSafeText.matchAll(negRx)) {
    const s = m.index;
    const e = s + m[0].length;
    if (isOverlapping(s, e)) continue;
    const keyword = (m[1] || '').toLowerCase();
    const phrase = (m[2] || '').trim().toLowerCase();
    if (!phrase || phrase === 'added' || phrase === 'sugar' || phrase === 'fragrance') continue;
    result.consumedSpans.push({ start: s, end: e });
    const semanticRole = keyword === 'without'
      ? (INGREDIENT_EXCLUSION_TERMS.has(phrase) ? 'ingredient_exclusion' : 'lexical_exclusion')
      : 'negated_product_type';
    addNegativeConstraint(phrase, semanticRole, null);
    result.warnings.push('strict_negation_requires_non_conflicting_evidence');
  }

  if (result.requiredAttributes.length > 0 && containsPhraseWithBoundary(constraintSafeText.replace(/[^\p{L}\p{N}\s]/gu, ' '), 'without')) {
    result.warnings.push('missing_metadata_does_not_prove_attribute_absence');
  }

  return result;
}

module.exports = {
  parseAttributesAndNegation
};
