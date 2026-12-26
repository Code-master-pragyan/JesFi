'use strict';

/**
 * JesFi Deterministic Product Metadata Enrichment Service (Phase 2B.2)
 *
 * Pure, database-free, network-free, AI-free enrichment engine implementing:
 * - classifyProduct(product)
 * - buildEnrichmentFingerprint(product)
 * - generateSearchMetadata(product, options)
 * - planProductEnrichment(product, options)
 * - Safe compare-and-set conditional write builders & non-destructive rollback journal helpers
 */

const crypto = require('crypto');

const { TAXONOMY_VERSION, getTaxonomyNode, isDescendantOf, validateSearchMetaConsistency } = require('../taxonomy/taxonomyService');
const { normalizeSearchText, containsPhraseWithBoundary, normalizeProductInput } = require('./normalizer');
const { detectBrand } = require('./brandDictionary');
const { detectProductLine } = require('./productLineDictionary');
const { extractProductAttributes } = require('./attributeExtractor');
const { ENRICHMENT_RULE_VERSION, CLASSIFICATION_RULES } = require('./classificationRules');

const ENRICHMENT_VERSION = '2026-12.3';

// Composite dish containment matrix: when a primary meal/combo/wrap appears in the product name,
// descriptions mentioning these included sides, curries, wrappers, or accompanying beverages are
// secondary components rather than conflicting primary identities.
const COMPOSITE_DISH_COMPONENT_RELATIONS = Object.freeze({
  'prepared_food.rice_meals.thali_meals': new Set([
    'prepared_food.curries_breads.curries_gravies',
    'prepared_food.curries_breads.roti_paratha',
    'prepared_food.rice_meals.fried_rice',
    'prepared_food.starters_snacks.fried_snacks',
    'prepared_food.desserts.prepared_desserts',
    'beverages.cold_drinks_juices.dairy_drinks'
  ]),
  'prepared_food.fast_food_noodles.rolls_wraps_shawarma': new Set([
    'prepared_food.curries_breads.roti_paratha',
    'prepared_food.starters_snacks.chicken_starters',
    'prepared_food.starters_snacks.fried_snacks',
    'prepared_food.curries_breads.curries_gravies'
  ]),
  'prepared_food.fast_food_noodles.burgers_sandwiches': new Set([
    'prepared_food.starters_snacks.fried_snacks',
    'beverages.cold_drinks_juices.soft_drinks',
    'beverages.cold_drinks_juices.fruit_juices',
    'beverages.cafe_shakes.shakes_smoothies'
  ]),
  'prepared_food.fast_food_noodles.pizza': new Set([
    'prepared_food.starters_snacks.fried_snacks',
    'beverages.cold_drinks_juices.soft_drinks'
  ]),
  'prepared_food.rice_meals.biryani_pulao': new Set([
    'prepared_food.curries_breads.curries_gravies',
    'beverages.cold_drinks_juices.dairy_drinks'
  ])
});

const CULINARY_USAGE_TAXONOMY_PREFIXES = ['fresh_produce.', 'grocery.'];
const CULINARY_USAGE_CUE_RE = /(?:ideal for|great for|good for|perfect for|best for|suitable for|used in|used for|essential for|for making|for cooking|stir)$/i;
const COMPOSITE_INCLUSION_CUE_RE = /(?:with|served with|comes with|includes|including|wrapped in|rolled in|made with|stuffed with|paired with|along with|side of|combo of|plus|and|layered in|lacha|laccha|paratha|curry)$/i;

function isCulinaryUsageDescriptionMatch(dm, nameMatches, normDescription) {
  if (!dm || !normDescription || nameMatches.length === 0) return false;
  const primaryIsFoodIngredient = nameMatches.some((nm) =>
    CULINARY_USAGE_TAXONOMY_PREFIXES.some((prefix) => nm.rule.targetTaxonomyId.startsWith(prefix))
  );
  if (!primaryIsFoodIngredient) return false;
  // Never suppress if the description phrase is non-food/unrelated like shampoo/soap/charger
  const descTid = dm.rule.targetTaxonomyId;
  if (!descTid.startsWith('prepared_food.') && !descTid.startsWith('grocery.') && !descTid.startsWith('beverages.')) {
    return false;
  }

  const esc = dm.matchedPhrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rx = new RegExp(`(^|\\s)(${esc})(?=\\s|$)`, 'g');
  let matchedCount = 0;
  let allAreCulinaryUses = true;
  let m;
  while ((m = rx.exec(normDescription)) !== null) {
    matchedCount += 1;
    const start = m.index + m[1].length;
    const prefixWindow = normDescription.slice(Math.max(0, start - 45), start).trim();
    const isStirFries = dm.matchedPhrase === 'fries' && /\bstir$/.test(prefixWindow);
    // Walk up to 6 words back in prefixWindow to catch "ideal for curries and fries" or "great for stir fries"
    const hasCue =
      isStirFries ||
      CULINARY_USAGE_CUE_RE.test(prefixWindow) ||
      /(?:ideal for|great for|good for|perfect for|best for|suitable for|used in|used for|for making|for cooking)\b[^.]*$/.test(prefixWindow);
    if (!hasCue) {
      allAreCulinaryUses = false;
      break;
    }
  }
  return matchedCount > 0 && allAreCulinaryUses;
}

function isCompositeComponentDescriptionMatch(dm, nameMatches, normName, normDescription) {
  if (!dm || !normDescription || nameMatches.length === 0) return false;
  const descTid = dm.rule.targetTaxonomyId;
  const hasCompatibleContainer = nameMatches.some((nm) => {
    const allowedSet = COMPOSITE_DISH_COMPONENT_RELATIONS[nm.rule.targetTaxonomyId];
    return Boolean(allowedSet && allowedSet.has(descTid));
  });
  if (!hasCompatibleContainer) return false;

  const hasCompositeNameHint = /\b(?:combo|thali|meal|platter|roll|rolls|wrap|wraps|shawarma|biryani)\b/.test(normName || '');
  const esc = dm.matchedPhrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rx = new RegExp(`(^|\\s)(${esc})(?=\\s|$)`, 'g');
  let m;
  while ((m = rx.exec(normDescription)) !== null) {
    const start = m.index + m[1].length;
    const prefixWindow = normDescription.slice(Math.max(0, start - 45), start).trim();
    const suffixWindow = normDescription.slice(start + dm.matchedPhrase.length, start + dm.matchedPhrase.length + 30).trim();
    if (
      hasCompositeNameHint ||
      COMPOSITE_INCLUSION_CUE_RE.test(prefixWindow) ||
      /\b(?:with|served with|comes with|includes|wrapped in|rolled in|made with|stuffed with|combo|and|plus)\b/.test(prefixWindow) ||
      /^(?:with|and|included|wrap|filling|curry)/.test(suffixWindow)
    ) {
      return true;
    }
  }
  return hasCompositeNameHint;
}

