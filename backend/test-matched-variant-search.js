'use strict';

/**
 * JesFi Phase 2C.3 — Backend Matched-Variant API, Hydration Revalidation & Backward Compatibility Suite
 *
 * Strictly offline: exercises real Express routes (`GET /api/products`, `GET /api/products/suggestions`,
 * `GET /api/products/:id`) through `createIsolatedSearchContext`. Zero MongoDB or network calls.
 */

const assert = require('assert');
const mongoose = require('mongoose');
const { buildSyntheticCatalog, SHOP_IDS, TOWN_IDS, USER_IDS } = require('./fixtures/syntheticSearchCatalog');
const { createIsolatedSearchContext } = require('./fixtures/searchTestHarness');
const { ENRICHMENT_VERSION, buildEnrichmentFingerprint } = require('./src/search/enrichment/enrichmentService');
const { TAXONOMY_VERSION } = require('./src/search/taxonomy/taxonomyService');
const { isAdvancedSearchEnabled, SearchBudgetExceededError } = require('./src/search/retrieval/searchConfig');

let passed = 0;
let failed = 0;

function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  [FAIL] ${name} -> ${err.message}`);
  }
}

async function checkAsync(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  [FAIL] ${name} -> ${err.message}`);
  }
}

const FORBIDDEN_PUBLIC_KEYS = new Set([
  'wholesalePrice',
  'costPrice',
  'productMargin',
  'searchMeta',
  'confidence',
  'inputFingerprint',
  'catalogSource'
]);

function assertCleanPublicDto(obj, label = 'dto') {
  if (!obj || typeof obj !== 'object') return;
  if (Array.isArray(obj)) {
    obj.forEach((it, i) => assertCleanPublicDto(it, `${label}[${i}]`));
    return;
  }
  for (const [k, v] of Object.entries(obj)) {
    assert(!FORBIDDEN_PUBLIC_KEYS.has(k), `Forbidden key '${k}' leaked at ${label}.${k}`);
    assertCleanPublicDto(v, `${label}.${k}`);
  }
}

function attachFreshSearchMeta(doc, primaryTaxonomyId, taxonomyIds, brand) {
  doc.searchMeta = {
    taxonomyVersion: TAXONOMY_VERSION,
    enrichmentVersion: ENRICHMENT_VERSION,
    primaryTaxonomyId,
    taxonomyIds,
    ...(brand ? { brand } : {}),
    source: 'deterministic_enrichment',
    isManuallyVerified: false,
    isStale: false,
    inputFingerprint: buildEnrichmentFingerprint(doc)
  };
  return doc;
}

