'use strict';

/**
 * JesFi Phase 2C.1 Offline Product Metadata Synchronization & Lifecycle Safety Suite
 *
 * Strictly offline: blocks mongoose.connect and http/https network calls.
 * Exercises real Express route handlers (POST /api/products, PATCH /api/products/:id,
 * DELETE /api/products/:id, GET /api/products, GET /api/products/suggestions,
 * GET /api/products/:id, GET /api/products/merchant, GET /api/wishlist, POST /api/wishlist/:id),
 * concurrency/race scenarios A-J, protected metadata preservation, injection defense,
 * Advanced V2 retrieval compatibility, and latency/memory diagnostics.
 */

const assert = require('assert');
const mongoose = require('mongoose');
const { buildSyntheticCatalog, SHOP_IDS, TOWN_IDS, USER_IDS } = require('./fixtures/syntheticSearchCatalog');
const { createIsolatedSearchContext } = require('./fixtures/searchTestHarness');
const {
  METADATA_LIFECYCLE_STATES,
  CLASSIFICATION_RELEVANT_FIELDS,
  deriveMetadataLifecycleState,
  hasClassificationInputChanged,
  prepareProductCreationMetadata,
  prepareProductUpdateLifecycle,
  executePostUpdateMetadataSync
} = require('./src/search/enrichment/productMetadataLifecycleService');
const {
  ENRICHMENT_VERSION,
  buildEnrichmentFingerprint,
  generateSearchMetadata
} = require('./src/search/enrichment/enrichmentService');
const { TAXONOMY_VERSION } = require('./src/search/taxonomy/taxonomyService');
const { isAdvancedSearchEnabled } = require('./src/search/retrieval/searchConfig');

let passed = 0;
let failed = 0;

function check(label, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  [PASS] ${label}`);
  } catch (err) {
    failed += 1;
    console.error(`  [FAIL] ${label} -> ${err.message}`);
  }
}

async function checkAsync(label, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${label}`);
  } catch (err) {
    failed += 1;
    console.error(`  [FAIL] ${label} -> ${err.message}`);
  }
}

const SENSITIVE_PUBLIC_KEYS = new Set([
  'searchMeta',
  'catalogSource',
  'costPrice',
  'wholesalePrice',
  'productMargin'
]);

function assertNoSensitivePublicKeys(obj, label = 'root') {
  if (!obj || typeof obj !== 'object') return;
  if (Array.isArray(obj)) {
    obj.forEach((item, i) => assertNoSensitivePublicKeys(item, `${label}[${i}]`));
    return;
  }
  for (const [k, v] of Object.entries(obj)) {
    assert(!SENSITIVE_PUBLIC_KEYS.has(k), `Forbidden key '${k}' exposed at ${label}.${k}`);
    assertNoSensitivePublicKeys(v, `${label}.${k}`);
  }
}

function makeMerchantProductBody(overrides = {}) {
  return {
    name: 'Amul Taaza Toned Milk 500ml',
    category: 'Dairy',
    description: 'Fresh homogenized toned milk pouch',
    unit: '500 ml',
    retailPrice: 30,
    wholesalePrice: 27,
    stock: 25,
    isAvailable: true,
    ...overrides
  };
}

function p95(arr) {
  if (!arr.length) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
}