function isPreparedDishTaxonomy(tid) {
  if (!tid || typeof tid !== 'string') return false;
  return (
    tid.startsWith('prepared_food.') ||
    tid.startsWith('beverages.cafe_shakes.') ||
    tid === 'beverages.cold_drinks_juices.dairy_drinks'
  );
}

function isRawIngredientTaxonomy(tid) {
  if (!tid || typeof tid !== 'string') return false;
  return (
    tid.startsWith('grocery.') ||
    tid.startsWith('fresh_produce.') ||
    tid === 'beverages.hot_beverages.tea' ||
    tid === 'beverages.hot_beverages.coffee'
  );
}

const CLASSIFICATION_OUTCOMES = Object.freeze({
  CLASSIFIED: 'CLASSIFIED',
  MULTI_CATEGORY: 'MULTI_CATEGORY',
  AMBIGUOUS: 'AMBIGUOUS',
  UNCLASSIFIED: 'UNCLASSIFIED',
  SKIPPED_INTERNAL: 'SKIPPED_INTERNAL',
  SKIPPED_PROTECTED: 'SKIPPED_PROTECTED',
  UNCHANGED: 'UNCHANGED'
});

const PLAN_ACTIONS = Object.freeze({
  CREATE_METADATA: 'CREATE_METADATA',
  UPDATE_METADATA: 'UPDATE_METADATA',
  NO_CHANGE: 'NO_CHANGE',
  REVIEW_REQUIRED: 'REVIEW_REQUIRED',
  SKIP_INTERNAL: 'SKIP_INTERNAL',
  SKIP_PROTECTED: 'SKIP_PROTECTED',
  SKIP_UNCLASSIFIED: 'SKIP_UNCLASSIFIED'
});

const PROTECTED_PROVENANCE_SOURCES = new Set([
  'manual_review',
  'merchant_provided',
  'ai_assisted'
]);

const KNOWN_AMBIGUOUS_NAME_PROBES = Object.freeze([
  {
    phrases: ['coconut oil', 'pure coconut oil'],
    ambiguityCandidates: ['grocery.staples.cooking_oils', 'beauty.hair_care.hair_oil'],
    reason: '"Coconut Oil" without hair/edible context is ambiguous between cooking_oils and hair_oil'
  },
  {
    phrases: ['oil'],
    ambiguityCandidates: ['grocery.staples.cooking_oils', 'beauty.hair_care.hair_oil', 'baby_care.essentials.baby_skincare'],
    reason: '"Oil" without qualifying type or usage context is ambiguous'
  },
  {
    phrases: ['cream'],
    ambiguityCandidates: ['beauty.skin_care.face_creams', 'beauty.skin_care.moisturizers', 'grocery.dairy'],
    reason: '"Cream" without qualifying context is ambiguous between skincare and dairy'
  },
  {
    phrases: ['powder'],
    ambiguityCandidates: ['household.cleaning.laundry_detergent', 'beauty.personal_care.bath_body'],
    reason: '"Powder" without qualifying context is ambiguous'
  },
  {
    phrases: ['fresh mix', 'mix'],
    ambiguityCandidates: ['grocery.breakfast_packaged.ready_to_cook', 'grocery.snacks_bakery.namkeen'],
    reason: '"Fresh Mix" without product-type context is ambiguous'
  }
]);

// Explicitly permitted multi-category pairings when positive evidence for BOTH exists cleanly
const ALLOWED_MULTI_CATEGORY_PAIRS = new Set([
  'beauty.skin_care.face_creams::beauty.skin_care.moisturizers',
  'beauty.skin_care.moisturizers::beauty.skin_care.face_creams',
  'baby_care.essentials.baby_skincare::beauty.skin_care.body_lotions',
  'beauty.skin_care.body_lotions::baby_care.essentials.baby_skincare'
]);

function isMultiCategoryAllowed(idA, idB) {
  if (idA === idB) return true;
  if (isDescendantOf(idA, idB) || isDescendantOf(idB, idA)) return true;
  return ALLOWED_MULTI_CATEGORY_PAIRS.has(`${idA}::${idB}`);
}

/**
 * Deterministic SHA-256 fingerprint over ONLY classification-affecting fields.
 * Excludes operational fields (stock, price, retailPrice, wholesalePrice, soldCount, rating, images).
 */
function buildEnrichmentFingerprint(product = {}, versions = {}) {
  const norm = normalizeProductInput(product);
  const canonicalPayload = {
    name: norm.normName,
    description: norm.normDescription,
    category: norm.normCategory,
    unit: norm.normUnit,
    brand: norm.normExplicitBrand,
    variantLabels: [...norm.variantLabels].sort(),
    colorNames: [...norm.colorNames].sort(),
    truncatedFields: [...norm.truncatedFields].sort(),
    taxonomyVersion: versions.taxonomyVersion || TAXONOMY_VERSION,
    enrichmentVersion: versions.enrichmentVersion || ENRICHMENT_VERSION
  };
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(canonicalPayload))
    .digest('hex')
    .slice(0, 32);
}

function isProtectedMetadata(existingMeta) {
  if (!existingMeta || typeof existingMeta !== 'object') return false;
  if (existingMeta.isManuallyVerified === true) return true;
  if (PROTECTED_PROVENANCE_SOURCES.has(existingMeta.source)) return true;
  // Unknown future sources are treated conservatively as protected
  if (existingMeta.source && existingMeta.source !== 'deterministic_enrichment') return true;
  return false;
}