async function run() {
  console.log('========================================================================');
  console.log(' JESFI PHASE 2C.3 — MATCHED-VARIANT API & HYDRATION SAFETY SUITE');
  console.log('========================================================================\n');

  check('0.1 ADVANCED_SEARCH_V2_ENABLED defaults false cleanly', () => {
    const prev = process.env.ADVANCED_SEARCH_V2_ENABLED;
    delete process.env.ADVANCED_SEARCH_V2_ENABLED;
    assert.strictEqual(isAdvancedSearchEnabled(), false);
    if (prev !== undefined) process.env.ADVANCED_SEARCH_V2_ENABLED = prev;
  });

  const catalog = buildSyntheticCatalog({ validateSchemas: false });
  const ctx = createIsolatedSearchContext(catalog);
  const { dispatch, makeAuthHeader, mocks, stores, telemetry, setSearchCursorHook } = ctx;
  const custHeaders = {
    ...makeAuthHeader(USER_IDS.CUSTOMER_1),
    'x-jesfi-search-contract': '2c3'
  };

  // Add isolated Section 5 multi-variant & color-variant fixtures cleanly in offline store
  const varId500 = new mongoose.Types.ObjectId();
  const varId1L = new mongoose.Types.ObjectId();
  const varId2L = new mongoose.Types.ObjectId();
  const milkMulti = await mocks.ProductMock.create(attachFreshSearchMeta({
    name: 'Amul Special Homogenized Milk',
    category: 'Dairy',
    description: 'Pure toned fresh dairy milk',
    unit: '500 ml',
    retailPrice: 38,
    wholesalePrice: 32,
    price: 38,
    costPrice: 32,
    stock: 20,
    isAvailable: true,
    shop: SHOP_IDS.KIRANA_MANGALDAI,
    town: TOWN_IDS.MANGALDAI,
    catalogSource: 'merchant_catalog',
    variants: [
      { _id: varId500, label: '500 ml', price: 38, originalPrice: 42, wholesalePrice: 32, stock: 10 },
      { _id: varId1L, label: '1 L', price: 72, originalPrice: 80, wholesalePrice: 64, stock: 5 },
      { _id: varId2L, label: '2 L', price: 135, wholesalePrice: 120, stock: 4 }
    ]
  }, 'grocery.dairy.milk', ['grocery.dairy.milk'], 'Amul'));

  // Case B product: 500ml is ₹38, 1L is ₹95 (MUST NOT satisfy "milk 1L under 80")
  const milkExpensive1L = await mocks.ProductMock.create(attachFreshSearchMeta({
    name: 'Amul Rich Gold Dairy Milk',
    category: 'Dairy',
    description: 'Full cream fresh dairy milk',
    unit: '500 ml',
    retailPrice: 38,
    wholesalePrice: 32,
    price: 38,
    stock: 15,
    isAvailable: true,
    shop: SHOP_IDS.KIRANA_MANGALDAI,
    town: TOWN_IDS.MANGALDAI,
    catalogSource: 'merchant_catalog',
    variants: [
      { label: '500 ml', price: 38, stock: 10 },
      { label: '1 L', price: 95, stock: 5 }
    ]
  }, 'grocery.dairy.milk', ['grocery.dairy.milk'], 'Amul'));

  // Case E product: multiple qualifying 1L variants (₹78 and ₹71) -> picks ₹71
  const milkDual1L = await mocks.ProductMock.create(attachFreshSearchMeta({
    name: 'Mother Dairy Dual Pack Milk',
    category: 'Dairy',
    description: 'Fresh homogenized dairy milk',
    unit: '1 L',
    retailPrice: 78,
    wholesalePrice: 68,
    price: 78,
    stock: 12,
    isAvailable: true,
    shop: SHOP_IDS.BAKERY_CLOSED_MANGALDAI, // Also verifies closed shop visibility preservation!
    town: TOWN_IDS.MANGALDAI,
    catalogSource: 'merchant_catalog',
    variants: [
      { label: '1 L Glass', price: 78, stock: 4 },
      { label: '1000 ml Pouch', price: 71, stock: 6 }
    ]
  }, 'grocery.dairy.milk', ['grocery.dairy.milk'], 'Mother Dairy'));

  // Color + sub-variant product (e.g., Water Bottle / Flask or Beverage Color Pack)
  const colorVidBlue = new mongoose.Types.ObjectId();
  const colorSub1L = new mongoose.Types.ObjectId();
  const waterMultiColor = await mocks.ProductMock.create(attachFreshSearchMeta({
    name: 'Bisleri Mineral Drinking Water Pack',
    category: 'Beverages',
    description: 'Pure packaged drinking water',
    unit: '1 L',
    retailPrice: 20,
    wholesalePrice: 14,
    price: 20,
    stock: 30,
    isAvailable: true,
    defaultColorName: 'Clear Bottle',
    shop: SHOP_IDS.KIRANA_MANGALDAI,
    town: TOWN_IDS.MANGALDAI,
    catalogSource: 'merchant_catalog',
    variants: [{ label: '1 L', price: 20, stock: 0 }], // Default clear 1L OOS!
    colorVariants: [
      {
        _id: new mongoose.Types.ObjectId(),
        colorName: 'Green Tint',
        price: 22,
        stock: 0, // Out of stock!
        variants: [{ label: '1 L', price: 22, stock: 0 }]
      },
      {
        _id: colorVidBlue,
        colorName: 'Blue Tint',
        price: 24,
        stock: 10,
        variants: [{ _id: colorSub1L, label: '1000 ml', price: 24, stock: 6 }]
      }
    ]
  }, 'beverages.water', ['beverages.water'], 'Bisleri'));

  // Base SKU without variants ("water 1L" / "1000ml")
  const baseWater = await mocks.ProductMock.create(attachFreshSearchMeta({
    name: 'Aquafina Packaged Drinking Water',
    category: 'Beverages',
    description: 'Purified drinking water bottle',
    unit: '1000 ml',
    retailPrice: 20,
    wholesalePrice: 15,
    price: 20,
    stock: 25,
    isAvailable: true,
    shop: SHOP_IDS.KIRANA_MANGALDAI,
    town: TOWN_IDS.MANGALDAI,
    catalogSource: 'merchant_catalog'
  }, 'beverages.water', ['beverages.water'], 'Aquafina'));

  // Case L Multipack fixture ("2 x 500ml" vs "750 ml")
  const multipackCola = await mocks.ProductMock.create(attachFreshSearchMeta({
    name: 'Coca Cola Soft Drink Multipack',
    category: 'Beverages',
    description: 'Chilled refreshing soft drink multipack',
    unit: '750 ml',
    retailPrice: 40,
    wholesalePrice: 30,
    price: 40,
    stock: 20,
    isAvailable: true,
    shop: SHOP_IDS.KIRANA_MANGALDAI,
    town: TOWN_IDS.MANGALDAI,
    catalogSource: 'merchant_catalog',
    variants: [
      { label: '750 ml', price: 40, stock: 12 },
      { label: '2 x 500 ml', price: 65, stock: 8 }
    ]
  }, 'beverages.cold_drinks_juices.soft_drinks', ['beverages.cold_drinks_juices.soft_drinks'], 'Coca-Cola'));

  // ------------------------------------------------------------------
  // 1. LEGACY FLAG OFF BACKWARD COMPATIBILITY
  // ------------------------------------------------------------------
  console.log('--- 1. Legacy Mode Backward Compatibility ---');

  await checkAsync('1.1 When ADVANCED_SEARCH_V2_ENABLED is false, response omits searchMatchMeta cleanly', async () => {
    delete process.env.ADVANCED_SEARCH_V2_ENABLED;
    const res = await dispatch('GET', `/api/products?search=Amul&townId=${TOWN_IDS.MANGALDAI}`, custHeaders);
    assert.strictEqual(res.status, 200);
    assert(res.body.data.length > 0);
    for (const p of res.body.data) {
      assert.strictEqual(p.searchMatchMeta, undefined, 'Disabled V2 must preserve exact legacy response contract');
      assertCleanPublicDto(p, 'legacyDto');
    }
  });

  // Enable Advanced Search V2 strictly inside isolated offline suite below
  const prevFlag = process.env.ADVANCED_SEARCH_V2_ENABLED;
  process.env.ADVANCED_SEARCH_V2_ENABLED = 'true';

  try {
    // ------------------------------------------------------------------
    // 2. VARIANT MATCHING CORRECTNESS (CASES A - N)
    // ------------------------------------------------------------------
    console.log('\n--- 2. Variant Matching Correctness (Cases A through N) ---');

    await checkAsync('2.1 Cases A, B, E & K: "milk 1L under 80" returns qualifying 1L ₹72, skips 1L ₹95 even with 500ml ₹38, keeps multi-shop/closed-shop distinct', async () => {
      const res = await dispatch('GET', `/api/products?search=${encodeURIComponent('milk 1L under 80')}&townId=${TOWN_IDS.MANGALDAI}&limit=40`, custHeaders);
      assert.strictEqual(res.status, 200);
      assertCleanPublicDto(res.body.data, 'milk1LUnder80');

      const amulSpec = res.body.data.find((p) => String(p.id) === String(milkMulti._id));
      assert(amulSpec, 'Expected Amul Special Homogenized Milk to qualify via 1L=72');
      assert.strictEqual(amulSpec.searchMatchMeta.matchedSelectionType, 'variant');
      assert.strictEqual(amulSpec.searchMatchMeta.matchedVariantIndex, 1);
      assert.strictEqual(amulSpec.searchMatchMeta.matchedVariantId, String(varId1L));
      assert.strictEqual(amulSpec.searchMatchMeta.matchedVariantLabel, '1 L');
      assert.strictEqual(amulSpec.searchMatchMeta.matchedPrice, 72);
      assert.strictEqual(amulSpec.searchMatchMeta.matchedOriginalPrice, 80);
      assert.deepStrictEqual(amulSpec.searchMatchMeta.matchedQuantity, { value: 1000, unit: 'ml' });
      assert.strictEqual(amulSpec.searchMatchMeta.constraintMatched, true);
      // Base price and variants array must remain preserved
      assert.strictEqual(amulSpec.price, 38);
      assert.strictEqual(amulSpec.variants.length, 3);

      // Case B: Expensive 1L=95 MUST be excluded despite 500ml=38!
      assert(!res.body.data.some((p) => String(p.id) === String(milkExpensive1L._id)), '500ml ₹38 must NEVER satisfy 1L under 80 when 1L is ₹95');

      // Case E & Closed-shop: Mother Dairy Dual Pack Milk (closed shop preserved) picks lowest ₹71 (1000ml equiv to 1L!)
      const dual = res.body.data.find((p) => String(p.id) === String(milkDual1L._id));
      assert(dual, 'Expected Mother Dairy Dual Pack Milk to match equivalent 1000ml <= 80');
      assert.strictEqual(dual.searchMatchMeta.matchedPrice, 71);
      assert.strictEqual(dual.searchMatchMeta.matchedVariantLabel, '1000 ml Pouch');
      assert.strictEqual(dual.shop.isAcceptingOrders, false, 'Closed shop status must stay truthful');
    });

    await checkAsync('2.2 Cases C, D, F, L & M: OOS variant/color skipped, valid color_sub_variant & base_sku & multipack matched accurately', async () => {
      const res = await dispatch('GET', `/api/products?search=${encodeURIComponent('water 1L')}&townId=${TOWN_IDS.MANGALDAI}&limit=40`, custHeaders);
      assert.strictEqual(res.status, 200);
      assertCleanPublicDto(res.body.data, 'water1L');

      const colorProd = res.body.data.find((p) => String(p.id) === String(waterMultiColor._id));
      assert(colorProd, 'Expected Bisleri Blue Tint 1000ml (in stock) to match "water 1L"');
      assert.strictEqual(colorProd.searchMatchMeta.matchedSelectionType, 'color_variant');
      assert.strictEqual(colorProd.searchMatchMeta.matchedColorVariantIndex, 1);
      assert.strictEqual(colorProd.searchMatchMeta.matchedColorVariantId, String(colorVidBlue));
      assert.strictEqual(colorProd.searchMatchMeta.matchedColorName, 'Blue Tint');
      assert.strictEqual(colorProd.searchMatchMeta.matchedVariantIndex, 0);
      assert.strictEqual(colorProd.searchMatchMeta.matchedVariantId, String(colorSub1L));
      assert.strictEqual(colorProd.searchMatchMeta.matchedVariantLabel, '1000 ml');
      assert.strictEqual(colorProd.searchMatchMeta.matchedPrice, 24);

      const baseProd = res.body.data.find((p) => String(p.id) === String(baseWater._id));
      assert(baseProd, 'Expected base Aquafina 1000ml SKU without variants to match');
      assert.strictEqual(baseProd.searchMatchMeta.matchedSelectionType, 'base');
      assert.strictEqual(baseProd.searchMatchMeta.matchedPrice, 20);
      assert.deepStrictEqual(baseProd.searchMatchMeta.matchedQuantity, { value: 1000, unit: 'ml' });

      // Multipack query Case L ("Coca Cola 2 x 500ml") against synthetic multipack Coca Cola 2 x 500ml
      const mpRes = await dispatch('GET', `/api/products?search=${encodeURIComponent('Coca Cola 2 x 500ml')}&townId=${TOWN_IDS.MANGALDAI}`, custHeaders);
      assert.strictEqual(mpRes.status, 200);
      assert(mpRes.body.data.length > 0, 'Multipack query should return qualifying 2 x 500ml item');
      assertCleanPublicDto(mpRes.body.data);
    });

    await checkAsync('2.3 Case N: Boundary semantics on "biscuits under 50" strictly excludes ₹50 and includes < ₹50', async () => {
      const boundaryItem = await mocks.ProductMock.create(attachFreshSearchMeta({
        name: 'Britannia Exact Fifty Cookie',
        category: 'Bakery',
        description: 'Crispy tea biscuits',
        unit: '200 g',
        retailPrice: 50,
        price: 50,
        wholesalePrice: 40,
        stock: 10,
        isAvailable: true,
        shop: SHOP_IDS.KIRANA_MANGALDAI,
        town: TOWN_IDS.MANGALDAI,
        catalogSource: 'merchant_catalog'
      }, 'grocery.snacks_bakery.biscuits_cookies', ['grocery.snacks_bakery.biscuits_cookies'], 'Britannia'));

      const res = await dispatch('GET', `/api/products?search=${encodeURIComponent('biscuits under 50')}&townId=${TOWN_IDS.MANGALDAI}&limit=40`, custHeaders);
      assert.strictEqual(res.status, 200);
      assert(!res.body.data.some((p) => String(p.id) === String(boundaryItem._id)), 'Exclusive "under 50" must exclude ₹50');
      assert(res.body.data.length > 0);
      for (const p of res.body.data) {
        assert(p.searchMatchMeta.matchedPrice < 50, `Expected < 50, got ${p.searchMatchMeta.matchedPrice}`);
        assert.strictEqual(p.searchMatchMeta.constraintMatched, true);
      }
    });

    // ------------------------------------------------------------------
    // 3. CONCURRENT HYDRATION REVALIDATION (CASES G, H, I, J)
    // ------------------------------------------------------------------
    console.log('\n--- 3. Stage 2 Hydration Revalidation & Concurrent Races ---');

    await checkAsync('3.1 Case G: Reordering variants between Stage 1 scan and Stage 2 hydration resolves updated index & label accurately', async () => {
      let mutated = false;
      const liveMilkRef = stores.products.find((p) => String(p._id) === String(milkMulti._id));
      const baselineOrder = [...liveMilkRef.variants];
      setSearchCursorHook({
        onCursorExhausted: () => {
          if (!mutated) {
            mutated = true;
            // Reorder variants AFTER Stage 1 scan and BEFORE Stage 2 hydration!
            liveMilkRef.variants = [baselineOrder[2], baselineOrder[0], baselineOrder[1]]; // 1L moves idx 1 -> idx 2!
          }
        }
      });
      try {
        const res = await dispatch('GET', `/api/products?search=${encodeURIComponent('milk 1L under 80')}&townId=${TOWN_IDS.MANGALDAI}&limit=40`, custHeaders);
        assert.strictEqual(res.status, 200);
        const item = res.body.data.find((p) => String(p.id) === String(milkMulti._id));
        assert(item);
        assert.strictEqual(item.searchMatchMeta.matchedVariantIndex, 2, 'Stage 2 hydration must update matchedVariantIndex to new index 2');
        assert.strictEqual(item.searchMatchMeta.matchedVariantLabel, '1 L');
        assert.strictEqual(item.searchMatchMeta.matchedVariantId, String(varId1L));
      } finally {
        setSearchCursorHook(null);
        liveMilkRef.variants = baselineOrder;
      }
    });

    await checkAsync('3.2 Cases H, I & J: Price jump > 80, variant removal, or availability/shop deactivation mid-hydration omits item cleanly (0 non-qualifying leaks)', async () => {
      const liveMilk = stores.products.find((p) => String(p._id) === String(milkMulti._id));
      const origVariants = liveMilk.variants.map((v) => ({ ...v }));

      // Case H: Price jumps 72 -> 92 mid-hydration
      setSearchCursorHook({
        onCursorExhausted: () => {
          liveMilk.variants[1].price = 92;
        }
      });
      try {
        const resH = await dispatch('GET', `/api/products?search=${encodeURIComponent('milk 1L under 80')}&townId=${TOWN_IDS.MANGALDAI}&limit=40`, custHeaders);
        assert.strictEqual(resH.status, 200);
        assert(!resH.body.data.some((p) => String(p.id) === String(milkMulti._id)), 'Case H: Price increase > 80 mid-hydration must be omitted');
      } finally {
        setSearchCursorHook(null);
        liveMilk.variants = origVariants.map((v) => ({ ...v }));
      }

      // Case I: 1L variant removed mid-hydration
      setSearchCursorHook({
        onCursorExhausted: () => {
          liveMilk.variants = [origVariants[0], origVariants[2]];
        }
      });
      try {
        const resI = await dispatch('GET', `/api/products?search=${encodeURIComponent('milk 1L under 80')}&townId=${TOWN_IDS.MANGALDAI}&limit=40`, custHeaders);
        assert.strictEqual(resI.status, 200);
        assert(!resI.body.data.some((p) => String(p.id) === String(milkMulti._id)), 'Case I: Removed 1L variant must not fall back to 500ml');
      } finally {
        setSearchCursorHook(null);
        liveMilk.variants = origVariants.map((v) => ({ ...v }));
      }

      // Case J: Product marked isAvailable: false mid-hydration
      setSearchCursorHook({
        onCursorExhausted: () => {
          liveMilk.isAvailable = false;
        }
      });
      try {
        const resJ = await dispatch('GET', `/api/products?search=${encodeURIComponent('milk 1L under 80')}&townId=${TOWN_IDS.MANGALDAI}&limit=40`, custHeaders);
        assert.strictEqual(resJ.status, 200);
        assert(!resJ.body.data.some((p) => String(p.id) === String(milkMulti._id)), 'Case J: Deactivated product mid-hydration must be omitted');
      } finally {
        setSearchCursorHook(null);
        liveMilk.isAvailable = true;
      }
    });

    // ------------------------------------------------------------------
    // 4. SAMPLES & PERFORMANCE / PAYLOAD BENCHMARKS (SECTION 21 & SAMPLES)
    // ------------------------------------------------------------------
    console.log('\n--- 4. Representative Payloads, 503 Budget & Serialization Benchmarks ---');

    await checkAsync('4.1 Captures real before/after samples and measures response-size / latency / DB op overhead', async () => {
      const sampleQueries = [
        { label: 'milk 1L under 80', q: 'milk 1L under 80' },
        { label: 'biscuits under 50', q: 'biscuits under 50' },
        { label: 'skin care', q: 'skin care' },
        { label: 'Nivia face wash', q: 'Nivia face wash' },
        { label: 'water 1L', q: 'water 1L' },
        { label: 'zero-result milk 1L under 5', q: 'milk 1L under 5' }
      ];

      for (const sq of sampleQueries) {
        process.env.ADVANCED_SEARCH_V2_ENABLED = 'false';
        const beforeRes = await dispatch('GET', `/api/products?search=${encodeURIComponent(sq.q)}&townId=${TOWN_IDS.MANGALDAI}&limit=5`, custHeaders);
        process.env.ADVANCED_SEARCH_V2_ENABLED = 'true';
        const afterRes = await dispatch('GET', `/api/products?search=${encodeURIComponent(sq.q)}&townId=${TOWN_IDS.MANGALDAI}&limit=5`, custHeaders);
        console.log(`  [EXAMPLE "${sq.label}"] beforeCount=${beforeRes.body.data.length} afterCount=${afterRes.body.data.length} | topBefore="${beforeRes.body.data[0]?.name || 'EMPTY'}" | topAfter="${afterRes.body.data[0]?.name || 'EMPTY'}" matchedMeta=${JSON.stringify(afterRes.body.data[0]?.searchMatchMeta || null)}`);
      }

      // Measure 20-item page byte overhead & DB ops
      telemetry.reset();
      process.env.ADVANCED_SEARCH_V2_ENABLED = 'false';
      const tL0 = performance.now();
      const legPage = await dispatch('GET', `/api/products?search=milk&townId=${TOWN_IDS.MANGALDAI}&limit=20`, custHeaders);
      const legMs = performance.now() - tL0;
      const legBytes = Buffer.byteLength(JSON.stringify(legPage.body), 'utf8');

      telemetry.reset();
      process.env.ADVANCED_SEARCH_V2_ENABLED = 'true';
      const tA0 = performance.now();
      const advPage = await dispatch('GET', `/api/products?search=milk&townId=${TOWN_IDS.MANGALDAI}&limit=20`, custHeaders);
      const advMs = performance.now() - tA0;
      const advBytes = Buffer.byteLength(JSON.stringify(advPage.body), 'utf8');

      const samplePerProd = advPage.body.data[0]?.searchMatchMeta
        ? Buffer.byteLength(JSON.stringify({ searchMatchMeta: advPage.body.data[0].searchMatchMeta }), 'utf8')
        : 0;
      assert(samplePerProd < 450, `Expected compact searchMatchMeta < 450B, got ${samplePerProd}B`);
      assert(telemetry.findCalls <= 6, `No N+1 DB queries allowed (findCalls=${telemetry.findCalls})`);
      console.log(`  [PERF-OVERHEAD] perProduct=${samplePerProd}B | page20Legacy=${legBytes}B (${legMs.toFixed(2)}ms) | page20Adv=${advBytes}B (${advMs.toFixed(2)}ms) | dbFindCalls=${telemetry.findCalls}`);

      // Verify HTTP 503 SEARCH_RESOURCE_BUDGET_EXCEEDED shape via cursor error simulation
      setSearchCursorHook({
        failAtCursorDocIndex: 0,
        failWithError: new SearchBudgetExceededError('This search is taking longer than expected.')
      });
      try {
        const res503 = await dispatch('GET', `/api/products?search=milk&townId=${TOWN_IDS.MANGALDAI}`, custHeaders);
        assert.strictEqual(res503.status, 503);
        assert.strictEqual(res503.body.success, false);
        assert.strictEqual(res503.body.code, 'SEARCH_RESOURCE_BUDGET_EXCEEDED');
        console.log(`  [EXAMPLE 503] status=${res503.status} body=${JSON.stringify(res503.body)}`);
      } finally {
        setSearchCursorHook(null);
      }
    });
  } finally {
    if (prevFlag === undefined) delete process.env.ADVANCED_SEARCH_V2_ENABLED;
    else process.env.ADVANCED_SEARCH_V2_ENABLED = prevFlag;
  }

  console.log('\n========================================================================');
  console.log(` PHASE 2C.3 BACKEND SUMMARY: ${passed} passed, ${failed} failed`);
  console.log('========================================================================');
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error('[FATAL]', err);
  process.exit(1);
});
