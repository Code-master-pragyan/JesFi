'use strict';

/**
 * PHASE 2B.4 ADVANCED MULTI-CHANNEL RETRIEVAL, HARD CONSTRAINTS & RANKING TEST SUITE
 *
 * Strictly OFFLINE:
 * - Blocks Mongoose connections and HTTP/HTTPS requests via isolated searchTestHarness.
 * - Tests:
 *   1. Feature Flag & Safe Fallback Guard (default=false, no query/header bypass, HTTP 503 budget, constrained error safety).
 *   2. Section 11 Joint Variant & Section 13 Attribute/Negation/SPF Adversarial Checks.
 *   3. Section 21 Mandatory Acceptance Criteria (A through R, including 13 required ranked sample dumps).
 *   4. Side-by-Side Legacy vs Advanced Comparison on unmodified 58-query benchmark (`search-eval-dataset.json`).
 *   5. Expanded 106-query Evaluation (`dev`: 74 + unseen `holdout`: 32) with fixed-k & min-k metrics.
 *   6. Multi-Scale Performance & Concurrency Diagnostics (Small 160 / Stress 408 / Large 1,000+ SKUs).
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { performance } = require('perf_hooks');

const mongoose = require('mongoose');
const { createIsolatedSearchContext } = require('./fixtures/searchTestHarness');
const {
  TOWN_IDS,
  SHOP_IDS,
  PRODUCT_IDS,
  buildSyntheticCatalog,
  buildStressCatalog
} = require('./fixtures/syntheticSearchCatalog');

function makeObjectId(prefixHex, num) {
  const suffix = String(num).padStart(24 - prefixHex.length, '0');
  return new mongoose.Types.ObjectId(`${prefixHex}${suffix}`);
}
const ProductModel = require('./src/models/Product');
const {
  FEATURE_FLAG_ENV_NAME,
  SearchBudgetExceededError,
  isAdvancedSearchEnabled
} = require('./src/search/retrieval/searchConfig');
const { evaluateVariantConstraints } = require('./src/search/retrieval/variantConstraintEvaluator');
const { executeAdvancedProductSearch } = require('./src/search/retrieval/advancedSearchService');
const { understandQuery } = require('./src/search/query/queryUnderstandingService');
const { buildEnrichmentFingerprint } = require('./src/search/enrichment/enrichmentService');
const { TAXONOMY_VERSION } = require('./src/search/taxonomy/taxonomyService');
const { ENRICHMENT_VERSION } = require('./src/search/enrichment/enrichmentService');

let passed = 0;
let failed = 0;
const failures = [];

function runSync(name, fn) {
  try {
    fn();
    console.log(`  [PASS] ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`  [FAIL] ${name} -> ${err.stack || err.message}`);
    failures.push({ name, error: err.message });
    failed += 1;
  }
}

async function runAsync(name, fn) {
  try {
    await fn();
    console.log(`  [PASS] ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`  [FAIL] ${name} -> ${err.stack || err.message}`);
    failures.push({ name, error: err.message });
    failed += 1;
  }
}

function buildExtendedV2Catalog() {
  const base = buildSyntheticCatalog({ validateSchemas: true });
  const S_KIRANA = SHOP_IDS.KIRANA_MANGALDAI;
  const S_PHARMA = SHOP_IDS.PHARMACY_MANGALDAI;
  const S_PROD = SHOP_IDS.PRODUCE_MANGALDAI;
  const T_MANG = TOWN_IDS.MANGALDAI;
  const shopMap = new Map(base.shops.map((s) => [s._id.toString(), s]));

  const makeExt = (idx, fields) => {
    const _id = makeObjectId('67540000000000000000', idx);
    const shopObj = shopMap.get(fields.shop.toString());
    const doc = {
      _id,
      shop: fields.shop,
      town: shopObj.town,
      name: fields.name,
      category: fields.category || shopObj.category,
      description: fields.description !== undefined ? fields.description : '',
      unit: fields.unit !== undefined ? fields.unit : '1 unit',
      price: fields.price,
      retailPrice: fields.price,
      wholesalePrice: Math.max(1, Math.round(fields.price * 0.82)),
      costPrice: Math.max(1, Math.round(fields.price * 0.82)),
      stock: fields.stock !== undefined ? fields.stock : 20,
      isAvailable: fields.isAvailable !== undefined ? fields.isAvailable : true,
      variants: fields.variants || [],
      defaultColorName: fields.defaultColorName || '',
      colorVariants: fields.colorVariants || [],
      rating: fields.rating !== undefined ? fields.rating : 4.8,
      soldCount: fields.soldCount !== undefined ? fields.soldCount : 25,
      image: `https://cdn.example.invalid/${_id.toString()}.jpg`,
      images: [`https://cdn.example.invalid/${_id.toString()}.jpg`],
      catalogSource: fields.catalogSource || 'merchant_catalog',
      ...(fields.searchMeta ? { searchMeta: fields.searchMeta } : {})
    };
    const instance = new ProductModel(doc);
    const valErr = instance.validateSync();
    if (valErr) throw new Error(`Extended fixture ${fields.name} failed schema validation: ${valErr.message}`);
    return doc;
  };

  const staleTarget = {
    shop: S_KIRANA,
    name: 'Parachute Advansed Gold Hair Oil 200ml',
    category: 'Grocery',
    description: 'Coconut hair nourishment oil',
    unit: '200 ml',
    price: 120
  };

  const validSerum = {
    shop: S_PHARMA,
    name: 'Mamaearth Ubtan Face Serum 30ml',
    category: 'Beauty & Fashion',
    description: 'Brightening turmeric face serum',
    unit: '30 ml',
    price: 499
  };

  const extras = [
    makeExt(301, { shop: S_KIRANA, name: 'Bisleri Mineral Water 1L', category: 'Grocery', description: 'Packaged pure drinking water bottle', unit: '1 L', price: 20 }),
    makeExt(302, { shop: S_KIRANA, name: 'Aquafina Bottled Drinking Water 500ml', category: 'Grocery', description: 'Packaged drinking water', unit: '500 ml', price: 10 }),
    makeExt(303, { shop: S_PHARMA, name: 'Dabur Gulabari Rose Water 120ml', category: 'Beauty & Fashion', description: 'Natural skin toner rose water 1L mist', unit: '120 ml', price: 45 }),
    makeExt(304, { shop: S_PHARMA, name: 'Minimalist Fragrance Free Gentle Shampoo 200ml', category: 'Beauty & Fashion', description: 'Gentle cleanser formulated without fragrance for sensitive scalp', unit: '200 ml', price: 399 }),
    makeExt(305, { shop: S_KIRANA, name: 'Sunsilk Mild Fragrance Silk Shampoo 180ml', category: 'Grocery', description: 'Floral mild fragrance hair wash shampoo', unit: '180 ml', price: 175 }),
    makeExt(306, { shop: S_PHARMA, name: 'Mamaearth Sulfate Free Onion Shampoo 250ml', category: 'Beauty & Fashion', description: 'Hair fall control sulfate free shampoo', unit: '250 ml', price: 349 }),
    makeExt(307, { shop: S_PHARMA, name: 'Lotus Safe Sun Sunscreen SPF 30', category: 'Pharmacy', description: 'Daily matte sunblock SPF 30', unit: '50 g', price: 245 }),
    makeExt(308, { shop: S_PHARMA, name: 'Minimalist Sunscreen SPF 50', category: 'Beauty & Fashion', description: 'Multi-vitamin sunscreen SPF 50 broad spectrum', unit: '50 ml', price: 280 }),
    makeExt(309, { shop: S_PHARMA, name: 'La Shield Sunscreen Gel SPF 50+', category: 'Pharmacy', description: 'Oil free sunscreen gel SPF 50+ high protection', unit: '60 g', price: 320 }),
    makeExt(310, { shop: S_KIRANA, name: 'Britannia NutriChoice Low Sugar Biscuit', category: 'Grocery', description: 'Digestive low sugar oat cookies', unit: '100 g', price: 35 }),
    makeExt(311, { shop: S_KIRANA, name: 'Sofit Unsweetened Soya Drink 1L', category: 'Grocery', description: 'Unsweetened plant protein drink', unit: '1 L', price: 140 }),
    makeExt(312, { shop: S_KIRANA, name: 'Artisan Village Special Bundle', category: 'Grocery', description: 'Curated heritage pantry hamper', unit: '1 pack', price: 299 }),
    makeExt(313, {
      ...staleTarget,
      searchMeta: {
        taxonomyIds: ['grocery.dairy.milk'],
        primaryTaxonomyId: 'grocery.dairy.milk',
        taxonomyVersion: TAXONOMY_VERSION,
        enrichmentVersion: ENRICHMENT_VERSION,
        inputFingerprint: 'stale_wrong_fingerprint_v0',
        source: 'deterministic_enrichment',
        isStale: true,
        confidence: 0.99
      }
    }),
    makeExt(314, {
      ...validSerum,
      searchMeta: {
        taxonomyIds: ['beauty.skin_care.face_serums'],
        primaryTaxonomyId: 'beauty.skin_care.face_serums',
        brand: 'Mamaearth',
        productType: 'face serum',
        taxonomyVersion: TAXONOMY_VERSION,
        enrichmentVersion: ENRICHMENT_VERSION,
        inputFingerprint: buildEnrichmentFingerprint(validSerum),
        source: 'manual_review',
        isManuallyVerified: true,
        confidence: 1.0
      }
    }),
    makeExt(315, { shop: S_KIRANA, name: 'Coca Cola 2 x 500ml Multipack', category: 'Grocery', description: 'Twin pack cold drink cola 1L total', unit: '2 x 500ml', price: 75 }),
    makeExt(316, {
      shop: S_PHARMA,
      name: 'Lakme Sun Expert SPF 50 Tinted Gel',
      category: 'Beauty & Fashion',
      description: 'Daily sunscreen SPF 50 tinted gel',
      unit: '50 ml',
      price: 295,
      defaultColorName: 'Natural Sheen',
      variants: [{ label: '50ml', price: 295, stock: 5 }],
      colorVariants: [
        { colorName: 'Natural Sheen', price: 230, stock: 4, variants: [{ label: '50ml', price: 230, stock: 4 }] },
        { colorName: 'Deep Bronze', price: 199, stock: 0, variants: [{ label: '50ml', price: 199, stock: 0 }] }
      ]
    }),
    makeExt(317, {
      shop: S_KIRANA,
      name: 'Village Farm Milk Jumbo Pack',
      category: 'Dairy',
      description: 'Fresh milk pack',
      unit: '',
      price: 65,
      variants: [{ label: 'Jumbo Pack', price: 65, stock: 10 }]
    })
  ];

  // Put S_PROD unused warning away cleanly
  void S_PROD;
  void T_MANG;

  return {
    ...base,
    products: [...base.products, ...extras]
  };
}

async function withAdvancedFlag(value, fn) {
  const prev = process.env[FEATURE_FLAG_ENV_NAME];
  if (value === undefined) delete process.env[FEATURE_FLAG_ENV_NAME];
  else process.env[FEATURE_FLAG_ENV_NAME] = value;
  try {
    return await fn();
  } finally {
    if (prev === undefined) delete process.env[FEATURE_FLAG_ENV_NAME];
    else process.env[FEATURE_FLAG_ENV_NAME] = prev;
  }
}

const SENSITIVE_KEYS = new Set([
  'costPrice', 'wholesalePrice', 'productMargin', 'commissionRate',
  'manager', 'shopkeeperName', 'shopkeeperEmail', 'shopkeeperPhone',
  'catalogSource', 'searchMeta'
]);
function hasSensitiveRecursive(v) {
  if (!v || typeof v !== 'object') return false;
  if (Array.isArray(v)) return v.some(hasSensitiveRecursive);
  return Object.entries(v).some(([k, val]) => SENSITIVE_KEYS.has(k) || hasSensitiveRecursive(val));
}

function precisionAtK(returnedIds, relevantSet, k, expectEmpty) {
  if (expectEmpty) return returnedIds.length === 0 ? 1 : 0;
  if (returnedIds.length === 0) return 0;
  const topK = returnedIds.slice(0, k);
  return topK.filter((id) => relevantSet.has(id)).length / topK.length;
}
function fixedKPrecision(returnedIds, relevantSet, k, expectEmpty) {
  if (expectEmpty) return returnedIds.length === 0 ? 1 : 0;
  const topK = returnedIds.slice(0, k);
  return topK.filter((id) => relevantSet.has(id)).length / k;
}
function recallAtK(returnedIds, relevantSet, k) {
  if (relevantSet.size === 0) return null;
  const topK = returnedIds.slice(0, k);
  return topK.filter((id) => relevantSet.has(id)).length / relevantSet.size;
}
function mrrAtK(returnedIds, relevantSet, k) {
  if (relevantSet.size === 0) return null;
  const topK = returnedIds.slice(0, k);
  for (let i = 0; i < topK.length; i++) if (relevantSet.has(topK[i])) return 1 / (i + 1);
  return 0;
}
function ndcgAtK(returnedIds, gradedRelevance, k) {
  const ideal = Object.values(gradedRelevance || {}).filter((g) => g > 0).sort((a, b) => b - a).slice(0, k);
  if (ideal.length === 0) return null;
  const dcg = (gs) => gs.reduce((s, g, i) => s + ((Math.pow(2, g) - 1) / Math.log2(i + 2)), 0);
  const idcg = dcg(ideal);
  if (idcg === 0) return null;
  return dcg(returnedIds.slice(0, k).map((id) => Number(gradedRelevance[id] || 0))) / idcg;
}
function mean(arr) {
  const valid = arr.filter((x) => x !== null && Number.isFinite(x));
  return valid.length ? valid.reduce((a, b) => a + b, 0) / valid.length : null;
}

async function runEvalSuite({ ctx, rawCatalog, cases }) {
  const { dispatch, telemetry } = ctx;
  const townIds = {
    MANGALDAI: TOWN_IDS.MANGALDAI.toString(),
    KHARUPETIA: TOWN_IDS.KHARUPETIA.toString()
  };
  const shopIds = Object.fromEntries(
    Object.entries(SHOP_IDS).map(([k, v]) => [k, v.toString()])
  );
  const activeTownIds = new Set(rawCatalog.towns.filter((t) => t.isActive).map((t) => t._id.toString()));
  const activeShopIds = new Set(rawCatalog.shops.filter((s) => s.isActive).map((s) => s._id.toString()));
  const rawById = new Map(rawCatalog.products.map((p) => [p._id.toString(), p]));
  const shopTownById = new Map(rawCatalog.shops.map((s) => [s._id.toString(), s.town.toString()]));

  const rows = [];
  let brandViolations = 0;
  let priceViolations = 0;
  let qtyViolations = 0;
  let jointVariantViolations = 0;
  let attrViolations = 0;
  let eligViolations = 0;
  let internalLeaks = 0;

  for (const c of cases) {
    const q = new URLSearchParams();
    q.set('search', c.query);
    if (c.requestParams?.townKey) q.set('townId', townIds[c.requestParams.townKey]);
    if (c.requestParams?.shopKey) q.set('shopId', shopIds[c.requestParams.shopKey]);
    if (c.requestParams?.lat !== undefined) q.set('lat', String(c.requestParams.lat));
    if (c.requestParams?.lng !== undefined) q.set('lng', String(c.requestParams.lng));
    if (c.requestParams?.sort) q.set('sort', c.requestParams.sort);
    if (c.requestParams?.limit) q.set('limit', String(c.requestParams.limit));

    const v2Headers = process.env.ADVANCED_SEARCH_V2_ENABLED === 'true'
      ? { 'x-jesfi-search-contract': '2c3' }
      : undefined;
    telemetry.reset();
    const t0 = performance.now();
    const res = await dispatch('GET', `/api/products?${q.toString()}`, v2Headers);
    const ms = performance.now() - t0;

    assert.strictEqual(res.status, 200, `Case ${c.caseId || c.query} status ${res.status}`);
    if (hasSensitiveRecursive(res.body)) eligViolations += 1;

    const items = Array.isArray(res.body?.data) ? res.body.data : [];
    const returnedIds = items.map((x) => String(x.id));
    const relSet = new Set(c.expectedRelevantIds || []);
    const expectEmpty = Boolean(c.constraints?.expectEmpty);

    for (const item of items) {
      const raw = rawById.get(String(item.id));
      const sId = String(item.shop?.id || '');
      const tId = String(item.town?.id || shopTownById.get(sId) || '');
      if (!raw || !raw.isAvailable || !(raw.stock > 0) || !activeShopIds.has(sId) || !activeTownIds.has(tId)) {
        eligViolations += 1;
      }
      if (raw?.catalogSource === 'shopping_slip_internal') internalLeaks += 1;
      if (c.forbiddenIds && c.forbiddenIds.includes(String(item.id))) {
        if (c.categoryClass === 'joint_variant') jointVariantViolations += 1;
        else if (c.categoryClass === 'attribute' || c.categoryClass === 'attribute_negation' || c.categoryClass === 'attribute_price') attrViolations += 1;
      }
      if (c.constraints?.maxPrice !== undefined) {
        const checkEval = evaluateVariantConstraints(raw, understandQuery(c.query));
        if (!checkEval.passed) {
          if (c.categoryClass === 'joint_variant') jointVariantViolations += 1;
          else priceViolations += 1;
        }
      }
      if (c.constraints?.brand && raw?.brand && raw.brand.toLowerCase() !== c.constraints.brand.toLowerCase() && !raw.name.toLowerCase().includes(c.constraints.brand.toLowerCase())) {
        brandViolations += 1;
      }
      if (c.constraints?.canonicalGrams || c.constraints?.canonicalMl) {
        const qCheck = evaluateVariantConstraints(raw, understandQuery(c.query));
        if (!qCheck.passed) qtyViolations += 1;
      }
    }

    rows.push({
      caseId: c.caseId,
      query: c.query,
      categoryClass: c.categoryClass,
      expectEmpty,
      returnedCount: items.length,
      topItems: items.slice(0, 5).map((x) => `${x.id.slice(-4)}:${x.name}`),
      p5: precisionAtK(returnedIds, relSet, 5, expectEmpty),
      p5Fixed: fixedKPrecision(returnedIds, relSet, 5, expectEmpty),
      p10: precisionAtK(returnedIds, relSet, 10, expectEmpty),
      r5: recallAtK(returnedIds, relSet, 5),
      r10: recallAtK(returnedIds, relSet, 10),
      r20: recallAtK(returnedIds, relSet, 20),
      r50: recallAtK(returnedIds, relSet, 50),
      mrr10: mrrAtK(returnedIds, relSet, 10),
      ndcg10: ndcgAtK(returnedIds, c.gradedRelevance, 10),
      ms
    });
  }

  const nonEmpty = rows.filter((r) => !r.expectEmpty);
  const emptyExp = rows.filter((r) => r.expectEmpty);
  return {
    count: rows.length,
    nonEmptyCount: nonEmpty.length,
    emptyCount: emptyExp.length,
    p5: mean(rows.map((r) => r.p5)),
    p5NonEmpty: mean(nonEmpty.map((r) => r.p5)),
    p5Fixed: mean(rows.map((r) => r.p5Fixed)),
    p5FixedNonEmpty: mean(nonEmpty.map((r) => r.p5Fixed)),
    p10: mean(rows.map((r) => r.p10)),
    r5: mean(rows.map((r) => r.r5)),
    r10: mean(rows.map((r) => r.r10)),
    r20: mean(rows.map((r) => r.r20)),
    r50: mean(rows.map((r) => r.r50)),
    mrr10: mean(rows.map((r) => r.mrr10)),
    ndcg10: mean(rows.map((r) => r.ndcg10)),
    zeroResultRate: nonEmpty.length ? nonEmpty.filter((r) => r.returnedCount === 0).length / nonEmpty.length : 0,
    meaninglessRejection: emptyExp.length ? emptyExp.filter((r) => r.returnedCount === 0).length / emptyExp.length : 1,
    brandViolations,
    priceViolations,
    qtyViolations,
    jointVariantViolations,
    attrViolations,
    eligViolations,
    internalLeaks,
    rows
  };
}

(async () => {
  console.log('========================================================================');
  console.log(' JESFI SEARCH PHASE 2B.4 — RETRIEVAL, CONSTRAINTS & RANKING VERIFICATION');
  console.log('========================================================================\n');

  const extCatalog = buildExtendedV2Catalog();
  const extCtx = createIsolatedSearchContext(extCatalog);
  const baseCatalog = buildSyntheticCatalog({ validateSchemas: true });
  const baseCtx = createIsolatedSearchContext(baseCatalog);

  // ------------------------------------------------------------------
  // 1. FEATURE FLAG & FALLBACK SAFETY TESTS
  // ------------------------------------------------------------------
  console.log('--- 1. Feature Flag, Bypass Prevention & Safe Failure Fallback ---');

  await runAsync('Flag defaults false, rejects missing/invalid/header/query bypass attempts', async () => {
    await withAdvancedFlag(undefined, async () => {
      assert.strictEqual(isAdvancedSearchEnabled(), false);
      // With flag off, "biscuits under 50" retains legacy behavior (includes items >50)
      const legRes = await baseCtx.dispatch('GET', `/api/products?townId=${TOWN_IDS.MANGALDAI}&search=biscuits%20under%2050&v2=true&advanced=1`, {
        headers: { 'x-advanced-search': 'true', 'x-search-v2': 'true' }
      });
      assert.strictEqual(legRes.status, 200);
      assert.ok(legRes.body.data.some((p) => Number(p.price) >= 50), 'Client params/headers must NEVER enable Advanced V2');
    });
    for (const badVal of ['', 'false', '1', 'yes', 'TRUE', 'invalid']) {
      await withAdvancedFlag(badVal, async () => {
        assert.strictEqual(isAdvancedSearchEnabled(), false, `Env value '${badVal}' must resolve false`);
      });
    }
    await withAdvancedFlag('true', async () => {
      assert.strictEqual(isAdvancedSearchEnabled(), true);
    });
  });

  await runAsync('Budget exhaustion throws SearchBudgetExceededError -> HTTP 503 with zero misleading totals', async () => {
    await withAdvancedFlag('true', async () => {
      const tinyBudgetProductModel = {
        find() {
          const chain = {
            sort() { return chain; },
            select() { return chain; },
            batchSize() { return chain; },
            maxTimeMS() { return chain; },
            lean() { return chain; },
            cursor() {
              let i = 0;
              return {
                async next() {
                  i += 1;
                  if (i <= 5) return extCatalog.products[i];
                  return null;
                },
                async close() {}
              };
            }
          };
          return chain;
        }
      };
      await assert.rejects(
        () => executeAdvancedProductSearch({
          ProductModel: tinyBudgetProductModel,
          applyPublicCatalogFilter: (f) => f,
          attachShopAndTownRefs: (d) => d,
          sanitizeProduct: (d) => d,
          hydrationSelect: 'name',
          activeShopIds: [SHOP_IDS.KIRANA_MANGALDAI],
          activeTownIds: [TOWN_IDS.MANGALDAI],
          shopMap: {},
          townMap: {},
          shopDistanceMap: {},
          productFilter: {},
          rawSearch: 'milk',
          cleanSort: 'distance_asc',
          parsedPage: 1,
          parsedLimit: 10,
          budgets: {
            CANDIDATE_BATCH_SIZE: 2,
            PRIMARY_MAX_SCAN_DOCS: 3,
            FUZZY_MAX_SCAN_DOCS: 3,
            MAX_MERGED_CANDIDATES: 3,
            QUERY_MAX_TIME_MS: 2000,
            CPU_BUDGET_MS: 2000,
            MAX_PAGE_LIMIT: 100
          }
        }),
        (err) => err instanceof SearchBudgetExceededError && err.status === 503 && err.code === 'SEARCH_RESOURCE_BUDGET_EXCEEDED'
      );
    });
  });

  await runAsync('Runtime error falls back ONLY for unconstrained queries, NEVER silently relaxes hard-constrained queries', async () => {
    await withAdvancedFlag('true', async () => {
      const errCtx = createIsolatedSearchContext(buildSyntheticCatalog({ validateSchemas: true }));
      let stepCount = 0;
      errCtx.setSearchCursorHook({
        onCursorStep() {
          stepCount += 1;
          if (stepCount === 1) {
            throw new Error('Simulated transient V2 cursor crash');
          }
        }
      });

      // Hard-constrained crash MUST return 500 rather than falling back to unconstrained legacy search
      stepCount = 0;
      const constrainedRes = await errCtx.dispatch('GET', `/api/products?townId=${TOWN_IDS.MANGALDAI}&search=biscuits%20under%2050`, {
        'x-jesfi-search-contract': '2c3'
      });
      assert.strictEqual(constrainedRes.status, 500);

      // Unconstrained crash safely falls back to legacy v1 (stepCount >= 2 succeeds) and returns 200
      stepCount = 0;
      const unconstrainedRes = await errCtx.dispatch('GET', `/api/products?townId=${TOWN_IDS.MANGALDAI}&search=fan`, {
        'x-jesfi-search-contract': '2c3'
      });
      assert.strictEqual(unconstrainedRes.status, 200);
      assert.ok(unconstrainedRes.body.data.length > 0);
      errCtx.setSearchCursorHook(null);
    });
  });

  await runAsync('Suggestions V2 improves category/multilingual/typo suggestions while keeping DTO contract & shop dedup', async () => {
    await withAdvancedFlag('true', async () => {
      const suggTypo = await extCtx.dispatch('GET', `/api/products/suggestions?townId=${TOWN_IDS.MANGALDAI}&q=Nivia`, {
        'x-jesfi-search-contract': '2c3'
      });
      assert.strictEqual(suggTypo.status, 200);
      assert.ok(suggTypo.body.data.some((s) => s.name.includes('Nivea')));
      assert.strictEqual(hasSensitiveRecursive(suggTypo.body), false);

      const suggAssam = await extCtx.dispatch('GET', `/api/products/suggestions?townId=${TOWN_IDS.MANGALDAI}&q=${encodeURIComponent('গাখীৰ')}`, {
        'x-jesfi-search-contract': '2c3'
      });
      assert.strictEqual(suggAssam.status, 200);
      assert.ok(suggAssam.body.data.some((s) => /milk/i.test(s.name)));

      // Abstract categories are NOT fabricated; all returned items have valid product IDs and prices
      for (const s of suggTypo.body.data) {
        assert.ok(s.id && typeof s.price === 'number' && s.shopName !== undefined);
      }
    });
  });

  // ------------------------------------------------------------------
  // 2. SECTION 21 MANDATORY ACCEPTANCE CASES (A - R) & 13 VERBATIM DUMPS
  // ------------------------------------------------------------------
  console.log('\n--- 2. Section 21 Mandatory Acceptance Criteria (A - R) ---');

  const recordedSamples = [];
  async function queryV2(label, rawQ, extra = '') {
    const res = await extCtx.dispatch('GET', `/api/products?townId=${TOWN_IDS.MANGALDAI}&search=${encodeURIComponent(rawQ)}&lat=26.44&lng=92.03&sort=distance_asc&limit=20${extra}`, {
      'x-jesfi-search-contract': '2c3'
    });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(hasSensitiveRecursive(res.body), false, `Sensitive field leaked on '${rawQ}'`);
    if (label) {
      recordedSamples.push({
        query: rawQ,
        total: res.body.pagination.total,
        results: res.body.data.slice(0, 5).map((p) => ({
          id: p.id,
          name: p.name,
          price: p.price,
          unit: p.unit,
          shopName: p.shop?.name
        }))
      });
    }
    return res.body;
  }

  await withAdvancedFlag('true', async () => {
    await runAsync('21.A skin care retrieves skincare items without phrase "skin care" in title', async () => {
      const b = await queryV2('skin care', 'skin care');
      assert.ok(b.data.length >= 6);
      assert.ok(b.data.some((p) => /Nivea|Mamaearth|Himalaya|Vaseline|Neutrogena|Garnier/i.test(p.name)));
      assert.ok(!b.data.some((p) => /\b(Fan|Iron|Taaza Milk|Dairy Milk|Full Cream Milk)\b/i.test(p.name)));
    });

    await runAsync('21.B Nivia face wash ranks Nivea face wash above unrelated brands & detergents', async () => {
      const b = await queryV2('Nivia face wash', 'Nivia face wash');
      assert.ok(b.data.length >= 3);
      assert.ok(b.data[0].name.includes('Nivea'), `Expected Nivea #1, got ${b.data[0].name}`);
      assert.ok(!b.data.some((p) => /Surf Excel|Vim/i.test(p.name)));
    });

    await runAsync('21.C milk excludes chocolate bars and stale hair oil', async () => {
      const b = await queryV2('milk', 'milk');
      assert.ok(b.data.some((p) => /Amul Taaza Milk|Mother Dairy/i.test(p.name)));
      assert.ok(!b.data.some((p) => /Cadbury|KitKat|Parachute/i.test(p.name)));
    });

    await runAsync('21.D Cadbury Dairy Milk returns chocolate product-line without plain milk', async () => {
      const b = await queryV2('Cadbury Dairy Milk', 'Cadbury Dairy Milk');
      assert.ok(b.data.some((p) => p.name.includes('Cadbury Dairy Milk')));
      assert.ok(!b.data.some((p) => p.name === 'Amul Taaza Milk' || p.name === 'Mother Dairy Full Cream Milk 1L'));
    });

    await runAsync('21.E tea tree face wash excludes drinking tea', async () => {
      const b = await queryV2(null, 'tea tree face wash');
      assert.ok(b.data.some((p) => p.name.includes('Mamaearth Tea Tree Face Wash')));
      assert.ok(!b.data.some((p) => /Taj Mahal|Tata Tea/i.test(p.name)));
    });

    await runAsync('21.F infant lotion excludes electric fans', async () => {
      const b = await queryV2(null, 'infant lotion');
      assert.ok(b.data.some((p) => p.name.includes('Infant Baby Mild Lotion')));
      assert.ok(!b.data.some((p) => /\b(Ceiling Fan|Table Fan|Stand Fan|Exhaust Fan)\b/i.test(p.name)));
    });

    await runAsync('21.G biscuits under 50 enforces exclusive < 50 price bound', async () => {
      const b = await queryV2('biscuits under 50', 'biscuits under 50');
      assert.ok(b.data.length >= 2);
      assert.ok(b.data.every((p) => Number(p.price) < 50));
    });

    await runAsync('21.H milk 1L under 80 enforces joint same-variant constraint + rejects jumbo ambiguous & Amul 1L=90', async () => {
      const b = await queryV2('milk 1L under 80', 'milk 1L under 80');
      assert.ok(b.data.some((p) => p.id === PRODUCT_IDS.MILK_COW_1L_KIRANA));
      assert.ok(!b.data.some((p) => p.id === PRODUCT_IDS.MILK_AMUL_TAAZA_KIRANA), 'Must NOT cross-match 500ml price 35 with 1L price 90');
      assert.ok(!b.data.some((p) => p.id === makeObjectId('67540000000000000000', 317).toString()));
    });

    await runAsync('21.I shampoo without fragrance keeps Fragrance Free Shampoo & excludes Mild Fragrance', async () => {
      const b = await queryV2('shampoo without fragrance', 'shampoo without fragrance');
      assert.ok(b.data.some((p) => p.id === makeObjectId('67540000000000000000', 304).toString()));
      assert.ok(!b.data.some((p) => p.id === makeObjectId('67540000000000000000', 305).toString()));
    });

    await runAsync('21.J helicopter spare parts returns empty (no Pampers/pants noise)', async () => {
      const b = await queryV2('helicopter spare parts', 'helicopter spare parts');
      assert.strictEqual(b.data.length, 0);
    });

    await runAsync('21.K unknown genuine merchant SKU remains lexically discoverable', async () => {
      const b = await queryV2('Artisan Village Special Bundle', 'Artisan Village Special Bundle');
      assert.strictEqual(b.data.length, 1);
      assert.strictEqual(b.data[0].name, 'Artisan Village Special Bundle');
    });

    await runAsync('21.L gakhir and গাখীৰ return relevant milk products', async () => {
      const g = await queryV2('gakhir', 'gakhir');
      const a = await queryV2('গাখীৰ', 'গাখীৰ');
      assert.ok(g.data.some((p) => /Milk/i.test(p.name)));
      assert.ok(a.data.some((p) => /Milk/i.test(p.name)));
    });

    await runAsync('21.M something to eat with tea returns curated snack categories without tea bags', async () => {
      const b = await queryV2('something to eat with tea', 'something to eat with tea');
      assert.ok(b.data.some((p) => /Parle-G|Lays|Haldiram|Toastea/i.test(p.name)));
      assert.ok(!b.data.some((p) => /Taj Mahal|Tata Tea/i.test(p.name)));
    });

    await runAsync('21.N water 1L returns drinking water 1L and excludes Rose Water / Coconut', async () => {
      const b = await queryV2('water 1L', 'water 1L');
      assert.strictEqual(b.data.length, 1);
      assert.strictEqual(b.data[0].name, 'Bisleri Mineral Water 1L');
    });

    await runAsync('21.O stale searchMeta is ignored in retrieval (hair oil stale-marked milk does NOT appear in milk)', async () => {
      const hair = await queryV2(null, 'hair oil');
      assert.ok(hair.data.some((p) => p.name.includes('Parachute Advansed Gold Hair Oil')));
      const m = await extCtx.dispatch('GET', `/api/products?townId=${TOWN_IDS.MANGALDAI}&search=milk`, { 'x-jesfi-search-contract': '2c3' });
      assert.ok(!m.body.data.some((p) => p.name.includes('Parachute Advansed Gold Hair Oil')));
    });

    await runAsync('21.P marked internal Shopping Slip products never appear publicly', async () => {
      const b = await queryV2(null, 'Slip Internal Placeholder Record');
      assert.ok(!b.data.some((p) => p.id === PRODUCT_IDS.SLIP_INTERNAL_MARKED));
      assert.strictEqual(b.data.length, 0);
    });

    await runAsync('21.Q same-name legitimate merchant products across shops remain distinct (not deduplicated)', async () => {
      const b = await extCtx.dispatch('GET', `/api/products?townId=${TOWN_IDS.MANGALDAI}&search=Amul%20Taaza%20Milk`, { 'x-jesfi-search-contract': '2c3' });
      const sameNameListings = b.body.data.filter((p) => p.name === 'Amul Taaza Milk');
      assert.strictEqual(sameNameListings.length, 2, 'Kirana + Closed Bakery Amul Taaza Milk listings must both remain distinct');
    });

    await runAsync('21.R >250 stress catalog pagination & category discovery within budgets', async () => {
      const stressCat = buildStressCatalog(300);
      const stressCtx = createIsolatedSearchContext(stressCat);
      const p1 = await stressCtx.dispatch('GET', `/api/products?townId=${TOWN_IDS.MANGALDAI}&search=Nivia&limit=10&page=1`, { 'x-jesfi-search-contract': '2c3' });
      const p2 = await stressCtx.dispatch('GET', `/api/products?townId=${TOWN_IDS.MANGALDAI}&search=essential&limit=20&page=2`, { 'x-jesfi-search-contract': '2c3' });
      assert.strictEqual(p1.status, 200);
      assert.ok(p1.body.data.some((p) => /Nivea/i.test(p.name)));
      assert.strictEqual(p2.status, 200);
      assert.ok(p2.body.pagination.total >= 250 && p2.body.data.length === 20);
    });
  });

  // ------------------------------------------------------------------
  // 3. SIDE-BY-SIDE 58-QUERY BASELINE (LEGACY vs ADVANCED)
  // ------------------------------------------------------------------
  console.log('\n--- 3. Original 58-Query Benchmark Comparison (Legacy v1 vs Advanced V2) ---');
  const origDataset = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'search-eval-dataset.json'), 'utf8'));

  let legacy58 = null;
  let adv58 = null;

  await withAdvancedFlag('false', async () => {
    legacy58 = await runEvalSuite({ ctx: baseCtx, rawCatalog: baseCatalog, cases: origDataset.cases });
  });
  await withAdvancedFlag('true', async () => {
    adv58 = await runEvalSuite({ ctx: baseCtx, rawCatalog: baseCatalog, cases: origDataset.cases });
  });

  await runAsync('58-Query Baseline: Advanced V2 materially beats Legacy v1 and meets P@5 >= 0.85', async () => {
    assert.ok(legacy58.p5 >= 0.61 && legacy58.p5 <= 0.62, `Legacy P@5 shifted unexpectedly: ${legacy58.p5}`);
    assert.ok(adv58.p5 >= 0.85, `Expected Advanced 58-query P@5 >= 0.85, got ${adv58.p5.toFixed(4)}`);
    assert.ok(adv58.mrr10 >= legacy58.mrr10, `Expected improved MRR`);
    assert.ok(adv58.ndcg10 >= legacy58.ndcg10, `Expected improved NDCG`);
    assert.strictEqual(adv58.internalLeaks, 0);
    assert.strictEqual(adv58.eligViolations, 0);
  });

  // ------------------------------------------------------------------
  // 4. EXPANDED 106-QUERY DEV (74) + UNSEEN HOLDOUT (32) EVALUATION
  // ------------------------------------------------------------------
  console.log('\n--- 4. Expanded 106-Query Evaluation (Dev 74 + Unseen Holdout 32) ---');
  const advDataset = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'advanced-search-eval-dataset.json'), 'utf8'));

  let devMetrics = null;
  let holdoutMetrics = null;

  await withAdvancedFlag('true', async () => {
    devMetrics = await runEvalSuite({ ctx: extCtx, rawCatalog: extCatalog, cases: advDataset.splits.dev });
    holdoutMetrics = await runEvalSuite({ ctx: extCtx, rawCatalog: extCatalog, cases: advDataset.splits.holdout });
  });

  await runAsync('Expanded Dev (74) and Unseen Holdout (32) achieve zero constraint/internal/eligibility violations', async () => {
    const devLow = devMetrics.rows.filter((r) => r.p5 < 0.85).map((r) => ({ id: r.caseId, q: r.query, p5: +r.p5.toFixed(2), top: r.topItems }));
    if (devLow.length > 0) console.log('  DEV_LOW_P5:', JSON.stringify(devLow));
    const holdLow = holdoutMetrics.rows.filter((r) => r.p5 < 0.85).map((r) => ({ id: r.caseId, q: r.query, p5: +r.p5.toFixed(2), top: r.topItems }));
    if (holdLow.length > 0) console.log('  HOLDOUT_LOW_P5:', JSON.stringify(holdLow));
    assert.ok(advDataset.splits.dev.length >= 70 && advDataset.splits.holdout.length >= 30);
    assert.strictEqual(devMetrics.brandViolations + devMetrics.priceViolations + devMetrics.qtyViolations + devMetrics.jointVariantViolations + devMetrics.attrViolations + devMetrics.eligViolations + devMetrics.internalLeaks, 0);
    assert.strictEqual(holdoutMetrics.brandViolations + holdoutMetrics.priceViolations + holdoutMetrics.qtyViolations + holdoutMetrics.jointVariantViolations + holdoutMetrics.attrViolations + holdoutMetrics.eligViolations + holdoutMetrics.internalLeaks, 0);
    assert.ok(devMetrics.p5 >= 0.85, `Dev P@5 ${devMetrics.p5} < 0.85`);
    assert.ok(holdoutMetrics.p5 >= 0.83, `Holdout P@5 ${holdoutMetrics.p5} < 0.83`);
  });

  // ------------------------------------------------------------------
  // 5. MULTI-SCALE PERFORMANCE & CONCURRENCY DIAGNOSTICS
  // ------------------------------------------------------------------
  console.log('\n--- 5. Multi-Scale Offline Performance & Concurrency Diagnostics ---');
  const perfSummary = {};
  const benchQueries = ['skin care', 'Nivea', 'Nivia face wash', 'milk 1L under 80', 'biscuits under 50', 'fan'];

  const measureCatalog = async (label, catalogObj, concurrency = 1) => {
    const cCtx = createIsolatedSearchContext(catalogObj);
    const lats = [];
    const mem0 = process.memoryUsage().heapUsed;
    let totalDbOps = 0;

    if (concurrency > 1) {
      const t0 = performance.now();
      await Promise.all(
        benchQueries.map((q) => cCtx.dispatch('GET', `/api/products?townId=${TOWN_IDS.MANGALDAI}&search=${encodeURIComponent(q)}&limit=20`, process.env.ADVANCED_SEARCH_V2_ENABLED === 'true' ? { 'x-jesfi-search-contract': '2c3' } : undefined))
      );
      lats.push(performance.now() - t0);
    } else {
      for (let i = 0; i < 3; i++) {
        for (const q of benchQueries) {
          cCtx.telemetry.reset();
          const t0 = performance.now();
          await cCtx.dispatch('GET', `/api/products?townId=${TOWN_IDS.MANGALDAI}&search=${encodeURIComponent(q)}&limit=20`, process.env.ADVANCED_SEARCH_V2_ENABLED === 'true' ? { 'x-jesfi-search-contract': '2c3' } : undefined);
          lats.push(performance.now() - t0);
          totalDbOps += Number(cCtx.telemetry.productFindCalls || 0);
        }
      }
    }
    const mem1 = process.memoryUsage().heapUsed;
    lats.sort((a, b) => a - b);
    return {
      label,
      docs: catalogObj.products.length,
      meanMs: +(lats.reduce((a, b) => a + b, 0) / lats.length).toFixed(2),
      p50Ms: +lats[Math.floor(lats.length * 0.5)].toFixed(2),
      p95Ms: +lats[Math.min(lats.length - 1, Math.floor(lats.length * 0.95))].toFixed(2),
      maxMs: +lats[lats.length - 1].toFixed(2),
      avgDbOps: concurrency > 1 ? 'concurrent' : +(totalDbOps / lats.length).toFixed(2),
      heapDeltaMB: +((mem1 - mem0) / (1024 * 1024)).toFixed(2)
    };
  };

  await withAdvancedFlag('false', async () => {
    perfSummary.legacySmall = await measureCatalog('Legacy Small (~160)', extCatalog);
  });
  await withAdvancedFlag('true', async () => {
    const stress408 = buildStressCatalog(265); // ~408 total docs
    const large1000 = buildStressCatalog(860); // ~1,003 total docs
    perfSummary.advSmall = await measureCatalog('Advanced Small (~160)', extCatalog);
    perfSummary.advStress408 = await measureCatalog(`Advanced Stress (${stress408.products.length})`, stress408);
    perfSummary.advLarge1000 = await measureCatalog(`Advanced Large (${large1000.products.length})`, large1000);
    perfSummary.advConcurrent = await measureCatalog('Advanced 6x Concurrent Promise.all', stress408, 6);
  });

  // ------------------------------------------------------------------
  // 6. FUTURE ACCEPTANCE 10.A - 10.H UNDER ADVANCED V2 MODE
  // ------------------------------------------------------------------
  console.log('\n--- 6. Future Acceptance Suite (10.A - 10.H) Comparison [Advanced V2] ---');
  const future10Results = {};
  await withAdvancedFlag('true', async () => {
    const tId = TOWN_IDS.MANGALDAI.toString();
    const q10a = (await baseCtx.dispatch('GET', `/api/products?townId=${tId}&search=${encodeURIComponent('milk 1L under 80')}`, { 'x-jesfi-search-contract': '2c3' })).body.data;
    future10Results['10.A_variant_constraint'] = q10a.some((p) => p.id === PRODUCT_IDS.MILK_COW_1L_KIRANA) && !q10a.some((p) => p.id === PRODUCT_IDS.MILK_AMUL_TAAZA_KIRANA);

    const q10b = (await baseCtx.dispatch('GET', `/api/products?townId=${tId}&search=${encodeURIComponent('Nivia face wash')}`, { 'x-jesfi-search-contract': '2c3' })).body.data;
    future10Results['10.B_brand_typo_over_detergent'] = q10b.length > 0 && /Nivea/i.test(q10b[0].name) && !q10b.some((p) => /Surf|Vim/i.test(p.name));

    const q10c = (await baseCtx.dispatch('GET', `/api/products?townId=${tId}&search=milk`, { 'x-jesfi-search-contract': '2c3' })).body.data;
    future10Results['10.C_milk_excludes_chocolates_dairy_siblings'] = q10c.some((p) => /Milk/i.test(p.name)) && !q10c.some((p) => /Cadbury|Paneer|Cheese/i.test(p.name));

    const q10d = (await baseCtx.dispatch('GET', `/api/products?townId=${tId}&search=${encodeURIComponent('something for dry skin')}`, { 'x-jesfi-search-contract': '2c3' })).body.data;
    future10Results['10.D_dry_skin_excludes_scrub_acne_iron'] = q10d.length > 0 && !q10d.some((p) => /Scrub|Acne|Iron/i.test(p.name));

    const stress260 = buildStressCatalog(260);
    const s260Ctx = createIsolatedSearchContext(stress260);
    const q10e = (await s260Ctx.dispatch('GET', `/api/products?townId=${tId}&search=Nivia&limit=30`, { 'x-jesfi-search-contract': '2c3' })).body.data;
    future10Results['10.E_stress_tail_260'] = q10e.some((p) => /Nivea/i.test(p.name));

    const q10fMarked = (await baseCtx.dispatch('GET', `/api/products?townId=${tId}&search=${encodeURIComponent('Slip Internal Placeholder Record')}`, { 'x-jesfi-search-contract': '2c3' })).body.data;
    const q10fLegacy = (await baseCtx.dispatch('GET', `/api/products?townId=${tId}&search=${encodeURIComponent('Shopping Slip Order')}`, { 'x-jesfi-search-contract': '2c3' })).body.data;
    // Marked internal hidden (0 leaks); legacy pre-backfill placeholder stays visible as DEFECT-01-LEGACY until backfill
    future10Results['10.F_marked_internal_hidden_all'] = !q10fMarked.some((p) => p.id === PRODUCT_IDS.SLIP_INTERNAL_MARKED);
    future10Results['10.F_legacy_unmarked_blocker_still_reproduced'] = q10fLegacy.some((p) => p.id === PRODUCT_IDS.SLIP_PLACEHOLDER);

    const g1 = (await baseCtx.dispatch('GET', `/api/products?townId=${tId}&search=qwertyuiop`, { 'x-jesfi-search-contract': '2c3' })).body.data;
    const g2 = (await baseCtx.dispatch('GET', `/api/products?townId=${tId}&search=${encodeURIComponent('helicopter spare parts')}`, { 'x-jesfi-search-contract': '2c3' })).body.data;
    future10Results['10.G_unknown_queries_empty'] = g1.length === 0 && g2.length === 0;

    const q10hNeg = (await baseCtx.dispatch('GET', `/api/products?townId=${tId}&search=${encodeURIComponent('biscuits not chocolate')}`, { 'x-jesfi-search-contract': '2c3' })).body.data;
    const q10hRice = (await baseCtx.dispatch('GET', `/api/products?townId=${tId}&search=${encodeURIComponent('rice 5kg under 500')}`, { 'x-jesfi-search-contract': '2c3' })).body.data;
    future10Results['10.H_negation_and_compound'] = !q10hNeg.some((p) => /Chocolate|Oreo|Bourbon/i.test(p.name)) && q10hRice.length > 0 && q10hRice.every((p) => Number(p.price) < 500);
  });

  // ------------------------------------------------------------------
  // PRINT STRUCTURED METRICS REPORT
  // ------------------------------------------------------------------
  console.log('\n========================================================================');
  console.log(` PHASE 2B.4 SUMMARY: ${passed} passed, ${failed} failed`);
  console.log('========================================================================');
  console.log('FUTURE_10A_10H :', JSON.stringify(future10Results));
  console.log('ORIG_58_LEGACY :', JSON.stringify({ n: legacy58.count, nonEmpty: legacy58.nonEmptyCount, empty: legacy58.emptyCount, p5: +legacy58.p5.toFixed(4), p5NonEmpty: +legacy58.p5NonEmpty.toFixed(4), p5Fixed: +legacy58.p5Fixed.toFixed(4), p5FixedNonEmpty: +legacy58.p5FixedNonEmpty.toFixed(4), p10: +legacy58.p10.toFixed(4), r5: +legacy58.r5.toFixed(4), r10: +legacy58.r10.toFixed(4), r20: +legacy58.r20.toFixed(4), r50: +legacy58.r50.toFixed(4), mrr10: +legacy58.mrr10.toFixed(4), ndcg10: +legacy58.ndcg10.toFixed(4), rej: +legacy58.meaninglessRejection.toFixed(4), zeroRate: +legacy58.zeroResultRate.toFixed(4) }));
  console.log('ORIG_58_ADV_V2 :', JSON.stringify({ n: adv58.count, nonEmpty: adv58.nonEmptyCount, empty: adv58.emptyCount, p5: +adv58.p5.toFixed(4), p5NonEmpty: +adv58.p5NonEmpty.toFixed(4), p5Fixed: +adv58.p5Fixed.toFixed(4), p5FixedNonEmpty: +adv58.p5FixedNonEmpty.toFixed(4), p10: +adv58.p10.toFixed(4), r5: +adv58.r5.toFixed(4), r10: +adv58.r10.toFixed(4), r20: +adv58.r20.toFixed(4), r50: +adv58.r50.toFixed(4), mrr10: +adv58.mrr10.toFixed(4), ndcg10: +adv58.ndcg10.toFixed(4), rej: +adv58.meaninglessRejection.toFixed(4), zeroRate: +adv58.zeroResultRate.toFixed(4) }));
  console.log('EXP_DEV_74     :', JSON.stringify({ count: devMetrics.count, nonEmpty: devMetrics.nonEmptyCount, empty: devMetrics.emptyCount, p5: +devMetrics.p5.toFixed(4), p5NonEmpty: +devMetrics.p5NonEmpty.toFixed(4), p5Fixed: +devMetrics.p5Fixed.toFixed(4), p10: +devMetrics.p10.toFixed(4), r5: +devMetrics.r5.toFixed(4), r10: +devMetrics.r10.toFixed(4), r20: +devMetrics.r20.toFixed(4), r50: +devMetrics.r50.toFixed(4), mrr10: +devMetrics.mrr10.toFixed(4), ndcg10: +devMetrics.ndcg10.toFixed(4), rej: +devMetrics.meaninglessRejection.toFixed(4), violations: devMetrics.brandViolations + devMetrics.priceViolations + devMetrics.qtyViolations + devMetrics.jointVariantViolations + devMetrics.attrViolations + devMetrics.eligViolations + devMetrics.internalLeaks }));
  console.log('EXP_HOLDOUT_32 :', JSON.stringify({ count: holdoutMetrics.count, nonEmpty: holdoutMetrics.nonEmptyCount, empty: holdoutMetrics.emptyCount, p5: +holdoutMetrics.p5.toFixed(4), p5NonEmpty: +holdoutMetrics.p5NonEmpty.toFixed(4), p5Fixed: +holdoutMetrics.p5Fixed.toFixed(4), p10: +holdoutMetrics.p10.toFixed(4), r5: +holdoutMetrics.r5.toFixed(4), r10: +holdoutMetrics.r10.toFixed(4), r20: +holdoutMetrics.r20.toFixed(4), r50: +holdoutMetrics.r50.toFixed(4), mrr10: +holdoutMetrics.mrr10.toFixed(4), ndcg10: +holdoutMetrics.ndcg10.toFixed(4), rej: +holdoutMetrics.meaninglessRejection.toFixed(4), violations: holdoutMetrics.brandViolations + holdoutMetrics.priceViolations + holdoutMetrics.qtyViolations + holdoutMetrics.jointVariantViolations + holdoutMetrics.attrViolations + holdoutMetrics.eligViolations + holdoutMetrics.internalLeaks }));
  console.log('PERF_BENCHMARKS:', JSON.stringify(perfSummary));

  if (process.env.PRINT_RANKED_SAMPLES === '1') {
    console.log('\n=== 13 SAMPLE RANKED SEARCH RESULTS ===');
    console.log(JSON.stringify(recordedSamples, null, 2));
  }

  if (failed > 0) {
    console.error('\nFAILURES:', JSON.stringify(failures, null, 2));
    process.exit(1);
  }
})();