function matchRuleAgainstHaystack(rule, haystackNorm, fullContextNorm) {
  if (!haystackNorm) return null;
  for (const ex of rule.excludedContext) {
    const exNorm = normalizeSearchText(ex);
    if (exNorm && containsPhraseWithBoundary(fullContextNorm, exNorm)) {
      return null;
    }
  }
  for (const req of rule.requiredContext) {
    const reqNorm = normalizeSearchText(req);
    if (reqNorm && !containsPhraseWithBoundary(fullContextNorm, reqNorm)) {
      return null;
    }
  }

  let bestPhrase = null;
  for (const rawPhrase of rule.positivePhrases) {
    const pNorm = normalizeSearchText(rawPhrase);
    if (!pNorm) continue;
    if (containsPhraseWithBoundary(haystackNorm, pNorm)) {
      if (!bestPhrase || pNorm.length > bestPhrase.length) {
        bestPhrase = pNorm;
      }
    }
  }
  if (!bestPhrase) return null;
  return bestPhrase;
}

function pickPrimaryTaxonomyId(ids, matchDetailsById) {
  if (!Array.isArray(ids) || ids.length === 0) return null;
  const sorted = [...ids].sort((a, b) => {
    const dA = matchDetailsById.get(a);
    const dB = matchDetailsById.get(b);
    const scoreA = (dA?.strengthScore || 0) + (a.startsWith('baby_care.') ? 2 : 0);
    const scoreB = (dB?.strengthScore || 0) + (b.startsWith('baby_care.') ? 2 : 0);
    if (scoreB !== scoreA) return scoreB - scoreA;
    if (dA && dB && dB.phraseLength !== dA.phraseLength) return dB.phraseLength - dA.phraseLength;
    return a.localeCompare(b);
  });
  return sorted[0];
}

/**
 * Pure deterministic classifier returning outcome, taxonomy IDs, brand,
 * attributes, evidence diagnostics, and heuristic confidence.
 */
