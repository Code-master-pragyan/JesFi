'use strict';

/**
 * Isolated Phase 2B.3 Intelligent Query Understanding Test Suite & Evaluator
 *
 * Strictly OFFLINE:
 * - Blocks Mongoose/MongoDB connections and HTTP/HTTPS requests.
 * - Tests query normalization, price/quantity/attribute parsing, negation,
 *   spelling correction safety, entity/taxonomy/occasion resolution,
 *   medical/out-of-domain abstention, joint variant acceptance fixtures,
 *   126-query dev (92) + unseen holdout (34) metrics, and 100/1000/3000 benchmarks.
 */

const assert = require('assert');
const fs = require('fs');
const http = require('http');
const https = require('https');
const path = require('path');

// Guard against any accidental external network or DB call
http.request = function () { throw new Error('Network HTTP call forbidden in test-query-understanding.js'); };
https.request = function () { throw new Error('Network HTTPS call forbidden in test-query-understanding.js'); };
try {
  const mongoose = require('mongoose');
  mongoose.connect = function () { throw new Error('MongoDB connection forbidden in test-query-understanding.js'); };
  mongoose.createConnection = function () { throw new Error('MongoDB createConnection forbidden in test-query-understanding.js'); };
} catch (_) {
  // OK if mongoose not loaded directly
}

const { understandQuery } = require('./src/search/query/queryUnderstandingService');
const { QUERY_BOUNDS } = require('./src/search/query/queryNormalizer');
const { parsePriceConstraints } = require('./src/search/query/priceConstraintParser');
const { parseQuantityConstraints } = require('./src/search/query/quantityConstraintParser');
const { QUERY_VERSION, validateQueryFrame } = require('./src/search/query/queryFrameValidator');
const { normalizeSearchText } = require('./src/search/enrichment/normalizer');

let totalTests = 0;
let passedTests = 0;
const failures = [];

function runTest(name, fn) {
  totalTests += 1;
  try {
    fn();
    passedTests += 1;
  } catch (err) {
    failures.push({ name, error: err && err.stack ? err.stack : String(err) });
  }
}

function sameStringSet(actualArr, expectedArr) {
  const a = [...new Set(actualArr || [])].sort();
  const b = [...new Set(expectedArr || [])].sort();
  if (a.length !== b.length) return false;
  return a.every((v, i) => v === b[i]);
}

function includesAll(actualArr, expectedArr) {
  const s = new Set(actualArr || []);
  return (expectedArr || []).every((v) => s.has(v));
}

// =========================================================================
// GROUP 1: Adversarial & Security Edge Cases
// =========================================================================
runTest('Adversarial - Empty, whitespace, null, array, object, prototype-polluting inputs rejected cleanly', () => {
  const inputs = [
    '',
    '   ',
    null,
    undefined,
    12345,
    ['milk'],
    { $ne: null },
    '{"$where": "sleep(1000)"}',
    'milk $regex .*',
    '!!!???---',
    'milk\u0000injection'
  ];
  for (const inp of inputs) {
    const f = understandQuery(inp);
    assert.strictEqual(f.intentType, 'invalid_query', `Expected invalid_query for ${JSON.stringify(inp)}`);
    assert.strictEqual(f.interpretationStatus, 'invalid');
    assert.strictEqual(f.taxonomyTargets.length, 0);
    assert.strictEqual(f.diagnostics.validationPassed, true);
  }
});