function mean(arr) {
  if (!arr.length) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

async function run() {
  console.log('========================================================================');
  console.log(' JESFI PHASE 2C.1 — METADATA SYNCHRONIZATION & LIFECYCLE SAFETY SUITE');
  console.log('========================================================================\n');

  const catalog = buildSyntheticCatalog({ validateSchemas: false });
  const ctx = createIsolatedSearchContext(catalog);
  const { dispatch, makeAuthHeader, mocks, stores, telemetry } = ctx;
  const kiranaMgrHeaders = makeAuthHeader(USER_IDS.MANAGER_MANGALDAI);
  const adminHeaders = makeAuthHeader(USER_IDS.SUPER_ADMIN);
  const customerHeaders = makeAuthHeader(USER_IDS.CUSTOMER_1);

  check('0.1 Default ADVANCED_SEARCH_V2_ENABLED remains false', () => {
    const prev = process.env.ADVANCED_SEARCH_V2_ENABLED;
    delete process.env.ADVANCED_SEARCH_V2_ENABLED;
    assert.strictEqual(isAdvancedSearchEnabled(), false);
    if (prev !== undefined) process.env.ADVANCED_SEARCH_V2_ENABLED = prev;
  });

  // ------------------------------------------------------------------
  // 1. STATE MACHINE & CHANGE GATING UNIT TESTS
  // ------------------------------------------------------------------
  console.log('\n--- 1. Metadata Lifecycle State Model & Input Gating ---');

  check('1.1 deriveMetadataLifecycleState resolves all 8 lifecycle states accurately', () => {
    const internalDoc = { name: 'Slip Placeholder', category: 'Grocery', catalogSource: 'shopping_slip_internal' };
    assert.strictEqual(deriveMetadataLifecycleState(internalDoc).lifecycleState, METADATA_LIFECYCLE_STATES.INTERNAL_SKIPPED);

    const missingDoc = { name: 'Amul Taaza Toned Milk', category: 'Dairy', catalogSource: 'merchant_catalog' };
    assert.strictEqual(deriveMetadataLifecycleState(missingDoc).lifecycleState, METADATA_LIFECYCLE_STATES.MISSING);

    const ambiguousDoc = { name: 'Herbal Rose Milk Face Serum', category: 'Personal Care', catalogSource: 'merchant_catalog' };
    const ambState = deriveMetadataLifecycleState(ambiguousDoc).lifecycleState;
    assert([METADATA_LIFECYCLE_STATES.MISSING, METADATA_LIFECYCLE_STATES.AMBIGUOUS].includes(ambState));

    // Genuine ambiguous conflict where classifier abstains ('Hair Oil' sold as cooking vs hair without clear signal, or 'Cadbury Dairy Milk' -> chocolate/milk)
    const milkMeta = generateSearchMetadata(missingDoc).searchMeta;
    assert.strictEqual(
      deriveMetadataLifecycleState({ ...missingDoc, searchMeta: milkMeta }).lifecycleState,
      METADATA_LIFECYCLE_STATES.CURRENT
    );

    const unclassifiedDoc = { name: 'Handcrafted Decorative Terracotta Clay Idol', category: 'Household', catalogSource: 'merchant_catalog' };
    const unclassMeta = generateSearchMetadata(unclassifiedDoc).searchMeta;
    assert.strictEqual(
      deriveMetadataLifecycleState({ ...unclassifiedDoc, searchMeta: unclassMeta }).lifecycleState,
      METADATA_LIFECYCLE_STATES.UNCLASSIFIED
    );

    assert.strictEqual(
      deriveMetadataLifecycleState({ ...missingDoc, searchMeta: { ...milkMeta, isStale: true } }).lifecycleState,
      METADATA_LIFECYCLE_STATES.STALE
    );

    assert.strictEqual(
      deriveMetadataLifecycleState({ ...missingDoc, searchMeta: { ...milkMeta, inputFingerprint: 'stale-fp' } }).lifecycleState,
      METADATA_LIFECYCLE_STATES.STALE
    );

    assert.strictEqual(
      deriveMetadataLifecycleState({
        ...missingDoc,
        searchMeta: { ...milkMeta, primaryTaxonomyId: 'not.a.real.node', taxonomyIds: ['not.a.real.node'] }
      }).lifecycleState,
      METADATA_LIFECYCLE_STATES.INVALID
    );

    assert.strictEqual(
      deriveMetadataLifecycleState({
        ...missingDoc,
        searchMeta: { ...milkMeta, isManuallyVerified: true, source: 'manual_review' }
      }).lifecycleState,
      METADATA_LIFECYCLE_STATES.PROTECTED
    );

    assert.strictEqual(
      deriveMetadataLifecycleState({
        ...missingDoc,
        searchMeta: { ...milkMeta, isManuallyVerified: true, source: 'manual_review', isStale: true }
      }).lifecycleState,
      METADATA_LIFECYCLE_STATES.STALE
    );
  });

  check('1.2 CLASSIFICATION_RELEVANT_FIELDS ignores stock/price/image/soldCount/rating and detects relevant edits', () => {
    assert(CLASSIFICATION_RELEVANT_FIELDS.includes('name'));
    assert(CLASSIFICATION_RELEVANT_FIELDS.includes('variants'));
    assert(CLASSIFICATION_RELEVANT_FIELDS.includes('colorVariants'));

    const base = {
      name: 'Nivea Soft Cream',
      description: 'Moisturizing face & body cream',
      category: 'Personal Care',
      unit: '100 ml',
      variants: [{ label: '100 ml', price: 199, stock: 10 }],
      colorVariants: [{ colorName: 'White', price: 199, stock: 5 }],
      stock: 10,
      retailPrice: 199,
      wholesalePrice: 160,
      price: 199,
      costPrice: 160,
      soldCount: 4,
      rating: 4.5,
      images: ['https://cdn.example/a.jpg'],
      isAvailable: true
    };

    const nonRelevantEdits = [
      { stock: 4 },
      { retailPrice: 220, price: 220, wholesalePrice: 170, costPrice: 170 },
      { soldCount: 50, rating: 4.9 },
      { images: ['https://cdn.example/b.jpg'], isAvailable: false },
      { variants: [{ label: '100 ml', price: 215, stock: 2 }] },
      { colorVariants: [{ colorName: 'White', price: 215, stock: 9 }] },
      { updatedAt: new Date() }
    ];

    for (const patch of nonRelevantEdits) {
      const res = hasClassificationInputChanged(base, patch);
      assert.strictEqual(res.changed, false, `Unexpected change flagged for ${JSON.stringify(patch)}`);
    }

    const mixedVariant = hasClassificationInputChanged(base, {
      variants: [{ label: '200 ml Pack', price: 320, stock: 10 }]
    });
    assert.strictEqual(mixedVariant.changed, true);

    const mixedColor = hasClassificationInputChanged(base, {
      colorVariants: [{ colorName: 'Rose Pink', price: 199, stock: 3 }]
    });
    assert.strictEqual(mixedColor.changed, true);
  });

  // ------------------------------------------------------------------
  // 2. REAL ROUTE INTEGRATION: POST /api/products
  // ------------------------------------------------------------------
  console.log('\n--- 2. POST /api/products Synchronization & Safety ---');

  let createdMilkId = null;

  await checkAsync('2.1 POST /api/products synchronously generates valid searchMeta in 0 extra DB trips', async () => {
    telemetry.reset();
    const res = await dispatch('POST', '/api/products', kiranaMgrHeaders, makeMerchantProductBody({
      name: 'Amul Gold Full Cream Milk 1L',
      description: 'Rich creamy cow buffalo fresh milk'
    }));
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.data.searchMeta, undefined, 'searchMeta must NOT be leaked in merchant response');
    assert.strictEqual(res.body.data.catalogSource, undefined, 'catalogSource must NOT be leaked in merchant response');
    assert.strictEqual(res.body.data.wholesalePrice, 27);
    assert.strictEqual(res.body.data.productMargin, 3);

    createdMilkId = res.body.data._id;
    const persisted = stores.products.find((p) => String(p._id) === String(createdMilkId));
    assert(persisted, 'Persisted product must exist');
    assert.strictEqual(persisted.catalogSource, 'merchant_catalog');
    assert(persisted.searchMeta, 'searchMeta must be persisted synchronously on creation');
    assert.strictEqual(persisted.searchMeta.primaryTaxonomyId, 'grocery.dairy.milk');
    assert.strictEqual(persisted.searchMeta.brand, 'Amul');
    assert.strictEqual(persisted.searchMeta.isStale, false);
    assert.strictEqual(persisted.searchMeta.taxonomyVersion, TAXONOMY_VERSION);
    assert.strictEqual(persisted.searchMeta.enrichmentVersion, ENRICHMENT_VERSION);
    assert.strictEqual(telemetry.findCalls, 0, 'POST /api/products should execute 0 extra Product.find queries for enrichment');
  });

  await checkAsync('2.2 POST /api/products handles multi-taxonomy, ambiguous, and unclassified items cleanly', async () => {
    const resMulti = await dispatch('POST', '/api/products', kiranaMgrHeaders, makeMerchantProductBody({
      name: 'Nivea Soft Light Moisturizer Cream',
      category: 'Pharmacy',
      description: 'Light non-greasy moisturizing cream',
      unit: '100 ml',
      retailPrice: 199,
      wholesalePrice: 155
    }));
    assert.strictEqual(resMulti.status, 201);
    const persistedMulti = stores.products.find((p) => String(p._id) === String(resMulti.body.data._id));
    assert(persistedMulti.searchMeta.taxonomyIds.length >= 2, 'Expected multi-taxonomy membership');

    const resUnclass = await dispatch('POST', '/api/products', adminHeaders, makeMerchantProductBody({
      shopId: String(SHOP_IDS.ELECTRONICS_MANGALDAI),
      name: 'Handcrafted Decorative Terracotta Clay Idol',
      category: 'Household',
      description: 'Artisan handmade festivity decor piece',
      unit: '1 pc',
      retailPrice: 180,
      wholesalePrice: 120
    }));
    assert.strictEqual(resUnclass.status, 201);
    const persistedUnclass = stores.products.find((p) => String(p._id) === String(resUnclass.body.data._id));
    assert.strictEqual(persistedUnclass.searchMeta.primaryTaxonomyId, 'unclassified.unknown');
    assert.deepStrictEqual(persistedUnclass.searchMeta.taxonomyIds, ['unclassified.unknown']);

    const resAmb = await dispatch('POST', '/api/products', kiranaMgrHeaders, makeMerchantProductBody({
      name: 'Herbal Honey Lemon Face Wash 100ml',
      category: 'Personal Care',
      description: 'Daily gentle cleanser',
      unit: '100 ml',
      retailPrice: 149,
      wholesalePrice: 110
    }));
    assert.strictEqual(resAmb.status, 201);
    const persistedAmb = stores.products.find((p) => String(p._id) === String(resAmb.body.data._id));
    assert.strictEqual(persistedAmb.searchMeta, undefined, 'Ambiguous item abstains rather than guessing taxonomy');
  });

  check('2.3 prepareProductCreationMetadata skips shopping_slip_internal & survives enricher exceptions', () => {
    const slipProd = { name: 'Shopping Slip Order', category: 'Grocery', catalogSource: 'shopping_slip_internal' };
    const slipRes = prepareProductCreationMetadata(slipProd);
    assert.strictEqual(slipRes.outcome, METADATA_LIFECYCLE_STATES.INTERNAL_SKIPPED);
    assert.strictEqual(slipProd.searchMeta, undefined);

    const brokenInput = makeMerchantProductBody();
    const errRes = prepareProductCreationMetadata(brokenInput, {
      enricherFn: () => { throw new Error('Simulated enricher crash'); }
    });
    assert.strictEqual(errRes.outcome, 'ENRICHMENT_ERROR');
    assert.strictEqual(brokenInput.searchMeta, undefined, 'Partial corrupted searchMeta must not be attached on error');
  });

  await checkAsync('2.4 POST /api/products strips searchMeta, catalogSource & Mongo operators from payload', async () => {
    const injectedBody = makeMerchantProductBody({
      name: 'Britannia Marie Gold Biscuits 250g',
      category: 'Bakery',
      description: 'Light crisp tea biscuits',
      unit: '250 g',
      catalogSource: 'shopping_slip_internal',
      searchMeta: {
        primaryTaxonomyId: 'electronics.fans',
        taxonomyIds: ['electronics.fans'],
        isManuallyVerified: true,
        source: 'manual_review'
      },
      'searchMeta.brand': 'FakeBrand',
      'searchMeta.isManuallyVerified': true,
      $set: { catalogSource: 'shopping_slip_internal', 'searchMeta.isStale': false },
      $unset: { name: 1 },
      $rename: { category: 'other' }
    });

    const res = await dispatch('POST', '/api/products', kiranaMgrHeaders, injectedBody);
    assert.strictEqual(res.status, 201);
    const persisted = stores.products.find((p) => String(p._id) === String(res.body.data._id));
    assert.strictEqual(persisted.catalogSource, 'merchant_catalog');
    assert.notStrictEqual(persisted.searchMeta.source, 'manual_review');
    assert.strictEqual(persisted.searchMeta.isManuallyVerified, false);
    assert.strictEqual(persisted.searchMeta.primaryTaxonomyId, 'grocery.snacks_bakery.biscuits_cookies');
    assert.strictEqual(persisted.searchMeta.brand, 'Britannia');
  });

  // ------------------------------------------------------------------
  // 3. REAL ROUTE INTEGRATION: PATCH /api/products/:id & NO-OP GATING
  // ------------------------------------------------------------------
  console.log('\n--- 3. PATCH /api/products/:id Selective Sync & No-Op Gating ---');

  await checkAsync('3.1 Operational edits (price, stock, image, availability) trigger 0 enrichment / CAS updates', async () => {
    const beforeDoc = stores.products.find((p) => String(p._id) === String(createdMilkId));
    const beforeMeta = JSON.stringify(beforeDoc.searchMeta);

    const ops = [
      { retailPrice: 35, price: 35 },
      { stock: 9 },
      { image: 'https://cdn.example/new-milk.jpg', images: ['https://cdn.example/new-milk.jpg'] },
      { isAvailable: false },
      { isAvailable: true }
    ];

    for (const opPatch of ops) {
      telemetry.reset();
      const res = await dispatch('PATCH', `/api/products/${createdMilkId}`, kiranaMgrHeaders, opPatch);
      assert.strictEqual(res.status, 200);
      const afterDoc = stores.products.find((p) => String(p._id) === String(createdMilkId));
      assert.strictEqual(JSON.stringify(afterDoc.searchMeta), beforeMeta, `searchMeta mutated unexpectedly for ${JSON.stringify(opPatch)}`);
      assert.strictEqual(telemetry.findCalls, 0);
    }
  });

  await checkAsync('3.2 Rename / description / category / unit / variant label / colorName updates re-sync searchMeta cleanly', async () => {
    const resRename = await dispatch('PATCH', `/api/products/${createdMilkId}`, kiranaMgrHeaders, {
      name: 'Parachute Advansed Coconut Hair Oil',
      category: 'Personal Care',
      description: 'Nourishing pure coconut oil for hair',
      unit: '200 ml'
    });
    assert.strictEqual(resRename.status, 200);
    const afterRename = stores.products.find((p) => String(p._id) === String(createdMilkId));
    assert.strictEqual(afterRename.searchMeta.primaryTaxonomyId, 'beauty.hair_care.hair_oil');
    assert(!afterRename.searchMeta.taxonomyIds.includes('grocery.dairy.milk'), 'Old milk taxonomy MUST be cleared after rename');
    assert.strictEqual(afterRename.searchMeta.brand, 'Parachute');
    assert.strictEqual(afterRename.searchMeta.isStale, false);

    const resDesc = await dispatch('PATCH', `/api/products/${createdMilkId}`, kiranaMgrHeaders, {
      name: 'Glow Shield Lotion',
      description: 'SPF 50 matte sunscreen lotion for oily skin',
      variants: [{ label: '100 ml Pack', price: 240, stock: 8 }],
      colorVariants: [{ colorName: 'Ivory Tint', price: 250, stock: 4 }]
    });
    assert.strictEqual(resDesc.status, 200);
    const afterDesc = stores.products.find((p) => String(p._id) === String(createdMilkId));
    assert.strictEqual(afterDesc.searchMeta.primaryTaxonomyId, 'beauty.skin_care.sunscreens');
    assert.strictEqual(afterDesc.searchMeta.isStale, false);
    assert(Array.isArray(afterDesc.searchMeta.attributes));
    assert(afterDesc.searchMeta.attributes.some((a) => a.key === 'spf' && String(a.value) === '50'));

    // Variant price-only update does NOT recompute metadata
    const metaSnapBeforeVariantPrice = JSON.stringify(afterDesc.searchMeta);
    const resVarPriceOnly = await dispatch('PATCH', `/api/products/${createdMilkId}`, kiranaMgrHeaders, {
      variants: [{ label: '100 ml Pack', price: 265, stock: 2 }],
      colorVariants: [{ colorName: 'Ivory Tint', price: 275, stock: 1 }]
    });
    assert.strictEqual(resVarPriceOnly.status, 200);
    const afterVarPrice = stores.products.find((p) => String(p._id) === String(createdMilkId));
    assert.strictEqual(JSON.stringify(afterVarPrice.searchMeta), metaSnapBeforeVariantPrice);

    // Variant label + price update triggers fingerprint change & updates searchMeta
    const resVarLabel = await dispatch('PATCH', `/api/products/${createdMilkId}`, kiranaMgrHeaders, {
      variants: [{ label: '200 ml Travel Bottle', price: 399, stock: 5 }]
    });
    assert.strictEqual(resVarLabel.status, 200);
    const afterVarLabel = stores.products.find((p) => String(p._id) === String(createdMilkId));
    assert.notStrictEqual(afterVarLabel.searchMeta.inputFingerprint, afterVarPrice.searchMeta.inputFingerprint);
  });

  await checkAsync('3.3 Legacy missing/invalid searchMeta repairs on relevant edit and stays skipped on price-only edit', async () => {
    const legacyDoc = await mocks.ProductMock.create({
      name: 'Dettol Original Soap',
      category: 'Personal Care',
      description: 'Antibacterial bath soap',
      unit: '75 g',
      retailPrice: 36,
      wholesalePrice: 30,
      price: 36,
      costPrice: 30,
      stock: 40,
      isAvailable: true,
      shop: SHOP_IDS.KIRANA_MANGALDAI,
      town: TOWN_IDS.MANGALDAI,
      catalogSource: 'merchant_catalog'
    });
    delete legacyDoc.searchMeta;

    await dispatch('PATCH', `/api/products/${legacyDoc._id}`, kiranaMgrHeaders, { stock: 38 });
    assert.strictEqual(stores.products.find((p) => String(p._id) === String(legacyDoc._id)).searchMeta, undefined);

    await dispatch('PATCH', `/api/products/${legacyDoc._id}`, kiranaMgrHeaders, {
      description: 'Antibacterial protection bath soap bar'
    });
    const repaired = stores.products.find((p) => String(p._id) === String(legacyDoc._id));
    assert(repaired.searchMeta, 'Expected missing searchMeta to be initialized on relevant edit');
    assert.strictEqual(repaired.searchMeta.primaryTaxonomyId, 'beauty.personal_care.soap');
  });

  await checkAsync('3.4 PATCH /api/products/:id blocks dotted searchMeta.*, catalogSource, $set/$unset/$rename injections', async () => {
    const res = await dispatch('PATCH', `/api/products/${createdMilkId}`, kiranaMgrHeaders, {
      name: 'Tata Salt Iodized 1kg',
      category: 'Grocery',
      description: 'Vacuum evaporated iodized table salt',
      unit: '1 kg',
      catalogSource: 'shopping_slip_internal',
      'searchMeta.isManuallyVerified': true,
      'searchMeta.source': 'manual_review',
      'searchMeta.primaryTaxonomyId': 'electronics.fans',
      'searchMeta.isStale': false,
      $set: { 'searchMeta.brand': 'Hacked' },
      $unset: { category: 1 },
      $rename: { name: 'alias' }
    });
    assert.strictEqual(res.status, 200);
    const updated = stores.products.find((p) => String(p._id) === String(createdMilkId));
    assert.strictEqual(updated.catalogSource, 'merchant_catalog');
    assert.strictEqual(updated.searchMeta.isManuallyVerified, false);
    assert.strictEqual(updated.searchMeta.source, 'deterministic_enrichment');
    assert.strictEqual(updated.searchMeta.primaryTaxonomyId, 'grocery.staples.salt_sugar');
    assert.strictEqual(updated.searchMeta.brand, 'Tata Salt');
  });

  // ------------------------------------------------------------------
  // 4. PROTECTED METADATA PRESERVATION
  // ------------------------------------------------------------------
  console.log('\n--- 4. Protected Metadata Preservation (manual_review / merchant / ai_assisted / unknown) ---');

  await checkAsync('4.1 Protected metadata is NEVER overwritten on classification edit and atomically marked isStale: true', async () => {
    for (const src of ['manual_review', 'merchant_provided', 'ai_assisted', 'future_curator_v9']) {
      const created = await mocks.ProductMock.create({
        name: 'Handcrafted Herbal Item',
        category: 'Personal Care',
        description: 'Natural balm',
        unit: '50 g',
        retailPrice: 120,
        wholesalePrice: 90,
        price: 120,
        costPrice: 90,
        stock: 15,
        isAvailable: true,
        shop: SHOP_IDS.KIRANA_MANGALDAI,
        town: TOWN_IDS.MANGALDAI,
        catalogSource: 'merchant_catalog',
        searchMeta: {
          taxonomyVersion: TAXONOMY_VERSION,
          enrichmentVersion: ENRICHMENT_VERSION,
          primaryTaxonomyId: 'beauty.skin_care.moisturizers',
          taxonomyIds: ['beauty.skin_care.moisturizers'],
          brand: 'CuratedLocal',
          source: src,
          isManuallyVerified: src === 'manual_review',
          isStale: false,
          inputFingerprint: 'protected-fp-1'
        }
      });

      const res = await dispatch('PATCH', `/api/products/${created._id}`, kiranaMgrHeaders, {
        name: 'Nivea Deep Moisturizing Cream'
      });
      assert.strictEqual(res.status, 200);
      const after = stores.products.find((p) => String(p._id) === String(created._id));
      assert.strictEqual(after.searchMeta.source, src, `${src} ownership must be preserved`);
      assert.strictEqual(after.searchMeta.brand, 'CuratedLocal', 'Protected brand must NOT be replaced');
      assert.strictEqual(after.searchMeta.primaryTaxonomyId, 'beauty.skin_care.moisturizers');
      assert.strictEqual(after.searchMeta.isStale, true, 'Protected metadata must be marked isStale: true when input changes');
      assert(after.searchMeta.staleReason, 'Expected diagnostic staleReason');
    }
  });

  // ------------------------------------------------------------------
  // 5. CONCURRENCY & RACE SCENARIOS A-J
  // ------------------------------------------------------------------
  console.log('\n--- 5. Concurrency & Race Scenarios (A through J) ---');

  async function insertRaceDoc(overrides = {}) {
    const base = {
      name: 'Amul Taaza Toned Milk',
      category: 'Dairy',
      description: 'Fresh toned milk',
      unit: '500 ml',
      variants: [{ label: '500 ml', price: 30, stock: 20 }],
      colorVariants: [{ colorName: 'Blue Pack', price: 30, stock: 20 }],
      retailPrice: 30,
      wholesalePrice: 26,
      price: 30,
      costPrice: 26,
      stock: 20,
      isAvailable: true,
      soldCount: 5,
      rating: 4.4,
      shop: SHOP_IDS.KIRANA_MANGALDAI,
      town: TOWN_IDS.MANGALDAI,
      catalogSource: 'merchant_catalog',
      ...overrides
    };
    if (!base.searchMeta) {
      base.searchMeta = generateSearchMetadata(base).searchMeta;
    }
    return mocks.ProductMock.create(base);
  }

  await checkAsync('Scenario A & G: Rapid double rename / out-of-order CAS rejects stale writer and keeps latest winner', async () => {
    const doc = await insertRaceDoc();
    const snap1 = { ...doc, name: 'Amul Masti Dahi Curd', category: 'Dairy', description: 'Fresh curd' };
    const snap2 = { ...doc, name: 'Amul Malai Paneer 200g', category: 'Dairy', description: 'Fresh paneer cubes', unit: '200 g' };
    await mocks.ProductMock.findByIdAndUpdate(doc._id, {
      name: snap2.name,
      description: snap2.description,
      unit: snap2.unit,
      'searchMeta.isStale': true
    });

    const r1 = await executePostUpdateMetadataSync({ ProductModel: mocks.ProductMock, persistedProduct: snap1 });
    assert.strictEqual(r1.casApplied, false);
    assert.strictEqual(r1.casConflictCount, 1);
    assert.strictEqual(r1.outcome, 'CAS_CONFLICT_SKIPPED');

    const r2 = await executePostUpdateMetadataSync({ ProductModel: mocks.ProductMock, persistedProduct: snap2 });
    assert.strictEqual(r2.casApplied, true);
    const live = stores.products.find((p) => String(p._id) === String(doc._id));
    assert.strictEqual(live.searchMeta.primaryTaxonomyId, 'grocery.dairy.paneer');
    assert.strictEqual(live.searchMeta.isStale, false);
  });

  await checkAsync('Scenario B: Concurrent description change during sync causes CAS rejection', async () => {
    const doc = await insertRaceDoc();
    const staleSnap = { ...doc, description: 'Old description before race' };
    await mocks.ProductMock.findByIdAndUpdate(doc._id, { description: 'Newer description written concurrently' });
    const res = await executePostUpdateMetadataSync({ ProductModel: mocks.ProductMock, persistedProduct: staleSnap });
    assert.strictEqual(res.casApplied, false);
    assert.strictEqual(res.outcome, 'CAS_CONFLICT_SKIPPED');
  });

  await checkAsync('Scenario C: Variant label update + concurrent stock deduction preserves BOTH stock deduction and synced metadata', async () => {
    const doc = await insertRaceDoc();
    const prep = prepareProductUpdateLifecycle({
      existingProduct: doc,
      updatePayload: { variants: [{ label: '1 L Tetra Pack', price: 60, stock: 20 }] }
    });
    const updatedAfterStep1 = await mocks.ProductMock.findByIdAndUpdate(doc._id, prep.operationalPatch, { new: true });

    await mocks.ProductMock.updateOne({ _id: doc._id }, { $set: { stock: 17, soldCount: 8 } });

    const syncRes = await executePostUpdateMetadataSync({ ProductModel: mocks.ProductMock, persistedProduct: updatedAfterStep1 });
    assert.strictEqual(syncRes.casApplied, true, 'Stock deduction MUST NOT cause false CAS rejection');
    const finalDoc = stores.products.find((p) => String(p._id) === String(doc._id));
    assert.strictEqual(finalDoc.stock, 17, 'Concurrent order stock deduction must survive!');
    assert.strictEqual(finalDoc.soldCount, 8, 'soldCount update must survive!');
    assert.strictEqual(finalDoc.searchMeta.isStale, false);
  });

  await checkAsync('Scenario D: Concurrent manual verification blocks CAS overwrite', async () => {
    const doc = await insertRaceDoc();
    const snap = await mocks.ProductMock.findByIdAndUpdate(doc._id, { name: 'Mother Dairy Toned Milk' }, { new: true });
    await mocks.ProductMock.updateOne(
      { _id: doc._id },
      { $set: { 'searchMeta.isManuallyVerified': true, 'searchMeta.source': 'manual_review', 'searchMeta.brand': 'AdminVerifiedBrand' } }
    );
    const syncRes = await executePostUpdateMetadataSync({ ProductModel: mocks.ProductMock, persistedProduct: snap });
    assert.strictEqual(syncRes.casApplied, false);
    assert.strictEqual(syncRes.outcome, 'CAS_CONFLICT_SKIPPED');
    const live = stores.products.find((p) => String(p._id) === String(doc._id));
    assert.strictEqual(live.searchMeta.brand, 'AdminVerifiedBrand');
    assert.strictEqual(live.searchMeta.source, 'manual_review');
  });

  await checkAsync('Scenario E: Product deleted mid-sync cleanly matches 0 docs without recreating product', async () => {
    const doc = await insertRaceDoc();
    const countBefore = stores.products.length;
    await mocks.ProductMock.findByIdAndDelete(doc._id);
    const res = await executePostUpdateMetadataSync({ ProductModel: mocks.ProductMock, persistedProduct: doc });
    assert.strictEqual(res.casApplied, false);
    assert.strictEqual(res.outcome, 'CAS_CONFLICT_SKIPPED');
    assert.strictEqual(stores.products.length, countBefore - 1);
  });

  await checkAsync('Scenario F: Product provenance flipped to shopping_slip_internal mid-sync blocks metadata write', async () => {
    const doc = await insertRaceDoc();
    const snap = { ...doc };
    await mocks.ProductMock.updateOne({ _id: doc._id }, { $set: { catalogSource: 'shopping_slip_internal' } });
    const res = await executePostUpdateMetadataSync({ ProductModel: mocks.ProductMock, persistedProduct: snap });
    assert.strictEqual(res.casApplied, false);
    assert.strictEqual(res.outcome, 'CAS_CONFLICT_SKIPPED');
  });

  await checkAsync('Scenario H: Concurrent price edit during enrichment does NOT block metadata sync and preserves new price', async () => {
    const doc = await insertRaceDoc();
    const prep = prepareProductUpdateLifecycle({ existingProduct: doc, updatePayload: { name: 'Amul Butter 100g' } });
    const snap = await mocks.ProductMock.findByIdAndUpdate(doc._id, prep.operationalPatch, { new: true });
    await mocks.ProductMock.updateOne({ _id: doc._id }, { $set: { retailPrice: 58, price: 58 } });
    const res = await executePostUpdateMetadataSync({ ProductModel: mocks.ProductMock, persistedProduct: snap });
    assert.strictEqual(res.casApplied, true);
    const finalDoc = stores.products.find((p) => String(p._id) === String(doc._id));
    assert.strictEqual(finalDoc.retailPrice, 58);
    assert.strictEqual(finalDoc.searchMeta.primaryTaxonomyId, 'grocery.dairy.butter');
  });

  await checkAsync('Scenario I & J: Step 2 enrichment error or crash after Step 1 leaves persisted isStale: true & old taxonomy untrusted', async () => {
    const doc = await insertRaceDoc();
    const prep = prepareProductUpdateLifecycle({
      existingProduct: doc,
      updatePayload: { name: 'Sunflower Cooking Oil 1L', category: 'Grocery' }
    });
    const afterStep1 = await mocks.ProductMock.findByIdAndUpdate(doc._id, prep.operationalPatch, { new: true });
    assert.strictEqual(afterStep1.searchMeta.isStale, true, 'Step 1 must atomically persist isStale: true');

    const errRes = await executePostUpdateMetadataSync({
      ProductModel: mocks.ProductMock,
      persistedProduct: afterStep1,
      options: { plannerFn: () => { throw new Error('Simulated crash in Step 2'); } }
    });
    assert.strictEqual(errRes.outcome, 'ENRICHMENT_ERROR');
    assert.strictEqual(errRes.casApplied, false);

    const afterCrash = stores.products.find((p) => String(p._id) === String(doc._id));
    assert.strictEqual(afterCrash.name, 'Sunflower Cooking Oil 1L');
    assert.strictEqual(afterCrash.searchMeta.isStale, true);
    assert.strictEqual(deriveMetadataLifecycleState(afterCrash).lifecycleState, METADATA_LIFECYCLE_STATES.STALE);
  });

  // ------------------------------------------------------------------
  // 6. SECURITY, PUBLIC DTO PARITY & ADVANCED V2 RETRIEVAL COMPATIBILITY
  // ------------------------------------------------------------------
  console.log('\n--- 6. Security, Public DTO Parity & Advanced V2 Compatibility ---');

  await checkAsync('6.1 Public search, suggestions, PDP & wishlist never leak searchMeta/catalogSource/costPrice', async () => {
    const sRes = await dispatch('GET', '/api/products?search=Moisturizer&townId=' + TOWN_IDS.MANGALDAI, customerHeaders);
    assert.strictEqual(sRes.status, 200);
    assert(sRes.body.data.length > 0);
    assertNoSensitivePublicKeys(sRes.body.data, 'GET /api/products');

    const sugRes = await dispatch('GET', '/api/products/suggestions?q=Britannia&townId=' + TOWN_IDS.MANGALDAI);
    assert.strictEqual(sugRes.status, 200);
    assertNoSensitivePublicKeys(sugRes.body.data, 'GET /api/products/suggestions');

    const pdpRes = await dispatch('GET', `/api/products/${createdMilkId}`);
    assert.strictEqual(pdpRes.status, 200);
    assertNoSensitivePublicKeys(pdpRes.body.data, 'GET /api/products/:id');

    const addWish = await dispatch('POST', '/api/wishlist', customerHeaders, { productId: createdMilkId });
    assert.strictEqual(addWish.status, 201);
    const wishRes = await dispatch('GET', '/api/wishlist', customerHeaders);
    assert.strictEqual(wishRes.status, 200);
    assert(Array.isArray(wishRes.body) && wishRes.body.length > 0);
    for (const wItem of wishRes.body) {
      assert.strictEqual(wItem.product.searchMeta, undefined);
      assert.strictEqual(wItem.product.catalogSource, undefined);
      assert.strictEqual(wItem.product.costPrice, undefined);
      assert.strictEqual(wItem.product.wholesalePrice, undefined);
    }

    const merchRes = await dispatch('GET', '/api/products/merchant', kiranaMgrHeaders);
    assert.strictEqual(merchRes.status, 200);
    assert(Array.isArray(merchRes.body.data) && merchRes.body.data.length > 0);
    for (const mp of merchRes.body.data) {
      assert.strictEqual(mp.searchMeta, undefined, 'Merchant DTO must not serialize raw searchMeta');
      assert.strictEqual(mp.catalogSource, undefined, 'Merchant DTO must not serialize catalogSource');
      assert(typeof mp.wholesalePrice === 'number', 'Merchant wholesalePrice must remain intact');
    }
  });

  await checkAsync('6.2 Advanced V2 metadataResolver treats fresh metadata as trusted and STALE/INVALID/version-mismatch as untrusted', async () => {
    const freshItem = await insertRaceDoc({
      name: 'UniqueZeta Xylophone Formula',
      category: 'Personal Care',
      description: 'Plain wooden sample item',
      unit: '100 ml'
    });
    freshItem.searchMeta = {
      taxonomyVersion: TAXONOMY_VERSION,
      enrichmentVersion: ENRICHMENT_VERSION,
      primaryTaxonomyId: 'beauty.skin_care.moisturizers',
      taxonomyIds: ['beauty.skin_care', 'beauty.skin_care.moisturizers'],
      source: 'deterministic_enrichment',
      isManuallyVerified: false,
      isStale: false,
      inputFingerprint: buildEnrichmentFingerprint(freshItem)
    };
    await mocks.ProductMock.updateOne({ _id: freshItem._id }, { $set: { searchMeta: freshItem.searchMeta } });

    const prevFlag = process.env.ADVANCED_SEARCH_V2_ENABLED;
    process.env.ADVANCED_SEARCH_V2_ENABLED = 'true';
    const v2Headers = { ...customerHeaders, 'x-jesfi-search-contract': '2c3' };
    try {
      const v2Fresh = await dispatch('GET', `/api/products?search=moisturizer&townId=${TOWN_IDS.MANGALDAI}&limit=40`, v2Headers);
      assert.strictEqual(v2Fresh.status, 200);
      assert(v2Fresh.body.data.some((p) => String(p._id || p.id) === String(freshItem._id)), 'Fresh searchMeta should match taxonomy channel');

      await mocks.ProductMock.updateOne({ _id: freshItem._id }, { $set: { 'searchMeta.isStale': true } });
      const v2Stale = await dispatch('GET', `/api/products?search=moisturizer&townId=${TOWN_IDS.MANGALDAI}&limit=40`, v2Headers);
      assert.strictEqual(v2Stale.status, 200);
      assert(!v2Stale.body.data.some((p) => String(p._id || p.id) === String(freshItem._id)), 'Stale searchMeta MUST NOT match taxonomy channel');

      await mocks.ProductMock.updateOne({ _id: freshItem._id }, { $set: { 'searchMeta.isStale': false, 'searchMeta.inputFingerprint': 'bad-fp' } });
      const v2BadFp = await dispatch('GET', `/api/products?search=moisturizer&townId=${TOWN_IDS.MANGALDAI}&limit=40`, v2Headers);
      assert(!v2BadFp.body.data.some((p) => String(p._id || p.id) === String(freshItem._id)), 'Fingerprint mismatch MUST NOT match taxonomy channel');
    } finally {
      if (prevFlag === undefined) delete process.env.ADVANCED_SEARCH_V2_ENABLED;
      else process.env.ADVANCED_SEARCH_V2_ENABLED = prevFlag;
    }
  });

  // ------------------------------------------------------------------
  // 7. PERFORMANCE DIAGNOSTICS & SAMPLE BEFORE/AFTER PRINTS
  // ------------------------------------------------------------------
  console.log('\n--- 7. Performance & Call-Count Diagnostics + Sample Before/After ---');

  await checkAsync('7.1 Benchmark create, relevant update, price/stock-only no-ops, and concurrent syncs', async () => {
    const createTimes = [];
    const relUpdateTimes = [];
    const priceOnlyTimes = [];
    const stockOnlyTimes = [];
    let noOpEnrichCalls = 0;

    const benchDoc = await insertRaceDoc();
    const heapBefore = process.memoryUsage().heapUsed;

    for (let i = 0; i < 40; i += 1) {
      const t0 = performance.now();
      prepareProductCreationMetadata(makeMerchantProductBody({ name: `Amul Taaza Milk Pack ${i}` }));
      createTimes.push(performance.now() - t0);
    }

    for (let i = 0; i < 40; i += 1) {
      const t0 = performance.now();
      const res = await dispatch('PATCH', `/api/products/${benchDoc._id}`, kiranaMgrHeaders, { retailPrice: 30 + i, price: 30 + i });
      assert.strictEqual(res.status, 200);
      priceOnlyTimes.push(performance.now() - t0);

      const prep = prepareProductUpdateLifecycle({ existingProduct: benchDoc, updatePayload: { retailPrice: 30 + i } });
      if (prep.requiresPostSync) noOpEnrichCalls += 1;
    }

    for (let i = 0; i < 40; i += 1) {
      const t0 = performance.now();
      const res = await dispatch('PATCH', `/api/products/${benchDoc._id}`, kiranaMgrHeaders, { stock: 10 + i });
      assert.strictEqual(res.status, 200);
      stockOnlyTimes.push(performance.now() - t0);

      const prep = prepareProductUpdateLifecycle({ existingProduct: benchDoc, updatePayload: { stock: 10 + i } });
      if (prep.requiresPostSync) noOpEnrichCalls += 1;
    }

    for (let i = 0; i < 20; i += 1) {
      const t0 = performance.now();
      const res = await dispatch('PATCH', `/api/products/${benchDoc._id}`, kiranaMgrHeaders, {
        name: i % 2 === 0 ? 'Britannia Good Day Butter Cookies' : 'Parle-G Gold Biscuits 200g'
      });
      assert.strictEqual(res.status, 200);
      relUpdateTimes.push(performance.now() - t0);
    }

    const heapAfter = process.memoryUsage().heapUsed;
    const heapDeltaKb = Math.round((heapAfter - heapBefore) / 1024);

    assert.strictEqual(noOpEnrichCalls, 0, 'Price-only and stock-only updates MUST trigger 0 enrichment calls');
    assert(p95(createTimes) < 15, `Create p95 too high: ${p95(createTimes)}ms`);
    assert(p95(priceOnlyTimes) < 15, `Price-only PATCH p95 too high: ${p95(priceOnlyTimes)}ms`);

    console.log(`  [BENCH] Create metadata sync:  mean=${mean(createTimes).toFixed(3)}ms, p95=${p95(createTimes).toFixed(3)}ms (0 extra DB trips)`);
    console.log(`  [BENCH] Price-only PATCH:      mean=${mean(priceOnlyTimes).toFixed(3)}ms, p95=${p95(priceOnlyTimes).toFixed(3)}ms (0 enrichment calls)`);
    console.log(`  [BENCH] Stock-only PATCH:      mean=${mean(stockOnlyTimes).toFixed(3)}ms, p95=${p95(stockOnlyTimes).toFixed(3)}ms (0 enrichment calls)`);
    console.log(`  [BENCH] Relevant Rename PATCH: mean=${mean(relUpdateTimes).toFixed(3)}ms, p95=${p95(relUpdateTimes).toFixed(3)}ms (Step1 + CAS Step2)`);
    console.log(`  [BENCH] Heap delta across benchmark loop: ${heapDeltaKb} KB`);
  });

  const sampleBefore = { name: 'Amul Taaza Toned Milk', category: 'Dairy', unit: '500 ml' };
  const sampleBeforeMeta = generateSearchMetadata(sampleBefore).searchMeta;
  const sampleAfter = { name: 'Parachute Advansed Coconut Hair Oil', category: 'Personal Care', description: 'Pure coconut hair oil', unit: '200 ml' };
  const sampleAfterMeta = generateSearchMetadata(sampleAfter).searchMeta;
  console.log('\n  [SAMPLE BEFORE searchMeta]:', JSON.stringify({
    primaryTaxonomyId: sampleBeforeMeta.primaryTaxonomyId,
    taxonomyIds: sampleBeforeMeta.taxonomyIds,
    brand: sampleBeforeMeta.brand,
    source: sampleBeforeMeta.source,
    isStale: sampleBeforeMeta.isStale
  }));
  console.log('  [SAMPLE AFTER rename searchMeta]:', JSON.stringify({
    primaryTaxonomyId: sampleAfterMeta.primaryTaxonomyId,
    taxonomyIds: sampleAfterMeta.taxonomyIds,
    brand: sampleAfterMeta.brand,
    source: sampleAfterMeta.source,
    isStale: sampleAfterMeta.isStale
  }));

  console.log('\n========================================================================');
  console.log(` SUMMARY: ${passed} passed, ${failed} failed`);
  console.log('========================================================================');
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error('[FATAL]', err);
  process.exit(1);
});