function classifyProduct(product = {}) {
  const src = product && typeof product === 'object' ? product : {};

  if (src.catalogSource === 'shopping_slip_internal') {
    return {
      outcome: CLASSIFICATION_OUTCOMES.SKIPPED_INTERNAL,
      taxonomyIds: [],
      primaryTaxonomyId: null,
      brand: null,
      productType: null,
      attributes: [],
      ambiguityCandidates: [],
      confidence: 0,
      evidence: {
        matchedRuleIds: [],
        matchedPhrases: [],
        evidenceSourceFields: ['catalogSource'],
        conflictingEvidence: [],
        variantQuantityConflict: false,
        truncatedFields: []
      },
      reason: 'Product is marked shopping_slip_internal and excluded from catalog enrichment'
    };
  }

  const norm = normalizeProductInput(src);
  const brandResult = detectBrand(norm);
  const lineResult = detectProductLine(norm);
  const attrResult = extractProductAttributes({ ...src, ...norm });
  const resolvedBrand = brandResult.brand || (lineResult.matched && lineResult.line?.brand) || null;

  const nameContextNorm = [norm.normName, norm.normCategory, norm.normUnit].filter(Boolean).join(' ');
  const fullContextNorm = [norm.normName, norm.normDescription, norm.normCategory, norm.normUnit].filter(Boolean).join(' ');
  const nameMatches = [];
  const descMatches = [];

  for (const r of CLASSIFICATION_RULES) {
    const matchedInName = matchRuleAgainstHaystack(r, norm.normName, nameContextNorm);
    if (matchedInName) {
      // Name match confirmed; also ensure fullContext exclusions don't flag unless description-only
      nameMatches.push({
        rule: r,
        matchedPhrase: matchedInName,
        sourceField: 'name',
        phraseLength: matchedInName.length,
        strengthScore: r.priority + Math.min(20, matchedInName.split(' ').length * 6),
        categoryCorroborated: r.categoryHints.some((h) => normalizeSearchText(h) === norm.normCategory)
      });
      continue;
    }

    if (r.allowDescriptionFallback && norm.normDescription) {
      const matchedInDesc = matchRuleAgainstHaystack(r, norm.normDescription, fullContextNorm);
      if (matchedInDesc) {
        descMatches.push({
          rule: r,
          matchedPhrase: matchedInDesc,
          sourceField: 'description',
          phraseLength: matchedInDesc.length,
          strengthScore: r.priority - 30 + Math.min(10, matchedInDesc.split(' ').length * 4),
          categoryCorroborated: r.categoryHints.some((h) => normalizeSearchText(h) === norm.normCategory)
        });
      }
    }
  }

  // Merge candidate taxonomy matches cleanly
  const byTaxId = new Map();
  for (const m of [...nameMatches, ...descMatches]) {
    const tid = m.rule.targetTaxonomyId;
    const prev = byTaxId.get(tid);
    if (!prev || m.strengthScore > prev.strengthScore) {
      byTaxId.set(tid, m);
    }
  }

  // Evaluate curated product-line match
  if (lineResult.matched) {
    // Check if an incompatible Tier 1 explicit name match exists cleanly
    const incompatibleNameMatches = nameMatches.filter(
      (nm) => !isMultiCategoryAllowed(nm.rule.targetTaxonomyId, lineResult.taxonomyId)
    );
    if (incompatibleNameMatches.length === 0) {
      const tid = lineResult.taxonomyId;
      const prev = byTaxId.get(tid);
      if (!prev) {
        byTaxId.set(tid, {
          rule: {
            ruleId: lineResult.line.lineId,
            targetTaxonomyId: tid,
            canonicalProductType: lineResult.canonicalProductType,
            categoryHints: []
          },
          matchedPhrase: lineResult.matchedPhrase,
          sourceField: 'product_line',
          phraseLength: lineResult.matchedPhrase.length,
          strengthScore: 88,
          categoryCorroborated: false,
          lineConfidence: lineResult.confidence
        });
      }
    }
  }

  // Prepared-dish precedence architecture:
  // When a strong name-level prepared dish or cafe beverage rule matches (e.g., Paneer Butter Masala,
  // Chicken Biryani, Egg Fried Rice, Milk Tea), raw ingredient rules (paneer, butter, masala, rice, eggs, milk)
  // are preserved only as secondary ingredient signals so they NEVER cause false ambiguity or overwrite the dish.
  const secondaryIngredientIds = [];
  const hasPreparedDishInName = nameMatches.some((m) => isPreparedDishTaxonomy(m.rule.targetTaxonomyId));
  if (hasPreparedDishInName) {
    const keepName = [];
    for (const nm of nameMatches) {
      if (isRawIngredientTaxonomy(nm.rule.targetTaxonomyId)) {
        secondaryIngredientIds.push(nm.rule.targetTaxonomyId);
      } else {
        keepName.push(nm);
      }
    }
    nameMatches.length = 0;
    nameMatches.push(...keepName);

    const keepDesc = [];
    for (const dm of descMatches) {
      if (isRawIngredientTaxonomy(dm.rule.targetTaxonomyId)) {
        secondaryIngredientIds.push(dm.rule.targetTaxonomyId);
      } else {
        keepDesc.push(dm);
      }
    }
    descMatches.length = 0;
    descMatches.push(...keepDesc);

    for (const tid of Array.from(byTaxId.keys())) {
      if (isRawIngredientTaxonomy(tid)) {
        secondaryIngredientIds.push(tid);
        byTaxId.delete(tid);
      }
    }
  }
  const uniqueSecondaryIngredients = Array.from(new Set(secondaryIngredientIds)).sort();

  // Contextual description identity resolution:
  // Distinguish primary product identity from included components (rolls/thali/combos)
  // and culinary preparation suggestions ("ideal for stir fries") without suppressing genuine contradictions.
  const contextualComponentIds = [];
  const suggestedUseIds = [];
  if (nameMatches.length > 0 && descMatches.length > 0) {
    const keptDescMatches = [];
    for (const dm of descMatches) {
      const dmTid = dm.rule.targetTaxonomyId;
      if (nameMatches.some((nm) => nm.rule.targetTaxonomyId === dmTid)) {
        keptDescMatches.push(dm);
        continue;
      }
      if (isCulinaryUsageDescriptionMatch(dm, nameMatches, norm.normDescription)) {
        suggestedUseIds.push(dmTid);
        const existing = byTaxId.get(dmTid);
        if (existing && existing.sourceField === 'description') {
          byTaxId.delete(dmTid);
        }
        continue;
      }
      if (isCompositeComponentDescriptionMatch(dm, nameMatches, norm.normName, norm.normDescription)) {
        contextualComponentIds.push(dmTid);
        const existing = byTaxId.get(dmTid);
        if (existing && existing.sourceField === 'description') {
          byTaxId.delete(dmTid);
        }
        continue;
      }
      keptDescMatches.push(dm);
    }
    descMatches.length = 0;
    descMatches.push(...keptDescMatches);
  }
  const uniqueContextualComponents = Array.from(new Set(contextualComponentIds)).sort();
  const uniqueSuggestedUses = Array.from(new Set(suggestedUseIds)).sort();

  // Name matches take strict precedence over description matches UNLESS description states a conflicting incompatible leaf type while name has only 1 match!
  let effectiveMatches = [];
  if (nameMatches.length > 0) {
    effectiveMatches = [...nameMatches];
    // Include product-line match if compatible
    for (const [tid, m] of byTaxId.entries()) {
      if (m.sourceField === 'product_line' && !effectiveMatches.some((em) => em.rule.targetTaxonomyId === tid)) {
        effectiveMatches.push(m);
      }
    }
  } else if (byTaxId.size > 0) {
    effectiveMatches = Array.from(byTaxId.values());
  }

  // Conflict Check 1: Incompatible name vs description explicit product types (excluding allowed multi-category pairs & description hints suppressed by name exclusion)
  if (nameMatches.length > 0 && descMatches.length > 0) {
    const conflicts = [];
    for (const nm of nameMatches) {
      for (const dm of descMatches) {
        const idN = nm.rule.targetTaxonomyId;
        const idD = dm.rule.targetTaxonomyId;
        if (!isMultiCategoryAllowed(idN, idD)) {
          // Only treat description as conflicting if name didn't already contain explicit exclusion override
          const nameTokensExcluded = nm.rule.excludedContext.some((e) => normalizeSearchText(e) === dm.matchedPhrase);
          if (!nameTokensExcluded && dm.phraseLength >= 4) {
            conflicts.push({ idN, idD, namePhrase: nm.matchedPhrase, descPhrase: dm.matchedPhrase });
          }
        }
      }
    }
    if (conflicts.length > 0) {
      const candidateIds = Array.from(new Set(conflicts.flatMap((c) => [c.idN, c.idD]))).sort();
      return {
        outcome: CLASSIFICATION_OUTCOMES.AMBIGUOUS,
        taxonomyIds: [],
        primaryTaxonomyId: null,
        brand: resolvedBrand,
        productType: null,
        attributes: attrResult.attributes,
        ambiguityCandidates: candidateIds,
        confidence: 0.35,
        evidence: {
          matchedRuleIds: [...nameMatches, ...descMatches].map((m) => m.rule.ruleId),
          matchedPhrases: [...nameMatches, ...descMatches].map((m) => m.matchedPhrase),
          evidenceSourceFields: ['name', 'description'],
          conflictingEvidence: conflicts.map((c) => `name:'${c.namePhrase}'(${c.idN}) conflicts with description:'${c.descPhrase}'(${c.idD})`),
          variantQuantityConflict: attrResult.variantQuantityConflict,
          truncatedFields: norm.truncatedFields
        },
        reason: 'Contradictory product-type evidence between product name and description; flagged AMBIGUOUS'
      };
    }
  }

  // Conflict Check 2: Multiple mutually incompatible matches within the winning effective set
  if (effectiveMatches.length > 1) {
    const incompatiblePairs = [];
    for (let i = 0; i < effectiveMatches.length; i += 1) {
      for (let j = i + 1; j < effectiveMatches.length; j += 1) {
        const a = effectiveMatches[i];
        const b = effectiveMatches[j];
        if (!isMultiCategoryAllowed(a.rule.targetTaxonomyId, b.rule.targetTaxonomyId)) {
          // If one phrase is strictly longer/more specific sub-phrase containing the other (e.g. "face moisturizer" vs "cream"), prefer higher priority; otherwise if distinct unrelated leaves, flag ambiguous!
          const aMoreSpecific = a.strengthScore - b.strengthScore >= 12 || (a.matchedPhrase.includes(b.matchedPhrase) && a.phraseLength > b.phraseLength);
          const bMoreSpecific = b.strengthScore - a.strengthScore >= 12 || (b.matchedPhrase.includes(a.matchedPhrase) && b.phraseLength > a.phraseLength);
          if (!aMoreSpecific && !bMoreSpecific) {
            incompatiblePairs.push([a, b]);
          }
        }
      }
    }

    if (incompatiblePairs.length > 0) {
      const candidateIds = Array.from(new Set(effectiveMatches.map((m) => m.rule.targetTaxonomyId))).sort();
      return {
        outcome: CLASSIFICATION_OUTCOMES.AMBIGUOUS,
        taxonomyIds: [],
        primaryTaxonomyId: null,
        brand: resolvedBrand,
        productType: null,
        attributes: attrResult.attributes,
        ambiguityCandidates: candidateIds,
        confidence: 0.4,
        evidence: {
          matchedRuleIds: effectiveMatches.map((m) => m.rule.ruleId),
          matchedPhrases: effectiveMatches.map((m) => m.matchedPhrase),
          evidenceSourceFields: Array.from(new Set(effectiveMatches.map((m) => m.sourceField))),
          conflictingEvidence: incompatiblePairs.map(([a, b]) => `'${a.matchedPhrase}'(${a.rule.targetTaxonomyId}) vs '${b.matchedPhrase}'(${b.rule.targetTaxonomyId})`),
          variantQuantityConflict: attrResult.variantQuantityConflict,
          truncatedFields: norm.truncatedFields
        },
        reason: 'Conflicting product-type evidence detected; abstained as AMBIGUOUS'
      };
    }

    // Prune weaker dominated matches when higher specificity dominated
    effectiveMatches = effectiveMatches.filter((m) => {
      return !effectiveMatches.some(
        (other) =>
          other !== m &&
          !isMultiCategoryAllowed(m.rule.targetTaxonomyId, other.rule.targetTaxonomyId) &&
          (other.strengthScore - m.strengthScore >= 12 || (other.matchedPhrase.includes(m.matchedPhrase) && other.phraseLength > m.phraseLength))
      );
    });
  }

  // Known Ambiguous Phrases if zero specific leaf rule matched
  if (effectiveMatches.length === 0) {
    for (const amb of KNOWN_AMBIGUOUS_NAME_PROBES) {
      if (amb.phrases.some((p) => containsPhraseWithBoundary(norm.normName, normalizeSearchText(p)))) {
        return {
          outcome: CLASSIFICATION_OUTCOMES.AMBIGUOUS,
          taxonomyIds: [],
          primaryTaxonomyId: null,
          brand: resolvedBrand,
          productType: null,
          attributes: attrResult.attributes,
          ambiguityCandidates: [...amb.ambiguityCandidates],
          confidence: 0.3,
          evidence: {
            matchedRuleIds: [],
            matchedPhrases: amb.phrases.filter((p) => containsPhraseWithBoundary(norm.normName, normalizeSearchText(p))),
            evidenceSourceFields: ['name'],
            conflictingEvidence: [amb.reason],
            variantQuantityConflict: attrResult.variantQuantityConflict,
            truncatedFields: norm.truncatedFields
          },
          reason: amb.reason
        };
      }
    }

    // Insufficient product-type evidence -> UNCLASSIFIED (brand-only or unknown)
    return {
      outcome: CLASSIFICATION_OUTCOMES.UNCLASSIFIED,
      taxonomyIds: ['unclassified.unknown'],
      primaryTaxonomyId: 'unclassified.unknown',
      brand: resolvedBrand,
      productType: null,
      attributes: attrResult.attributes,
      ambiguityCandidates: [],
      confidence: 0,
      evidence: {
        matchedRuleIds: [],
        matchedPhrases: brandResult.matched ? [brandResult.matchedAlias] : [],
        evidenceSourceFields: brandResult.matched ? [brandResult.sourceField] : [],
        conflictingEvidence: [],
        variantQuantityConflict: attrResult.variantQuantityConflict,
        truncatedFields: norm.truncatedFields
      },
      reason: resolvedBrand
        ? `Detected curated brand '${resolvedBrand}' without product-type evidence; classified as unclassified.unknown`
        : 'No verified product-type or product-line evidence found'
    };
  }

  // Valid classification (single leaf or compatible multi-category leaves)
  const uniqueIds = [];
  const seenIds = new Set();
  const detailMap = new Map();
  for (const m of effectiveMatches) {
    const tid = m.rule.targetTaxonomyId;
    if (!getTaxonomyNode(tid)) continue;
    detailMap.set(tid, m);
    if (!seenIds.has(tid) && uniqueIds.length < 8) {
      seenIds.add(tid);
      uniqueIds.push(tid);
    }
  }
  uniqueIds.sort((a, b) => a.localeCompare(b));

  const primaryTaxonomyId = pickPrimaryTaxonomyId(uniqueIds, detailMap);
  const primaryMatch = detailMap.get(primaryTaxonomyId);
  const isMulti = uniqueIds.length > 1;

  // Deterministic heuristic confidence score (explicitly NOT a calibrated probability)
  let heuristicConfidence = 0.72;
  if (primaryMatch.sourceField === 'name') {
    heuristicConfidence = primaryMatch.categoryCorroborated ? 0.95 : 0.88;
  } else if (primaryMatch.sourceField === 'product_line') {
    heuristicConfidence = primaryMatch.lineConfidence || 0.88;
  } else if (primaryMatch.sourceField === 'description') {
    heuristicConfidence = primaryMatch.categoryCorroborated ? 0.78 : 0.65;
  }

  const evidenceFields = Array.from(
    new Set([
      ...effectiveMatches.map((m) => m.sourceField),
      ...(brandResult.matched ? [brandResult.sourceField] : []),
      ...(primaryMatch.categoryCorroborated ? ['category'] : [])
    ])
  );

  return {
    outcome: isMulti ? CLASSIFICATION_OUTCOMES.MULTI_CATEGORY : CLASSIFICATION_OUTCOMES.CLASSIFIED,
    taxonomyIds: uniqueIds,
    primaryTaxonomyId,
    brand: resolvedBrand,
    productType: primaryMatch.rule.canonicalProductType,
    attributes: attrResult.attributes,
    ambiguityCandidates: [],
    confidence: Math.round(heuristicConfidence * 100) / 100,
    evidence: {
      matchedRuleIds: effectiveMatches.map((m) => m.rule.ruleId),
      matchedPhrases: effectiveMatches.map((m) => m.matchedPhrase),
      evidenceSourceFields: evidenceFields,
      conflictingEvidence: [],
      ...(uniqueSecondaryIngredients.length > 0 ? { secondaryIngredientTaxonomyIds: uniqueSecondaryIngredients } : {}),
      ...(uniqueContextualComponents.length > 0 ? { contextualComponentIds: uniqueContextualComponents } : {}),
      ...(uniqueSuggestedUses.length > 0 ? { suggestedUseIds: uniqueSuggestedUses } : {}),
      variantQuantityConflict: attrResult.variantQuantityConflict,
      truncatedFields: norm.truncatedFields
    },
    reason: isMulti
      ? `Multi-category match (${uniqueIds.join(', ')}) via ${primaryMatch.sourceField} evidence '${primaryMatch.matchedPhrase}'`
      : `Classified as '${primaryTaxonomyId}' (${primaryMatch.rule.canonicalProductType}) via ${primaryMatch.sourceField} evidence '${primaryMatch.matchedPhrase}'`
  };
}