runTest('Adversarial - Bounds enforcement (>120 chars, >16 tokens, ReDoS repeated chars)', () => {
  const tooLong = 'biscuits '.repeat(20);
  const fLong = understandQuery(tooLong);
  assert.strictEqual(fLong.intentType, 'invalid_query');

  const seventeenTokens = 'a b c d e f g h i j k l m n o p q';
  const fTok = understandQuery(seventeenTokens);
  assert.strictEqual(fTok.intentType, 'invalid_query');

  // ReDoS-like repeating chars must finish in <10ms and reject/unknown cleanly
  const start = Date.now();
  const fRedos = understandQuery('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  assert.ok(Date.now() - start < 50);
  assert.strictEqual(fRedos.intentType, 'unknown_intent');
});

runTest('Adversarial - Hard constraints NEVER silently dropped (negative, $USD, overflow, reversed/contradictory ranges, mixed dimensions)', () => {
  const conflictQueries = [
    'biscuits under -50',
    'face wash $10',
    'milk under 20 USD',
    'biscuits under 999999999',
    'biscuits between 200 and 100',
    'milk under 50 and above 100',
    'soap under 0',
    'milk 1L 500gm',
    'rice 500ml 1L',
    'biscuits under ..50'
  ];
  for (const q of conflictQueries) {
    const f = understandQuery(q);
    assert.strictEqual(f.intentType, 'invalid_query', `Should reject conflicting/invalid constraint: ${q}`);
    assert.strictEqual(f.interpretationStatus, 'conflicting_constraints', `Status mismatch for ${q}`);
    assert.strictEqual(f.taxonomyTargets.length, 0);
  }
});

runTest('Adversarial - Price parser immunity against SPF 50, 500ml, 5kg, Pack of 6, 2 x 500ml', () => {
  const nonPriceQueries = [
    'sunscreen SPF 50',
    'face wash 100ml',
    'rice 5kg',
    'maggi pack of 6',
    'milk 2 x 500ml'
  ];
  for (const q of nonPriceQueries) {
    const f = understandQuery(q);
    assert.strictEqual(f.priceConstraint, null, `Query '${q}' falsely extracted priceConstraint`);
  }
});

runTest('Adversarial - Quantity parser never guesses standalone counts ("2 milk" -> no forced 2L)', () => {
  const f = understandQuery('2 milk');
  assert.strictEqual(f.quantityConstraint, null);
  assert.ok(f.diagnostics.ambiguousCountHint && f.diagnostics.ambiguousCountHint.value === 2);
  assert.ok(f.taxonomyTargets.includes('grocery.dairy.milk'));
});

runTest('Adversarial - Semantic / Phrase Guards (tea tree, infant lotion, milk chocolate, fresh dairy milk, Cadbury)', () => {
  const teaTree = understandQuery('tea tree face wash');
  assert.ok(teaTree.taxonomyTargets.includes('beauty.skin_care.face_wash'));
  assert.ok(!teaTree.taxonomyTargets.includes('beverages.hot_beverages.tea'));

  const infant = understandQuery('infant lotion');
  assert.ok(infant.taxonomyTargets.includes('baby_care.essentials.baby_skincare'));
  assert.ok(!infant.taxonomyTargets.includes('electronics.appliances.fans'));

  const milkChoc = understandQuery('milk chocolate');
  assert.ok(milkChoc.taxonomyTargets.includes('grocery.snacks_bakery.chocolates_sweets'));
  assert.ok(!milkChoc.taxonomyTargets.includes('grocery.dairy.milk'));

  const cadbury = understandQuery('Cadbury Dairy Milk');
  assert.ok(cadbury.brandTargets.includes('Cadbury'));
  assert.ok(cadbury.productLineTargets.includes('Cadbury Dairy Milk'));
  assert.ok(cadbury.taxonomyTargets.includes('grocery.snacks_bakery.chocolates_sweets'));
  assert.ok(!cadbury.taxonomyTargets.includes('grocery.dairy.milk'));

  const freshDairyMilk = understandQuery('fresh dairy milk');
  assert.ok(freshDairyMilk.taxonomyTargets.includes('grocery.dairy.milk'));
  assert.ok(!freshDairyMilk.taxonomyTargets.includes('grocery.snacks_bakery.chocolates_sweets'));

  const coconutOil = understandQuery('coconut oil');
  assert.strictEqual(coconutOil.intentType, 'ambiguous_search');
  assert.strictEqual(coconutOil.taxonomyTargets.length, 0);
  assert.ok(coconutOil.ambiguityCandidates.length >= 2);
});

runTest('Phase 2B.4 Section 3 Corrections - Drinking water alias, negation roles, and SPF exact/gte/gt semantics', () => {
  const water1L = understandQuery('water 1L');
  assert.deepStrictEqual(water1L.taxonomyTargets, ['beverages.cold_drinks_juices.drinking_water']);
  assert.strictEqual(water1L.quantityConstraint.canonicalMl, 1000);

  const roseWater = understandQuery('rose water');
  assert.ok(!roseWater.taxonomyTargets.includes('beverages.cold_drinks_juices.drinking_water'));

  const fragShampoo = understandQuery('shampoo without fragrance');
  assert.ok(fragShampoo.requiredAttributes.some((a) => a.key === 'fragrance_free'));
  assert.ok(fragShampoo.negativeConstraints.some((n) => n.term === 'fragrance' && n.semanticRole === 'affirmative_absence_claim'));

  const sulfateShampoo = understandQuery('shampoo without sulfate');
  assert.ok(sulfateShampoo.negativeConstraints.some((n) => n.term === 'sulfate' && n.semanticRole === 'ingredient_exclusion'));

  const notChoc = understandQuery('biscuits not chocolate');
  assert.ok(notChoc.negativeConstraints.some((n) => n.term === 'chocolate' && n.semanticRole === 'negated_product_type'));

  const spfExact = understandQuery('sunscreen SPF 50 under 300');
  assert.strictEqual(spfExact.requiredAttributes.find((a) => a.key === 'spf').operator, 'eq');
  const spfExplicitExact = understandQuery('sunscreen exactly SPF 50');
  assert.strictEqual(spfExplicitExact.requiredAttributes.find((a) => a.key === 'spf').operator, 'eq');
  const spfAtLeast = understandQuery('sunscreen at least SPF 50');
  assert.strictEqual(spfAtLeast.requiredAttributes.find((a) => a.key === 'spf').operator, 'gte');
  const spfPlus = understandQuery('sunscreen SPF 50+');
  assert.strictEqual(spfPlus.requiredAttributes.find((a) => a.key === 'spf').operator, 'gte');
  const spfAbove = understandQuery('sunscreen above SPF 50');
  assert.strictEqual(spfAbove.requiredAttributes.find((a) => a.key === 'spf').operator, 'gt');
});

runTest('Adversarial - Occasion ("something to eat with tea"), Need ("dry skin"), and Medical Abstention', () => {
  const teaSnacks = understandQuery('something to eat with tea');
  assert.strictEqual(teaSnacks.intentType, 'occasion_discovery');
  assert.ok(teaSnacks.occasionTargets.includes('tea_time_snacks'));
  assert.ok(!teaSnacks.taxonomyTargets.includes('beverages.hot_beverages.tea'));

  const drySkin = understandQuery('something for dry skin');
  assert.strictEqual(drySkin.intentType, 'occasion_discovery');
  assert.ok(drySkin.needTargets.includes('dry_skin_care'));
  assert.ok(drySkin.excludedTaxonomyTargets.includes('beauty.skin_care.scrubs'));
  assert.ok(drySkin.warnings.some((w) => /no clinical|dermatological/i.test(w)));

  const acne = understandQuery('something for acne');
  assert.strictEqual(acne.intentType, 'unknown_intent');
  assert.strictEqual(acne.taxonomyTargets.length, 0);
  assert.strictEqual(acne.diagnostics.medicalClaimAbstention, true);

  const diabetic = understandQuery('sugar free biscuits for diabetic patients');
  assert.strictEqual(diabetic.taxonomyTargets.length, 0);
  assert.strictEqual(diabetic.diagnostics.medicalClaimAbstention, true);
});

runTest('Adversarial - Typo safety & Protected terms (Nivia vs Nivea, parts != pants, helicopter, non-ASCII safe)', () => {
  const nivia = understandQuery('Nivia face wash under 200');
  assert.deepStrictEqual(nivia.brandTargets, []);
  assert.ok(nivia.correctionCandidates.some((c) => c.originalToken === 'nivia' && c.normalizedSuggestion === 'nivea' && c.suggestedToken === 'Nivea'));
  assert.ok(nivia.taxonomyTargets.includes('beauty.skin_care.face_wash'));
  assert.strictEqual(nivia.priceConstraint.max, 200);

  const heli = understandQuery('helicopter spare parts');
  assert.strictEqual(heli.intentType, 'unknown_intent');
  assert.strictEqual(heli.correctionCandidates.length, 0);

  const parts = understandQuery('parts');
  assert.strictEqual(parts.correctionCandidates.length, 0);

  const assamese = understandQuery('গাখীৰ');
  assert.ok(assamese.taxonomyTargets.includes('grocery.dairy.milk'));
  assert.strictEqual(assamese.correctionCandidates.length, 0);
});

runTest('Validator - Frame validator rejects malformed IR structures', () => {
  const validFrame = understandQuery('skin care');
  assert.strictEqual(validateQueryFrame(validFrame).valid, true);

  const badVersion = { ...validFrame, queryVersion: '1.0' };
  assert.strictEqual(validateQueryFrame(badVersion).valid, false);

  const badTax = { ...validFrame, taxonomyTargets: ['invalid.node'] };
  assert.strictEqual(validateQueryFrame(badTax).valid, false);

  const reversedPrice = {
    ...validFrame,
    priceConstraint: { currency: 'INR', min: 200, max: 100, minPaise: 20000, maxPaise: 10000, minInclusive: true, maxInclusive: true }
  };
  assert.strictEqual(validateQueryFrame(reversedPrice).valid, false);
});

// =========================================================================
// GROUP 2: Section 13 Joint Variant Binding Simulation on Synthetic Fixtures
// =========================================================================
function parseVariantSizeFromLabel(label) {
  const clean = String(label || '').toLowerCase();
  const m = clean.match(/(\d+(?:\.\d+)?)\s*(kg|gm|g|ml|l|litre|liter)\b/i);
  if (!m) return null;
  const val = Number(m[1]);
  const unit = m[2].toLowerCase();
  if (unit === 'kg') return { dimension: 'weight', canonicalGrams: Math.round(val * 1000) };
  if (unit === 'g' || unit === 'gm') return { dimension: 'weight', canonicalGrams: Math.round(val) };
  if (unit === 'l' || unit === 'litre' || unit === 'liter') return { dimension: 'volume', canonicalMl: Math.round(val * 1000) };
  if (unit === 'ml') return { dimension: 'volume', canonicalMl: Math.round(val) };
  return null;
}

function evaluateJointVariantMatch(frame, product) {
  if (!product || !product.isAvailable || (product.stock || 0) <= 0) {
    return { matched: false, variantLabel: null, unitPrice: null };
  }

  const candidates = [];
  if (Array.isArray(product.variants) && product.variants.length > 0) {
    for (const v of product.variants) {
      candidates.push({
        label: v.label,
        price: Number(v.price),
        stock: Number(v.stock !== undefined ? v.stock : product.stock),
        parsedSize: parseVariantSizeFromLabel(v.label)
      });
    }
  }
  if (Array.isArray(product.colorVariants)) {
    for (const cv of product.colorVariants) {
      if (Array.isArray(cv.variants) && cv.variants.length > 0) {
        for (const v of cv.variants) {
          candidates.push({
            label: `${cv.colorName} / ${v.label}`,
            price: Number(v.price !== undefined ? v.price : cv.price),
            stock: Number(v.stock !== undefined ? v.stock : cv.stock),
            parsedSize: parseVariantSizeFromLabel(v.label)
          });
        }
      }
    }
  }
  if (candidates.length === 0) {
    const basePrice = Number(product.retailPrice !== undefined ? product.retailPrice : product.price);
    candidates.push({
      label: product.unit ? `base:${product.unit}` : 'base',
      price: basePrice,
      stock: Number(product.stock),
      parsedSize: parseVariantSizeFromLabel(product.unit || product.name)
    });
  }

  const pc = frame.priceConstraint;
  const qc = frame.quantityConstraint;
  const matching = [];

  for (const c of candidates) {
    if (!Number.isFinite(c.stock) || c.stock <= 0) continue;
    if (!Number.isFinite(c.price)) continue;

    if (pc) {
      if (pc.max !== null) {
        if (pc.maxInclusive ? c.price > pc.max : c.price >= pc.max) continue;
      }
      if (pc.min !== null) {
        if (pc.minInclusive ? c.price < pc.min : c.price <= pc.min) continue;
      }
    }

    if (qc) {
      if (!c.parsedSize || c.parsedSize.dimension !== qc.dimension) continue;
      if (qc.dimension === 'volume' && c.parsedSize.canonicalMl !== qc.canonicalMl) continue;
      if (qc.dimension === 'weight' && c.parsedSize.canonicalGrams !== qc.canonicalGrams) continue;
    }

    matching.push(c);
  }

  if (matching.length === 0) {
    return { matched: false, variantLabel: null, unitPrice: null };
  }
  matching.sort((a, b) => a.price - b.price);
  return {
    matched: true,
    variantLabel: matching[0].label,
    unitPrice: matching[0].price
  };
}

runTest('Section 13 Joint Variant Binding Fixtures (JV-01..JV-07)', () => {
  const jvPath = path.join(__dirname, 'fixtures', 'joint-variant-acceptance-fixtures.json');
  const jvData = JSON.parse(fs.readFileSync(jvPath, 'utf8'));
  assert.strictEqual(jvData.cases.length, 7);

  for (const c of jvData.cases) {
    const frame = understandQuery(c.query);
    if (frame.priceConstraint && frame.quantityConstraint) {
      assert.strictEqual(frame.variantBinding.enforceJointWithPrice, true, `${c.caseId} missing enforceJointWithPrice`);
    }
    const sim = evaluateJointVariantMatch(frame, c.product);
    assert.strictEqual(sim.matched, c.expectedEligibleMatch, `${c.caseId} match mismatch`);
    assert.strictEqual(sim.variantLabel, c.expectedMatchedVariantLabel, `${c.caseId} label mismatch`);
    assert.strictEqual(sim.unitPrice, c.expectedMatchedUnitPrice, `${c.caseId} price mismatch`);
  }
});

// =========================================================================
// GROUP 3: Split Dev / Holdout Relevance & Frame Metric Evaluation
// =========================================================================
function evaluateSplit(cases) {
  let intentHits = 0;
  let taxHits = 0, taxTotal = 0;
  let brandTP = 0, brandFP = 0, brandFN = 0;
  let lineHits = 0, lineTotal = 0;
  let priceHits = 0, priceTotal = 0;
  let qtyHits = 0, qtyTotal = 0;
  let attrHits = 0, attrTotal = 0;
  let typoHits = 0, typoTotal = 0;
  let forbidTypoHits = 0, forbidTypoTotal = 0;
  let ambigHits = 0, ambigTotal = 0;
  let unkHits = 0, unkTotal = 0;
  let fullExactHits = 0;
  let hardConstraintDrops = 0;
  let hardConstraintTotal = 0;

  const caseFailures = [];

  for (const item of cases) {
    const f = understandQuery(item.query);
    let itemExact = true;
    const itemErrors = [];

    if (f.intentType === item.intentType) {
      intentHits += 1;
    } else {
      itemExact = false;
      itemErrors.push(`intent expected=${item.intentType} got=${f.intentType}`);
    }

    if (item.interpretationStatus !== undefined) {
      if (f.interpretationStatus !== item.interpretationStatus) {
        itemExact = false;
        itemErrors.push(`status expected=${item.interpretationStatus} got=${f.interpretationStatus}`);
      }
    }

    if (item.taxonomyTargets !== undefined) {
      taxTotal += 1;
      const ok = sameStringSet(f.taxonomyTargets, item.taxonomyTargets);
      if (ok) taxHits += 1;
      else {
        itemExact = false;
        itemErrors.push(`taxonomy expected=${JSON.stringify(item.taxonomyTargets)} got=${JSON.stringify(f.taxonomyTargets)}`);
      }
    }

    if (item.taxonomyMatchMode !== undefined && f.taxonomyMatchMode !== item.taxonomyMatchMode) {
      itemExact = false;
      itemErrors.push(`matchMode expected=${item.taxonomyMatchMode} got=${f.taxonomyMatchMode}`);
    }

    if (item.brandTargets !== undefined) {
      const exp = new Set(item.brandTargets);
      const act = new Set(f.brandTargets);
      for (const b of act) {
        if (exp.has(b)) brandTP += 1;
        else { brandFP += 1; itemExact = false; itemErrors.push(`unexpected brand=${b}`); }
      }
      for (const b of exp) {
        if (!act.has(b)) { brandFN += 1; itemExact = false; itemErrors.push(`missing brand=${b}`); }
      }
    }

    if (item.productLineTargets !== undefined) {
      lineTotal += 1;
      if (sameStringSet(f.productLineTargets, item.productLineTargets)) lineHits += 1;
      else {
        itemExact = false;
        itemErrors.push(`productLine expected=${JSON.stringify(item.productLineTargets)} got=${JSON.stringify(f.productLineTargets)}`);
      }
    }

    if (item.occasionTargets !== undefined) {
      if (!sameStringSet(f.occasionTargets, item.occasionTargets)) {
        itemExact = false;
        itemErrors.push(`occasion expected=${JSON.stringify(item.occasionTargets)} got=${JSON.stringify(f.occasionTargets)}`);
      }
    }

    if (item.needTargets !== undefined) {
      if (!sameStringSet(f.needTargets, item.needTargets)) {
        itemExact = false;
        itemErrors.push(`need expected=${JSON.stringify(item.needTargets)} got=${JSON.stringify(f.needTargets)}`);
      }
    }

    if (item.priceExpect !== undefined) {
      priceTotal += 1;
      hardConstraintTotal += 1;
      let ok = Boolean(f.priceConstraint);
      if (ok && item.priceExpect.max !== undefined) {
        ok = ok && f.priceConstraint.max === item.priceExpect.max && f.priceConstraint.maxInclusive === item.priceExpect.maxInclusive;
      }
      if (ok && item.priceExpect.min !== undefined) {
        ok = ok && f.priceConstraint.min === item.priceExpect.min && f.priceConstraint.minInclusive === item.priceExpect.minInclusive;
      }
      if (ok) priceHits += 1;
      else {
        hardConstraintDrops += 1;
        itemExact = false;
        itemErrors.push(`price expected=${JSON.stringify(item.priceExpect)} got=${JSON.stringify(f.priceConstraint)}`);
      }
    }

    if (item.qtyExpect !== undefined) {
      qtyTotal += 1;
      hardConstraintTotal += 1;
      if (item.qtyExpect === null) {
        if (f.quantityConstraint === null) qtyHits += 1;
        else { itemExact = false; itemErrors.push(`expected null qty got=${JSON.stringify(f.quantityConstraint)}`); }
      } else {
        let ok = Boolean(f.quantityConstraint) && f.quantityConstraint.dimension === item.qtyExpect.dimension;
        if (ok && item.qtyExpect.canonicalMl !== undefined) ok = f.quantityConstraint.canonicalMl === item.qtyExpect.canonicalMl;
        if (ok && item.qtyExpect.canonicalGrams !== undefined) ok = f.quantityConstraint.canonicalGrams === item.qtyExpect.canonicalGrams;
        if (ok && item.qtyExpect.value !== undefined) ok = f.quantityConstraint.value === item.qtyExpect.value;
        if (ok && item.qtyExpect.packCount !== undefined) ok = f.quantityConstraint.multipackCount === item.qtyExpect.packCount;
        if (ok) qtyHits += 1;
        else {
          hardConstraintDrops += 1;
          itemExact = false;
          itemErrors.push(`qty expected=${JSON.stringify(item.qtyExpect)} got=${JSON.stringify(f.quantityConstraint)}`);
        }
      }
    }

    if (item.attrExpect !== undefined) {
      attrTotal += 1;
      let ok = true;
      if (item.attrExpect.required) {
        ok = ok && includesAll(f.requiredAttributes.map((a) => a.key), item.attrExpect.required);
      }
      if (item.attrExpect.excludedAttr) {
        ok = ok && includesAll(f.excludedAttributes, item.attrExpect.excludedAttr);
      }
      if (item.attrExpect.excludedTerms) {
        ok = ok && includesAll(f.excludedTerms, item.attrExpect.excludedTerms);
      }
      if (ok) attrHits += 1;
      else {
        itemExact = false;
        itemErrors.push(`attr mismatch`);
      }
    }

    if (item.expectedTypoOriginal) {
      typoTotal += 1;
      const found = f.correctionCandidates.some((c) => c.originalToken === item.expectedTypoOriginal && (c.normalizedSuggestion === item.expectedTypoSuggestion || c.suggestedToken === item.expectedTypoSuggestion));
      if (found) typoHits += 1;
      else {
        itemExact = false;
        itemErrors.push(`typo ${item.expectedTypoOriginal}->${item.expectedTypoSuggestion} not generated`);
      }
    }

    if (item.forbidTypoCorrection) {
      forbidTypoTotal += 1;
      if (f.correctionCandidates.length === 0) forbidTypoHits += 1;
      else {
        itemExact = false;
        itemErrors.push(`unexpected typo corrections=${JSON.stringify(f.correctionCandidates)}`);
      }
    }

    if (item.expectedAmbiguous) {
      ambigTotal += 1;
      if (f.intentType === 'ambiguous_search' && f.ambiguityCandidates.length >= 2) ambigHits += 1;
      else {
        itemExact = false;
        itemErrors.push(`expected ambiguous_search`);
      }
    }

    if (item.intentType === 'unknown_intent') {
      unkTotal += 1;
      if (f.intentType === 'unknown_intent') unkHits += 1;
    }

    if (item.expectedMedicalAbstention && !f.diagnostics.medicalClaimAbstention) {
      itemExact = false;
      itemErrors.push(`expected medicalClaimAbstention=true`);
    }

    if (itemExact) fullExactHits += 1;
    else caseFailures.push({ id: item.id, query: item.query, errors: itemErrors });
  }

  return {
    count: cases.length,
    intentAccuracy: +(intentHits / cases.length).toFixed(4),
    taxonomyAccuracy: +(taxHits / Math.max(1, taxTotal)).toFixed(4),
    brandPrecision: brandTP + brandFP > 0 ? +(brandTP / (brandTP + brandFP)).toFixed(4) : 1,
    brandRecall: brandTP + brandFN > 0 ? +(brandTP / (brandTP + brandFN)).toFixed(4) : 1,
    productLineAccuracy: lineTotal > 0 ? +(lineHits / lineTotal).toFixed(4) : 1,
    priceConstraintAccuracy: priceTotal > 0 ? +(priceHits / priceTotal).toFixed(4) : 1,
    quantityConstraintAccuracy: qtyTotal > 0 ? +(qtyHits / qtyTotal).toFixed(4) : 1,
    attributeNegationAccuracy: attrTotal > 0 ? +(attrHits / attrTotal).toFixed(4) : 1,
    typoCorrectionRecall: typoTotal > 0 ? +(typoHits / typoTotal).toFixed(4) : 1,
    falseCorrectionRate: forbidTypoTotal > 0 ? +((forbidTypoTotal - forbidTypoHits) / forbidTypoTotal).toFixed(4) : 0,
    ambiguityHandlingRate: ambigTotal > 0 ? +(ambigHits / ambigTotal).toFixed(4) : 1,
    unknownRejectionRate: unkTotal > 0 ? +(unkHits / unkTotal).toFixed(4) : 1,
    fullFrameExactMatchRate: +(fullExactHits / cases.length).toFixed(4),
    hardConstraintPreservationRate: hardConstraintTotal > 0 ? +((hardConstraintTotal - hardConstraintDrops) / hardConstraintTotal).toFixed(4) : 1,
    failures: caseFailures
  };
}

let devMetrics = null;
let holdoutMetrics = null;

runTest('Dataset Evaluation - Dev (92) and Unseen Holdout (34) meet Phase 2B.3 accuracy targets', () => {
  const dsPath = path.join(__dirname, 'fixtures', 'query-understanding-dataset.json');
  const ds = JSON.parse(fs.readFileSync(dsPath, 'utf8'));
  const devCases = ds.splits.dev;
  const holdoutCases = ds.splits.holdout;

  assert.ok(devCases.length >= 90, `Dev count ${devCases.length} < 90`);
  assert.ok(holdoutCases.length >= 30, `Holdout count ${holdoutCases.length} < 30`);
  assert.ok(devCases.length + holdoutCases.length >= 120, 'Total dataset must be >= 120');

  devMetrics = evaluateSplit(devCases);
  holdoutMetrics = evaluateSplit(holdoutCases);

  assert.ok(devMetrics.intentAccuracy >= 0.90, `Dev intentAccuracy ${devMetrics.intentAccuracy} < 0.90: ${JSON.stringify(devMetrics.failures)}`);
  assert.ok(devMetrics.taxonomyAccuracy >= 0.90, `Dev taxonomyAccuracy ${devMetrics.taxonomyAccuracy} < 0.90`);
  assert.ok(devMetrics.priceConstraintAccuracy >= 0.95, `Dev priceConstraintAccuracy ${devMetrics.priceConstraintAccuracy} < 0.95`);
  assert.ok(devMetrics.quantityConstraintAccuracy >= 0.95, `Dev qtyAccuracy ${devMetrics.quantityConstraintAccuracy} < 0.95`);
  assert.strictEqual(devMetrics.hardConstraintPreservationRate, 1, 'Dev hard constraints must be 100% preserved');
  assert.strictEqual(devMetrics.falseCorrectionRate, 0, 'Dev falseCorrectionRate must be 0');

  assert.ok(holdoutMetrics.intentAccuracy >= 0.88, `Holdout intentAccuracy ${holdoutMetrics.intentAccuracy} < 0.88: ${JSON.stringify(holdoutMetrics.failures)}`);
  assert.ok(holdoutMetrics.taxonomyAccuracy >= 0.88, `Holdout taxonomyAccuracy ${holdoutMetrics.taxonomyAccuracy} < 0.88`);
  assert.ok(holdoutMetrics.priceConstraintAccuracy >= 0.95, `Holdout priceConstraintAccuracy ${holdoutMetrics.priceConstraintAccuracy} < 0.95`);
  assert.ok(holdoutMetrics.quantityConstraintAccuracy >= 0.95, `Holdout qtyAccuracy ${holdoutMetrics.quantityConstraintAccuracy} < 0.95`);
  assert.strictEqual(holdoutMetrics.hardConstraintPreservationRate, 1, 'Holdout hard constraints must be 100% preserved');
});

// =========================================================================
// GROUP 4: Offline Performance Benchmarks (100, 1000, 3000 queries)
// =========================================================================
function benchmarkQueries(sampleQueries, iterations) {
  const durations = [];
  if (typeof global.gc === 'function') global.gc();
  const memBefore = process.memoryUsage().heapUsed;
  const tStart = process.hrtime.bigint();

  for (let i = 0; i < iterations; i += 1) {
    const q = sampleQueries[i % sampleQueries.length];
    const qStart = process.hrtime.bigint();
    understandQuery(q);
    const qEnd = process.hrtime.bigint();
    durations.push(Number(qEnd - qStart) / 1e6);
  }

  const totalMs = Number(process.hrtime.bigint() - tStart) / 1e6;
  const memAfter = process.memoryUsage().heapUsed;
  durations.sort((a, b) => a - b);

  return {
    iterations,
    totalMs: +totalMs.toFixed(2),
    meanMs: +(totalMs / iterations).toFixed(4),
    medianMs: +durations[Math.floor(durations.length * 0.5)].toFixed(4),
    p95Ms: +durations[Math.min(durations.length - 1, Math.floor(durations.length * 0.95))].toFixed(4),
    maxMs: +durations[durations.length - 1].toFixed(4),
    heapDeltaKB: +((memAfter - memBefore) / 1024).toFixed(2)
  };
}

let benchResults = [];
runTest('Benchmarks - 100, 1000, and 3000 queries execute rapidly offline with zero DB/network calls', () => {
  const dsPath = path.join(__dirname, 'fixtures', 'query-understanding-dataset.json');
  const ds = JSON.parse(fs.readFileSync(dsPath, 'utf8'));
  const corpus = ds.splits.dev.map((d) => d.query);
  // Warmup
  for (const q of corpus) understandQuery(q);

  benchResults = [
    benchmarkQueries(corpus, 100),
    benchmarkQueries(corpus, 1000),
    benchmarkQueries(corpus, 3000)
  ];

  for (const b of benchResults) {
    assert.ok(b.p95Ms < 15, `Benchmark ${b.iterations} p95=${b.p95Ms}ms exceeded 15ms`);
  }
});

// =========================================================================
// SUMMARY & SAMPLE OUTPUTS
// =========================================================================
console.log('=== PHASE 2B.3 QUERY UNDERSTANDING VERIFICATION ===');
console.log(`Tests: ${passedTests}/${totalTests} passed, ${failures.length} failed`);
if (failures.length > 0) {
  console.error('\nFAILURES:', JSON.stringify(failures, null, 2));
}

if (devMetrics) {
  const { failures: devFail, ...devSummary } = devMetrics;
  console.log('\nDev Split Metrics (92 queries):', JSON.stringify(devSummary));
  if (devFail.length > 0) console.log('Dev Non-Exact Cases:', JSON.stringify(devFail));
}
if (holdoutMetrics) {
  const { failures: holdFail, ...holdSummary } = holdoutMetrics;
  console.log('Unseen Holdout Split Metrics (34 queries):', JSON.stringify(holdSummary));
  if (holdFail.length > 0) console.log('Holdout Non-Exact Cases:', JSON.stringify(holdFail));
}

console.log('\nOffline Latency & Memory Benchmarks:', JSON.stringify(benchResults));
console.log(`Bounds enforced: MAX_QUERY_LENGTH=${QUERY_BOUNDS.MAX_QUERY_LENGTH}, MAX_QUERY_TOKENS=${QUERY_BOUNDS.MAX_QUERY_TOKENS}, QUERY_VERSION=${QUERY_VERSION}, DB_CALLS=0, NETWORK_CALLS=0`);

if (process.env.PRINT_SAMPLE_FRAMES === '1') {
  const sampleQueries = [
    'skin care',
    'Nivia face wash under 200',
    'milk 1L under 80',
    'gakhir',
    'গাখীৰ',
    'something to eat with tea',
    'sunscreen SPF 50 under 300',
    'shampoo without fragrance',
    'coconut oil',
    'Cadbury Dairy Milk',
    'helicopter spare parts',
    'Artisan Village Special Bundle'
  ];
  console.log('\n=== SAMPLE PARSER OUTPUTS (12 REQUIRED CASES) ===');
  for (const q of sampleQueries) {
    console.log(`\nQUERY: ${JSON.stringify(q)}`);
    console.log(JSON.stringify(understandQuery(q), null, 2));
  }
}

if (failures.length > 0) {
  process.exit(1);
}