/**
 * Generates bounded persisted `searchMeta` for a Product without timestamps or DB side effects
 * (timestamps injected only by planning/write layer when a change is planned/applied).
 */
function generateSearchMetadata(product = {}, options = {}) {
  const { now = null } = options;
  const classification = classifyProduct(product);
  const fingerprint = buildEnrichmentFingerprint(product);

  if (
    classification.outcome === CLASSIFICATION_OUTCOMES.SKIPPED_INTERNAL ||
    classification.outcome === CLASSIFICATION_OUTCOMES.AMBIGUOUS
  ) {
    return {
      searchMeta: null,
      classification,
      fingerprint
    };
  }

  const searchMeta = {
    taxonomyIds: classification.taxonomyIds,
    primaryTaxonomyId: classification.primaryTaxonomyId,
    ...(classification.brand ? { brand: classification.brand } : {}),
    ...(classification.productType ? { productType: classification.productType } : {}),
    ...(classification.attributes.length > 0 ? { attributes: classification.attributes } : {}),
    taxonomyVersion: TAXONOMY_VERSION,
    enrichmentVersion: ENRICHMENT_VERSION,
    inputFingerprint: fingerprint,
    source: 'deterministic_enrichment',
    confidence: classification.confidence,
    isManuallyVerified: false,
    ...(now ? { updatedAt: now } : {})
  };

  return {
    searchMeta,
    classification,
    fingerprint
  };
}

/**
 * Pure planner comparing existing Product/searchMeta against newly generated metadata.
 * Enforces internal isolation, protected-metadata locking, idempotency via inputFingerprint,
 * and abstention without overwriting valid existing metadata when classification is ambiguous.
 */
function validateExistingSearchMetaForIdempotency(existingMeta) {
  if (!existingMeta || typeof existingMeta !== 'object') {
    return { valid: false, reason: 'Missing searchMeta object' };
  }
  const consistency = validateSearchMetaConsistency(existingMeta);
  if (!consistency.valid) {
    return { valid: false, reason: consistency.errors[0] || 'Invalid taxonomy membership' };
  }
  const allowedSources = new Set([
    'deterministic_enrichment',
    'merchant_provided',
    'manual_review',
    'ai_assisted'
  ]);
  if (!existingMeta.source || !allowedSources.has(existingMeta.source)) {
    return { valid: false, reason: 'Missing or invalid searchMeta provenance source' };
  }
  if (!Array.isArray(existingMeta.taxonomyIds) || existingMeta.taxonomyIds.length === 0) {
    return { valid: false, reason: 'searchMeta.taxonomyIds must be a non-empty array' };
  }
  if (!existingMeta.primaryTaxonomyId) {
    return { valid: false, reason: 'Missing searchMeta.primaryTaxonomyId' };
  }
  if (
    existingMeta.confidence !== undefined &&
    (!Number.isFinite(existingMeta.confidence) || existingMeta.confidence < 0 || existingMeta.confidence > 1)
  ) {
    return { valid: false, reason: 'Malformed searchMeta.confidence out of [0, 1] range' };
  }
  return { valid: true, reason: null };
}

/**
 * Evaluates whether a product's existing searchMeta is stale relative to its live classification inputs
 * or invalidated by an explicit stale marker / corrupt structure. Future Phase 2B.4 retrieval MUST skip
 * matches backed by stale metadata.
 */
function isSearchMetadataStale(product = {}) {
  const meta = product?.searchMeta;
  if (!meta || typeof meta !== 'object') {
    return { isStale: false, reason: 'No searchMeta present' };
  }
  if (meta.isStale === true) {
    return { isStale: true, reason: meta.staleReason || 'Explicitly flagged isStale' };
  }
  const integrity = validateExistingSearchMetaForIdempotency(meta);
  if (!integrity.valid) {
    return { isStale: true, reason: `Malformed existing metadata: ${integrity.reason}` };
  }
  const liveFingerprint = buildEnrichmentFingerprint(product);
  if (!meta.inputFingerprint) {
    return { isStale: true, reason: 'Missing inputFingerprint on existing metadata' };
  }
  if (meta.inputFingerprint !== liveFingerprint) {
    return {
      isStale: true,
      reason: 'Source classification fields changed after enrichment (inputFingerprint mismatch)',
      recordedFingerprint: meta.inputFingerprint,
      expectedFingerprint: liveFingerprint
    };
  }
  if (meta.taxonomyVersion && meta.taxonomyVersion !== TAXONOMY_VERSION) {
    return {
      isStale: true,
      reason: `Outdated taxonomyVersion '${meta.taxonomyVersion}' (current '${TAXONOMY_VERSION}')`
    };
  }
  return { isStale: false, reason: 'Up-to-date verified metadata' };
}

/**
 * Pure planner comparing existing Product/searchMeta against newly generated metadata.
 * Enforces internal isolation, protected-metadata locking, idempotency via valid inputFingerprint,
 * and staleness tracking without automatically overwriting protected or conflicting metadata.
 */
function planProductEnrichment(product = {}, options = {}) {
  const { clock = () => new Date(), forceRecompute = false } = options;
  const productId = product?._id ? String(product._id) : (product?.id ? String(product.id) : null);
  const previousMeta = product?.searchMeta ? JSON.parse(JSON.stringify(product.searchMeta)) : null;

  if (product?.catalogSource === 'shopping_slip_internal') {
    return {
      productId,
      action: PLAN_ACTIONS.SKIP_INTERNAL,
      outcome: CLASSIFICATION_OUTCOMES.SKIPPED_INTERNAL,
      reason: 'Product has authoritative catalogSource=shopping_slip_internal',
      previousMeta,
      proposedMeta: null,
      fingerprint: null,
      staleDetected: false,
      diagnostics: null
    };
  }

  const generated = generateSearchMetadata(product);
  const { classification, fingerprint } = generated;
  const previousValidity = previousMeta ? validateExistingSearchMetaForIdempotency(previousMeta) : null;

  // Protected metadata policy: manual_review, merchant_provided, isManuallyVerified=true, ai_assisted, or unknown sources
  if (isProtectedMetadata(previousMeta)) {
    const fingerprintMismatch = Boolean(previousMeta.inputFingerprint && previousMeta.inputFingerprint !== fingerprint);
    const conflictWithTaxonomy =
      fingerprintMismatch &&
      classification.primaryTaxonomyId &&
      previousMeta.primaryTaxonomyId &&
      classification.primaryTaxonomyId !== previousMeta.primaryTaxonomyId &&
      classification.outcome !== CLASSIFICATION_OUTCOMES.UNCLASSIFIED;
    const becameAmbiguousOrInvalid =
      !previousValidity.valid ||
      (fingerprintMismatch &&
        (classification.outcome === CLASSIFICATION_OUTCOMES.AMBIGUOUS ||
          classification.outcome === CLASSIFICATION_OUTCOMES.UNCLASSIFIED));

    const needsReview = Boolean(conflictWithTaxonomy || becameAmbiguousOrInvalid || !previousValidity.valid);

    return {
      productId,
      action: needsReview ? PLAN_ACTIONS.REVIEW_REQUIRED : PLAN_ACTIONS.SKIP_PROTECTED,
      outcome: CLASSIFICATION_OUTCOMES.SKIPPED_PROTECTED,
      reason: !previousValidity.valid
        ? `Protected metadata (${previousMeta.source || 'verified'}) failed validation (${previousValidity.reason}); review required without overwrite`
        : needsReview
        ? `Protected metadata (${previousMeta.source || 'verified'}) is stale or conflicts with updated inputs ('${previousMeta.primaryTaxonomyId}' vs '${classification.primaryTaxonomyId || classification.outcome}'); preserved for review`
        : `Existing metadata protected by provenance '${previousMeta.source || 'isManuallyVerified'}'`,
      previousMeta,
      proposedMeta: null,
      fingerprint,
      staleDetected: Boolean(fingerprintMismatch || !previousValidity.valid),
      diagnostics: classification
    };
  }

  if (classification.outcome === CLASSIFICATION_OUTCOMES.AMBIGUOUS) {
    return {
      productId,
      action: PLAN_ACTIONS.REVIEW_REQUIRED,
      outcome: CLASSIFICATION_OUTCOMES.AMBIGUOUS,
      reason: previousMeta
        ? `${classification.reason}; existing metadata preserved as stale for review`
        : classification.reason,
      previousMeta,
      proposedMeta: null,
      fingerprint,
      staleDetected: Boolean(previousMeta),
      diagnostics: classification
    };
  }

  if (classification.outcome === CLASSIFICATION_OUTCOMES.UNCLASSIFIED) {
    // Do not wipe existing valid metadata if product was previously classified unless creating baseline unclassified marker
    if (previousMeta && previousMeta.primaryTaxonomyId && previousMeta.primaryTaxonomyId !== 'unclassified.unknown') {
      return {
        productId,
        action: PLAN_ACTIONS.REVIEW_REQUIRED,
        outcome: CLASSIFICATION_OUTCOMES.UNCLASSIFIED,
        reason: 'Insufficient evidence for automated classification; existing metadata flagged stale for review',
        previousMeta,
        proposedMeta: null,
        fingerprint,
        staleDetected: true,
        diagnostics: classification
      };
    }

    // Check idempotency if already marked unclassified.unknown AND valid
    if (
      !forceRecompute &&
      previousMeta &&
      previousValidity.valid &&
      previousMeta.primaryTaxonomyId === 'unclassified.unknown' &&
      previousMeta.taxonomyVersion === TAXONOMY_VERSION &&
      previousMeta.enrichmentVersion === ENRICHMENT_VERSION &&
      previousMeta.inputFingerprint === fingerprint
    ) {
      return {
        productId,
        action: PLAN_ACTIONS.NO_CHANGE,
        outcome: CLASSIFICATION_OUTCOMES.UNCHANGED,
        reason: 'Unchanged unclassified fingerprint & versions',
        previousMeta,
        proposedMeta: null,
        fingerprint,
        staleDetected: false,
        diagnostics: classification
      };
    }

    const proposedUnclassified = { ...generated.searchMeta, updatedAt: clock() };
    return {
      productId,
      action: previousMeta ? PLAN_ACTIONS.UPDATE_METADATA : PLAN_ACTIONS.SKIP_UNCLASSIFIED,
      outcome: CLASSIFICATION_OUTCOMES.UNCLASSIFIED,
      reason: previousMeta && !previousValidity.valid
        ? `Invalid unclassified metadata (${previousValidity.reason}); recomputing`
        : classification.reason,
      previousMeta,
      proposedMeta: proposedUnclassified,
      fingerprint,
      staleDetected: false,
      diagnostics: classification
    };
  }

  // Idempotency check: skip ONLY when metadata is valid AND versions + fingerprint match!
  if (
    !forceRecompute &&
    previousMeta &&
    previousValidity.valid &&
    previousMeta.isStale !== true &&
    previousMeta.taxonomyVersion === TAXONOMY_VERSION &&
    previousMeta.enrichmentVersion === ENRICHMENT_VERSION &&
    previousMeta.inputFingerprint === fingerprint
  ) {
    return {
      productId,
      action: PLAN_ACTIONS.NO_CHANGE,
      outcome: CLASSIFICATION_OUTCOMES.UNCHANGED,
      reason: 'Taxonomy version, enrichment version, valid metadata, and input fingerprint unchanged',
      previousMeta,
      proposedMeta: null,
      fingerprint,
      staleDetected: false,
      diagnostics: classification
    };
  }

  const action = previousMeta ? PLAN_ACTIONS.UPDATE_METADATA : PLAN_ACTIONS.CREATE_METADATA;
  return {
    productId,
    action,
    outcome: classification.outcome,
    reason: previousMeta && !previousValidity.valid
      ? `Recomputing invalid existing metadata (${previousValidity.reason})`
      : classification.reason,
    previousMeta,
    proposedMeta: { ...generated.searchMeta, updatedAt: clock() },
    fingerprint,
    staleDetected: false,
    diagnostics: classification
  };
}

/**
 * Builds a compare-and-set conditional MongoDB update filter & payload covering EVERY
 * classification input field (name, category, description, unit, brand, variants labels, colorVariants names)
 * as well as catalogSource, protected searchMeta locks, and prior metadata revision fields.
 */
function buildConditionalUpdateOperation(product, plan) {
  if (!plan || !plan.proposedMeta || !['CREATE_METADATA', 'UPDATE_METADATA'].includes(plan.action)) {
    return null;
  }

  const filter = {
    _id: product._id,
    catalogSource: { $ne: 'shopping_slip_internal' },
    name: product.name,
    category: product.category,
    'searchMeta.isManuallyVerified': { $ne: true },
    'searchMeta.source': { $nin: Array.from(PROTECTED_PROVENANCE_SOURCES) }
  };

  if (product.description !== undefined) {
    filter.description = product.description;
  } else {
    filter.description = { $in: [undefined, null, ''] };
  }

  if (product.unit !== undefined) {
    filter.unit = product.unit;
  } else {
    filter.unit = { $in: [undefined, null] };
  }

  if (product.brand !== undefined) {
    filter.brand = product.brand;
  } else {
    filter.brand = { $exists: false };
  }

  if (Array.isArray(product.variants)) {
    filter.variants = { $size: product.variants.length };
    product.variants.forEach((v, idx) => {
      if (v && v.label !== undefined) {
        filter[`variants.${idx}.label`] = v.label;
      }
    });
  } else {
    filter.variants = { $exists: false };
  }

  if (Array.isArray(product.colorVariants)) {
    filter.colorVariants = { $size: product.colorVariants.length };
    product.colorVariants.forEach((cv, idx) => {
      if (cv && cv.colorName !== undefined) {
        filter[`colorVariants.${idx}.colorName`] = cv.colorName;
      }
    });
  } else {
    filter.colorVariants = { $exists: false };
  }

  if (plan.previousMeta) {
    if (plan.previousMeta.updatedAt) {
      const prevUpdatedAt = plan.previousMeta.updatedAt instanceof Date
        ? plan.previousMeta.updatedAt
        : new Date(plan.previousMeta.updatedAt);
      if (!Number.isNaN(prevUpdatedAt.getTime())) {
        filter['searchMeta.updatedAt'] = prevUpdatedAt;
      }
    }
    if (plan.previousMeta.inputFingerprint) {
      filter['searchMeta.inputFingerprint'] = plan.previousMeta.inputFingerprint;
    }
    if (plan.previousMeta.source !== undefined) {
      filter['searchMeta.source'] = plan.previousMeta.source;
    } else {
      filter['searchMeta.source'] = { $exists: false };
    }
    if (plan.previousMeta.primaryTaxonomyId !== undefined) {
      filter['searchMeta.primaryTaxonomyId'] = plan.previousMeta.primaryTaxonomyId;
    }
  } else {
    filter.searchMeta = { $exists: false };
  }

  return {
    filter,
    update: { $set: { searchMeta: plan.proposedMeta } }
  };
}

/**
 * Creates a bounded rollback journal entry preserving prior state for non-destructive rollback.
 */
function createRollbackJournalEntry(runId, plan) {
  if (!plan || !plan.proposedMeta || !['CREATE_METADATA', 'UPDATE_METADATA'].includes(plan.action)) {
    return null;
  }
  return {
    runId,
    productId: plan.productId,
    hadPreviousMetadata: Boolean(plan.previousMeta),
    previousSearchMeta: plan.previousMeta || null,
    appliedFingerprint: plan.fingerprint,
    appliedUpdatedAt: plan.proposedMeta.updatedAt,
    taxonomyVersion: plan.proposedMeta.taxonomyVersion,
    enrichmentVersion: plan.proposedMeta.enrichmentVersion
  };
}

/**
 * Builds a conditional non-destructive rollback filter & update from a journal entry:
 * - Restores previousSearchMeta if it existed before the run.
 * - Unsets searchMeta ONLY when it was absent prior to this run.
 * - Refuses rollback if subsequent manual edits or newer enrichment runs updated searchMeta.
 */
function buildConditionalRollbackOperation(journalEntry) {
  if (!journalEntry || !journalEntry.productId) return null;

  const filter = {
    _id: journalEntry.productId,
    'searchMeta.isManuallyVerified': { $ne: true },
    'searchMeta.source': 'deterministic_enrichment',
    'searchMeta.inputFingerprint': journalEntry.appliedFingerprint
  };
  if (journalEntry.appliedUpdatedAt) {
    filter['searchMeta.updatedAt'] = journalEntry.appliedUpdatedAt;
  }

  const update = journalEntry.hadPreviousMetadata
    ? { $set: { searchMeta: journalEntry.previousSearchMeta } }
    : { $unset: { searchMeta: '' } };

  return { filter, update };
}

module.exports = {
  ENRICHMENT_VERSION,
  ENRICHMENT_RULE_VERSION,
  CLASSIFICATION_OUTCOMES,
  PLAN_ACTIONS,
  normalizeProductInput,
  detectBrand,
  detectProductLine,
  extractProductAttributes,
  classifyProduct,
  buildEnrichmentFingerprint,
  generateSearchMetadata,
  validateExistingSearchMetaForIdempotency,
  isSearchMetadataStale,
  planProductEnrichment,
  buildConditionalUpdateOperation,
  createRollbackJournalEntry,
  buildConditionalRollbackOperation
};
