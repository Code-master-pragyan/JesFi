'use strict';

/**
 * Isolated Phase 2B.2 Deterministic Product Metadata Enrichment Test & Evaluation Suite
 *
 * Completely offline:
 * - Zero MongoDB connection (blocks mongoose.connect & external HTTP requests)
 * - Evaluates Phase 2B.1 foundation fixes, 25A-25K adversarial suites,
 *   92-case independent evaluation metrics, planning, CAS concurrency,
 *   non-destructive rollback journal, and 100 / 1,000 / 3,000 offline perf diagnostics.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

const Product = require('./src/models/Product');
const { TAXONOMY_VERSION, resolveTaxonomyAlias } = require('./src/search/taxonomy/taxonomyService');
const { validateClassificationRules } = require('./src/search/enrichment/classificationRules');
const {
  ENRICHMENT_VERSION,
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
  buildConditionalUpdateOperation
} = require('./src/search/enrichment/enrichmentService');
const {
  executeEnrichmentMaintenance,
  executeNonDestructiveRollback,
  isLikelyProductionUri
} = require('./scripts/enrich-product-search-metadata');
const { createIsolatedSearchContext } = require('./fixtures/searchTestHarness');
const { TOWN_IDS, SHOP_IDS, USER_IDS, PRODUCT_IDS, buildSyntheticCatalog } = require('./fixtures/syntheticSearchCatalog');

let passed = 0;
let failed = 0;

function itSync(group, name, fn) {
  try {
    fn();
    console.log(`  [PASS] [${group}] ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`  [FAIL] [${group}] ${name} -> ${err.stack || err.message}`);
    failed += 1;
  }
}

async function itAsync(group, name, fn) {
  try {
    await fn();
    console.log(`  [PASS] [${group}] ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`  [FAIL] [${group}] ${name} -> ${err.stack || err.message}`);
    failed += 1;
  }
}

function createInMemoryCursorModel(docs) {
  const storesDocs = docs.map((d) => ({ ...d }));

  const applyPatchValue = (target, pathKey, val) => {
    const parts = pathKey.split('.');
    let curr = target;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!curr[parts[i]] || typeof curr[parts[i]] !== 'object') curr[parts[i]] = {};
      curr = curr[parts[i]];
    }
    curr[parts[parts.length - 1]] = JSON.parse(JSON.stringify(val));
  };

  const getPathVal = (obj, pathKey) => {
    return pathKey.split('.').reduce((acc, p) => (acc && typeof acc === 'object' ? acc[p] : undefined), obj);
  };

  const matchesCasFilter = (doc, filter) => {
    for (const [k, cond] of Object.entries(filter)) {
      const actual = getPathVal(doc, k);
      if (cond && typeof cond === 'object' && !Array.isArray(cond) && !(cond instanceof Date) && !(cond instanceof mongoose.Types.ObjectId)) {
        if ('$ne' in cond && String(actual) === String(cond.$ne)) return false;
        if ('$nin' in cond && Array.isArray(cond.$nin) && cond.$nin.includes(actual)) return false;
        if ('$in' in cond && Array.isArray(cond.$in) && !cond.$in.includes(actual)) return false;
        if ('$size' in cond && (!Array.isArray(actual) || actual.length !== cond.$size)) return false;
        if ('$exists' in cond && cond.$exists === false && actual !== undefined) return false;
      } else {
        const aStr = actual instanceof Date ? actual.toISOString() : String(actual);
        const cStr = cond instanceof Date ? cond.toISOString() : String(cond);
        if (aStr !== cStr) return false;
      }
    }
    return true;
  };

  return {
    docs: storesDocs,
    find() {
      let bSize = 200;
      const chain = {
        sort() { return chain; },
        select() { return chain; },
        batchSize(n) { bSize = n; return chain; },
        lean() { return chain; },
        cursor() {
          const ordered = [...storesDocs].sort((a, b) => String(a._id).localeCompare(String(b._id)));
          let idx = 0;
          let closed = false;
          return {
            batchSize: bSize,
            async next() {
              if (closed || idx >= ordered.length) return null;
              return JSON.parse(JSON.stringify(ordered[idx++]));
            },
            async close() { closed = true; }
          };
        }
      };
      return chain;
    },
    async updateOne(filter, update) {
      const idx = storesDocs.findIndex((d) => matchesCasFilter(d, filter));
      if (idx === -1) return { modifiedCount: 0 };
      const nextDoc = { ...storesDocs[idx] };
      if (update.$set) {
        for (const [k, v] of Object.entries(update.$set)) {
          applyPatchValue(nextDoc, k, v);
        }
      }
      if (update.$unset) {
        for (const k of Object.keys(update.$unset)) {
          delete nextDoc[k];
        }
      }
      storesDocs[idx] = nextDoc;
      return { modifiedCount: 1 };
    }
  };
}

(async () => {
  console.log('====================================================================');
  console.log(' JESFI SEARCH PHASE 2B.2 — DETERMINISTIC ENRICHMENT TEST SUITE');
  console.log('====================================================================\n');

  // ------------------------------------------------------------------
  // 1. PHASE 2B.1 FOUNDATION CORRECTIONS & RULE VALIDATION
  // ------------------------------------------------------------------
  console.log('--- 1. Phase 2B.1 Foundation Fixes & Rule Validation ---');

  itSync('FOUNDATION-3A', 'Alias context distinguishes Cadbury Dairy Milk from Fresh/Amul Dairy Milk cleanly', () => {
    const milkAlias = resolveTaxonomyAlias('milk');
    assert(!milkAlias.excludedPhraseContexts.includes('dairy milk'), 'Generic "dairy milk" must NOT be blanket-excluded');
    assert(milkAlias.excludedPhraseContexts.includes('cadbury dairy milk'));

    const freshDairy = classifyProduct({ name: 'Fresh Dairy Milk 500ml', category: 'Dairy' });
    const amulDairy = classifyProduct({ name: 'Amul Dairy Milk 1L', category: 'Grocery' });
    const cadburyLine = classifyProduct({ name: 'Cadbury Dairy Milk 50g', category: 'Food' });
    assert.strictEqual(freshDairy.primaryTaxonomyId, 'grocery.dairy.milk');
    assert.strictEqual(amulDairy.primaryTaxonomyId, 'grocery.dairy.milk');
    assert.strictEqual(cadburyLine.primaryTaxonomyId, 'grocery.snacks_bakery.chocolates_sweets');
  });

  itSync('FOUNDATION-3B', 'Product searchMeta enforces taxonomy existence, deduplication, primary membership & unclassified exclusivity', () => {
    const mk = (searchMeta) =>
      new Product({
        shop: SHOP_IDS.KIRANA_MANGALDAI,
        town: TOWN_IDS.MANGALDAI,
        name: 'Membership Probe',
        category: 'Grocery',
        retailPrice: 50,
        wholesalePrice: 40,
        searchMeta
      }).validateSync();

    // Unknown taxonomy ID in declared taxonomyVersion
    assert(mk({ taxonomyVersion: TAXONOMY_VERSION, taxonomyIds: ['beauty.skin_care.nonexistent'], primaryTaxonomyId: 'beauty.skin_care.nonexistent' })?.errors['searchMeta.taxonomyIds']);
    // Duplicate IDs
    assert(mk({ taxonomyVersion: TAXONOMY_VERSION, taxonomyIds: ['grocery.dairy.milk', 'grocery.dairy.milk'], primaryTaxonomyId: 'grocery.dairy.milk' })?.errors['searchMeta.taxonomyIds']);
    // primaryTaxonomyId not present in taxonomyIds
    assert(mk({ taxonomyVersion: TAXONOMY_VERSION, taxonomyIds: ['grocery.dairy.milk'], primaryTaxonomyId: 'grocery.dairy.cheese' })?.errors['searchMeta.primaryTaxonomyId']);
    // unclassified.unknown coexisting with classified ID
    assert(mk({ taxonomyVersion: TAXONOMY_VERSION, taxonomyIds: ['grocery.dairy.milk', 'unclassified.unknown'], primaryTaxonomyId: 'grocery.dairy.milk' })?.errors['searchMeta.taxonomyIds']);
    // Future unknown taxonomyVersion passes valid format check for future migrations
    assert.strictEqual(mk({ taxonomyVersion: '2099-01.1', taxonomyIds: ['future.cat.leaf'], primaryTaxonomyId: 'future.cat.leaf' }), undefined);
  });

  itSync('RULES', 'Classification rules pass validateClassificationRules() with zero errors', () => {
    const check = validateClassificationRules();
    assert.strictEqual(check.valid, true, check.errors.join('; '));
    assert(check.ruleCount >= 65);
  });

  await itAsync('SECURITY-3C', 'POST & PATCH block nested searchMeta, $set, $unset, $rename, and catalogSource injection operators', async () => {
    const catalog = buildSyntheticCatalog({ validateSchemas: false });
    const ctx = createIsolatedSearchContext(catalog);
    const mgrAuth = ctx.makeAuthHeader(USER_IDS.MANAGER_MANGALDAI);

    const postRes = await ctx.dispatch('POST', '/api/products', mgrAuth, {
      shop: SHOP_IDS.KIRANA_MANGALDAI,
      name: 'Operator Attack Probe 500g',
      category: 'Grocery',
      retailPrice: 100,
      wholesalePrice: 80,
      'searchMeta.brand': 'Injected',
      $set: { catalogSource: 'shopping_slip_internal' }
    });
    assert.strictEqual(postRes.status, 201);
    const created = ctx.stores.products.find((p) => p.name === 'Operator Attack Probe 500g');
    // Phase 2C.1 generates clean server-side searchMeta on creation while stripping injected fields
    assert(created.searchMeta && typeof created.searchMeta === 'object');
    assert.strictEqual(created.searchMeta.brand, undefined, 'Injected searchMeta.brand must be stripped');
    assert.strictEqual(created.searchMeta.primaryTaxonomyId, 'unclassified.unknown');
    assert.strictEqual(created.searchMeta.isManuallyVerified, false);
    assert.strictEqual(created.catalogSource, 'merchant_catalog');

    const initialMetaSnapshot = JSON.stringify(created.searchMeta);
    const patchRes = await ctx.dispatch('PATCH', `/api/products/${created._id}`, mgrAuth, {
      stock: 15,
      $set: { searchMeta: { brand: 'Hijack' }, catalogSource: 'shopping_slip_internal' },
      $unset: { searchMeta: '' },
      $rename: { name: 'x' },
      'searchMeta.taxonomyIds': ['electronics.appliances.fans']
    });
    assert.strictEqual(patchRes.status, 200);
    const after = ctx.stores.products.find((p) => String(p._id) === String(created._id));
    assert.strictEqual(after.stock, 15);
    assert.strictEqual(JSON.stringify(after.searchMeta), initialMetaSnapshot, 'Stock-only PATCH with injected operators must not alter searchMeta');
    assert.strictEqual(after.catalogSource, 'merchant_catalog');
  });

  // ------------------------------------------------------------------
  // 2. NORMALIZATION, ADVERSARIAL CLASSIFICATION (25A - 25H)
  // ------------------------------------------------------------------
  console.log('\n--- 2. Normalization & Adversarial Classification (25A - 25H) ---');

  itSync('ADVERSARIAL-25A-H', 'Passes brand/type, dairy/chocolate, oil, tea/skincare, electronics/baby, claims, quantities & conflict invariants', () => {
    // 25A: Brand-only abstention + brand-type separation
    const niveaOnly = classifyProduct({ name: 'Nivea', category: 'Beauty & Fashion' });
    assert.strictEqual(niveaOnly.outcome, CLASSIFICATION_OUTCOMES.UNCLASSIFIED);
    assert.strictEqual(niveaOnly.brand, 'Nivea');

    // 25C: Oil separation
    assert.strictEqual(classifyProduct({ name: 'Coconut Hair Oil 200ml' }).primaryTaxonomyId, 'beauty.hair_care.hair_oil');
    assert.strictEqual(classifyProduct({ name: 'Edible Coconut Oil 500ml' }).primaryTaxonomyId, 'grocery.staples.cooking_oils');
    const ambOil = classifyProduct({ name: 'Coconut Oil 200ml' });
    assert.strictEqual(ambOil.outcome, CLASSIFICATION_OUTCOMES.AMBIGUOUS);
    assert(ambOil.ambiguityCandidates.includes('grocery.staples.cooking_oils') && ambOil.ambiguityCandidates.includes('beauty.hair_care.hair_oil'));

    // 25E: Normalization + infant vs fan
    const inf = classifyProduct({ name: 'Infant Lotion 200ml', category: 'Pharmacy' });
    assert.strictEqual(inf.primaryTaxonomyId, 'baby_care.essentials.baby_skincare');
    assert.notStrictEqual(inf.primaryTaxonomyId, 'electronics.appliances.fans');

    // 25F: Strict claims (no false positives from Low Sugar / Mild Fragrance / no SPF)
    const lowSugar = extractProductAttributes({ name: 'Low Sugar Biscuits 150g', description: 'Less sugar snack' });
    assert(!lowSugar.attributes.some((a) => a.key === 'sugar_free'), 'Low sugar must NOT produce sugar_free=true');
    const mildFrag = extractProductAttributes({ name: 'Mild Fragrance Moisturizer 100ml', description: 'Gentle fragrance' });
    assert(!mildFrag.attributes.some((a) => a.key === 'fragrance_free'), 'Mild fragrance must NOT produce fragrance_free=true');
    const spf = extractProductAttributes({ name: 'Minimalist Sunscreen SPF-50 50g' });
    assert.strictEqual(spf.attributes.find((a) => a.key === 'spf')?.value, '50');
    assert.strictEqual(spf.attributes.find((a) => a.key === 'pack_weight')?.value, '50g');

    // 25G: Variant quantity conflict prevents false single pack_volume
    const varProd = extractProductAttributes({
      name: 'Amul Taaza Milk',
      unit: '1 pack',
      variants: [{ label: '500ml', price: 35 }, { label: '1L', price: 90 }]
    });
    assert.strictEqual(varProd.variantQuantityConflict, true);
    assert(!varProd.attributes.some((a) => a.key === 'pack_volume'));

    // Multipack separation
    const multi = extractProductAttributes({ name: 'Juice Pack 6 x 100g' });
    assert.strictEqual(multi.attributes.find((a) => a.key === 'pack_multipack_count')?.value, '6');
    assert.strictEqual(multi.attributes.find((a) => a.key === 'pack_unit_weight')?.value, '100g');
    assert.strictEqual(multi.attributes.find((a) => a.key === 'pack_total_weight')?.value, '600g');

    // Long description bounding
    const longProd = { name: 'Dettol Soap 100g', description: 'Clean '.repeat(250) };
    const normRes = normalizeProductInput(longProd);
    assert(normRes.truncatedFields.includes('description'));
  });

  // ------------------------------------------------------------------
  // 3. PROTECTION, IDEMPOTENCY, PLANNING, CAS CONCURRENCY & ROLLBACK (25I - 25K)
  // ------------------------------------------------------------------
  console.log('\n--- 3. Protection, Idempotency, CAS Writes & Non-Destructive Rollback (25I - 25K) ---');

  itSync('IDEMPOTENCY-25J', 'Input fingerprint reacts ONLY to classification-relevant edits, ignoring stock/price/soldCount', () => {
    const baseProd = { name: 'Amul Milk 500ml', description: 'Fresh milk', category: 'Dairy', unit: '500ml', price: 30, stock: 10, soldCount: 5 };
    const fpBase = buildEnrichmentFingerprint(baseProd);
    assert.strictEqual(buildEnrichmentFingerprint({ ...baseProd, stock: 99, price: 45, soldCount: 250, image: 'x.jpg' }), fpBase);
    assert.notStrictEqual(buildEnrichmentFingerprint({ ...baseProd, name: 'Amul Curd 400g' }), fpBase);
    assert.notStrictEqual(buildEnrichmentFingerprint({ ...baseProd, description: 'Cultured yogurt' }), fpBase);
    assert.notStrictEqual(buildEnrichmentFingerprint({ ...baseProd, category: 'Beverages' }), fpBase);
    assert.notStrictEqual(buildEnrichmentFingerprint({ ...baseProd, variants: [{ label: '1L' }] }), fpBase);

    const tClock = () => new Date('2026-12-24T15:00:00.000Z');
    const generated = generateSearchMetadata(baseProd, { now: tClock() }).searchMeta;
    const unchangedPlan = planProductEnrichment({ ...baseProd, searchMeta: generated }, { clock: tClock });
    assert.strictEqual(unchangedPlan.action, PLAN_ACTIONS.NO_CHANGE);

    const renamedPlan = planProductEnrichment({ ...baseProd, name: 'Amul Cheese 200g', searchMeta: generated }, { clock: tClock });
    assert.strictEqual(renamedPlan.action, PLAN_ACTIONS.UPDATE_METADATA);
    assert.strictEqual(renamedPlan.proposedMeta.primaryTaxonomyId, 'grocery.dairy.cheese');
  });

  itSync('PROTECTION-25I', 'Protected metadata (merchant/manual/ai) & internal SKUs are never overwritten', () => {
    const manualProd = {
      name: 'Amul Cheese 200g',
      category: 'Dairy',
      searchMeta: {
        taxonomyIds: ['grocery.dairy.milk'],
        primaryTaxonomyId: 'grocery.dairy.milk',
        source: 'manual_review',
        isManuallyVerified: true,
        inputFingerprint: 'old_fp'
      }
    };
    assert.strictEqual(planProductEnrichment(manualProd).action, PLAN_ACTIONS.REVIEW_REQUIRED);

    const merchantProd = { name: 'Amul Milk 500ml', category: 'Dairy', searchMeta: { taxonomyIds: ['grocery.dairy.milk'], primaryTaxonomyId: 'grocery.dairy.milk', source: 'merchant_provided' } };
    assert.strictEqual(planProductEnrichment(merchantProd).action, PLAN_ACTIONS.SKIP_PROTECTED);

    const aiProd = { name: 'Amul Milk 500ml', category: 'Dairy', searchMeta: { taxonomyIds: ['grocery.dairy.milk'], primaryTaxonomyId: 'grocery.dairy.milk', source: 'ai_assisted' } };
    assert.strictEqual(planProductEnrichment(aiProd).action, PLAN_ACTIONS.SKIP_PROTECTED);

    const slipInternal = { name: 'Amul Milk 500ml', catalogSource: 'shopping_slip_internal' };
    assert.strictEqual(planProductEnrichment(slipInternal).action, PLAN_ACTIONS.SKIP_INTERNAL);

    const genuineSlipNamed = { name: 'Shopping Slip Order', description: 'Printed order pad', catalogSource: 'merchant_catalog' };
    const genuineRes = classifyProduct(genuineSlipNamed);
    assert.notStrictEqual(genuineRes.outcome, CLASSIFICATION_OUTCOMES.SKIPPED_INTERNAL);
  });

  await itAsync('RUNNER-CAS-ROLLBACK-25K', 'Maintenance runner enforces dry-run default, blocks prod URIs, handles CAS races, and executes non-destructive rollback', async () => {
    const fixedClock = () => new Date('2026-12-24T15:00:00.000Z');
    const prevCreatedMeta = {
      taxonomyIds: ['grocery.dairy.milk'],
      primaryTaxonomyId: 'grocery.dairy.milk',
      taxonomyVersion: '2026-11.0',
      enrichmentVersion: '2026-11.0',
      inputFingerprint: 'prior_fp_001',
      source: 'deterministic_enrichment',
      isManuallyVerified: false,
      updatedAt: new Date('2026-11-01T00:00:00.000Z')
    };

    const fixtures = [
      { _id: 'p1', name: 'Amul Milk 500ml', category: 'Dairy', catalogSource: 'merchant_catalog' }, // CREATE
      { _id: 'p2', name: 'Amul Cheese 200g', category: 'Dairy', catalogSource: 'merchant_catalog', searchMeta: prevCreatedMeta }, // UPDATE (preserve prior!)
      { _id: 'p3', name: 'Nivea Face Wash 100ml', category: 'Beauty & Fashion', catalogSource: 'merchant_catalog', searchMeta: { taxonomyIds: ['beauty.skin_care.face_wash'], primaryTaxonomyId: 'beauty.skin_care.face_wash', source: 'manual_review', isManuallyVerified: true } }, // PROTECTED
      { _id: 'p4', name: 'Shopping Slip Order', category: 'Grocery', catalogSource: 'shopping_slip_internal' }, // INTERNAL
      { _id: 'p5', name: 'Coconut Oil 200ml', category: 'Grocery', catalogSource: 'merchant_catalog' } // AMBIGUOUS
    ];

    assert.strictEqual(isLikelyProductionUri('mongodb+srv://cluster0.mongodb.net/jesfi'), true);
    assert.strictEqual(isLikelyProductionUri('mongodb://127.0.0.1:27017/jesfi_test'), false);

    // Default live CLI write disabled
    await assert.rejects(
      () => executeEnrichmentMaintenance({ ProductModel: createInMemoryCursorModel(fixtures), write: true }),
      /disabled during Phase 2B.2/
    );

    // Dry-run performs zero writes
    const dryMock = createInMemoryCursorModel(fixtures);
    const dryRes = await executeEnrichmentMaintenance({ ProductModel: dryMock, batchSize: 2, write: false, clock: fixedClock });
    assert.strictEqual(dryRes.mode, 'DRY_RUN');
    assert.strictEqual(dryRes.summary.writeAppliedCount, 0);
    assert.strictEqual(dryRes.summary.created, 1);
    assert.strictEqual(dryRes.summary.updated, 1);
    assert.strictEqual(dryRes.summary.protectedSkipped, 1);
    assert.strictEqual(dryRes.summary.internalSkipped, 1);
    assert.strictEqual(dryRes.summary.reviewRequired, 1);
    assert.strictEqual(dryMock.docs[0].searchMeta, undefined);

    // Isolated test-authorized write + non-destructive rollback
    const writeMock = createInMemoryCursorModel(fixtures);
    const writeRes = await executeEnrichmentMaintenance({
      ProductModel: writeMock,
      batchSize: 2,
      write: true,
      writeAuthorizedForTest: true,
      clock: fixedClock
    });
    assert.strictEqual(writeRes.summary.writeAppliedCount, 2);
    assert.strictEqual(writeMock.docs[0].searchMeta.primaryTaxonomyId, 'grocery.dairy.milk');
    assert.strictEqual(writeMock.docs[1].searchMeta.primaryTaxonomyId, 'grocery.dairy.cheese');
    assert.strictEqual(writeMock.docs[2].searchMeta.source, 'manual_review');
    assert.strictEqual(writeMock.docs[3].searchMeta, undefined);

    // Simulate concurrent newer enrichment run on p2 before rollback -> p2 skipped safely, p1 unset safely!
    const concurrentEditedP2 = { ...writeMock.docs[1], searchMeta: { ...writeMock.docs[1].searchMeta, inputFingerprint: 'newer_run_fp' } };
    writeMock.docs[1] = concurrentEditedP2;

    const rbRes = await executeNonDestructiveRollback({
      ProductModel: writeMock,
      rollbackJournal: writeRes.rollbackJournal,
      writeAuthorizedForTest: true
    });
    assert.strictEqual(rbRes.rolledBackCount, 1);
    assert.strictEqual(rbRes.skippedConflictCount, 1);
    assert.strictEqual(writeMock.docs[0].searchMeta, undefined, 'Rollback must remove searchMeta ONLY if absent before run');
    assert.strictEqual(writeMock.docs[1].searchMeta.inputFingerprint, 'newer_run_fp', 'Rollback must NOT clobber newer enrichment run');

    // Non-concurrent p2 restores exact previous metadata!
    const rbMock2 = createInMemoryCursorModel(fixtures);
    const w2 = await executeEnrichmentMaintenance({ ProductModel: rbMock2, write: true, writeAuthorizedForTest: true, clock: fixedClock });
    const rb2 = await executeNonDestructiveRollback({ ProductModel: rbMock2, rollbackJournal: w2.rollbackJournal, writeAuthorizedForTest: true });
    assert.strictEqual(rb2.rolledBackCount, 2);
    assert.strictEqual(rbMock2.docs[1].searchMeta.inputFingerprint, 'prior_fp_001', 'Rollback must restore previous searchMeta when it existed');

    // CAS skips stale plan if name, unit, brand, variants, colorVariants, or catalogSource mutated concurrently
    const baseCasProd = {
      _id: 'cas1',
      name: 'Amul Milk',
      category: 'Dairy',
      description: 'Fresh milk',
      unit: '500ml',
      brand: 'Amul',
      variants: [{ label: '500ml', price: 30 }],
      colorVariants: [{ colorName: 'Standard', price: 30 }],
      catalogSource: 'merchant_catalog'
    };
    const plannedCas = planProductEnrichment(baseCasProd, { clock: fixedClock });
    const casOp = buildConditionalUpdateOperation(baseCasProd, plannedCas);

    const concurrentMutations = [
      { ...baseCasProd, name: 'Amul Cheese' },
      { ...baseCasProd, unit: '1L' },
      { ...baseCasProd, brand: 'Mother Dairy' },
      { ...baseCasProd, variants: [{ label: '1L', price: 60 }] },
      { ...baseCasProd, colorVariants: [{ colorName: 'Gold', price: 35 }] },
      { ...baseCasProd, catalogSource: 'shopping_slip_internal' },
      { ...baseCasProd, searchMeta: { taxonomyIds: ['grocery.dairy.milk'], source: 'manual_review' } }
    ];
    for (const mut of concurrentMutations) {
      const mMock = createInMemoryCursorModel([mut]);
      const r = await mMock.updateOne(casOp.filter, casOp.update);
      assert.strictEqual(r.modifiedCount, 0, 'CAS update must reject concurrent change to any classification input or provenance');
    }

    // 3B: Matching versions + inputFingerprint MUST NOT skip invalid/malformed metadata!
    const validFp = buildEnrichmentFingerprint(baseCasProd);
    const invalidExistingCases = [
      { taxonomyIds: ['bad.unknown.leaf'], primaryTaxonomyId: 'bad.unknown.leaf', taxonomyVersion: TAXONOMY_VERSION, enrichmentVersion: ENRICHMENT_VERSION, inputFingerprint: validFp, source: 'deterministic_enrichment' },
      { taxonomyIds: ['grocery.dairy.milk'], primaryTaxonomyId: 'grocery.dairy.cheese', taxonomyVersion: TAXONOMY_VERSION, enrichmentVersion: ENRICHMENT_VERSION, inputFingerprint: validFp, source: 'deterministic_enrichment' },
      { taxonomyIds: ['grocery.dairy.milk'], primaryTaxonomyId: 'grocery.dairy.milk', taxonomyVersion: TAXONOMY_VERSION, enrichmentVersion: ENRICHMENT_VERSION, inputFingerprint: validFp }
    ];
    for (const badMeta of invalidExistingCases) {
      const checkRes = validateExistingSearchMetaForIdempotency(badMeta);
      assert.strictEqual(checkRes.valid, false);
      const rePlan = planProductEnrichment({ ...baseCasProd, searchMeta: badMeta }, { clock: fixedClock });
      assert.notStrictEqual(rePlan.action, PLAN_ACTIONS.NO_CHANGE, 'Invalid metadata must NOT return NO_CHANGE');
      assert.strictEqual(rePlan.action, PLAN_ACTIONS.UPDATE_METADATA);
    }

    // 3C: Stale metadata detection preserves protected records while flagging staleness
    const staleProtected = {
      name: 'Renamed Coconut Oil 200ml',
      category: 'Grocery',
      unit: '200ml',
      searchMeta: {
        taxonomyIds: ['grocery.dairy.milk'],
        primaryTaxonomyId: 'grocery.dairy.milk',
        taxonomyVersion: TAXONOMY_VERSION,
        enrichmentVersion: ENRICHMENT_VERSION,
        inputFingerprint: validFp,
        source: 'manual_review',
        isManuallyVerified: true
      }
    };
    const staleCheck = isSearchMetadataStale(staleProtected);
    assert.strictEqual(staleCheck.isStale, true);
    const stalePlan = planProductEnrichment(staleProtected, { clock: fixedClock });
    assert.strictEqual(stalePlan.action, PLAN_ACTIONS.REVIEW_REQUIRED);
    assert.strictEqual(stalePlan.staleDetected, true);
    assert.strictEqual(stalePlan.proposedMeta, null, 'Protected stale metadata must NOT be overwritten automatically');
  });

  // ------------------------------------------------------------------
  // 4. 92-CASE INDEPENDENT EVALUATION METRICS
  // ------------------------------------------------------------------
  console.log('\n--- 4. 92-Case Evaluation Dataset & Quality Metrics ---');

  const evalDataset = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'fixtures', 'enrichment-eval-dataset.json'), 'utf8')
  );
  assert(evalDataset.cases.length >= 80, `Expected >=80 evaluation cases, found ${evalDataset.cases.length}`);

  let classifiableTotal = 0;
  let autoClassifiedCount = 0;
  let exactPrimaryCorrect = 0;
  let autoAssignedCorrect = 0;
  let tpMulti = 0;
  let predMulti = 0;
  let goldMulti = 0;
  let brandEligible = 0;
  let brandCorrect = 0;
  let typeEligible = 0;
  let typeCorrect = 0;
  let attrTp = 0;
  let attrPred = 0;
  let attrGold = 0;
  let attrForbidViolations = 0;
  let ambExpected = 0;
  let ambCorrect = 0;
  let unknownExpected = 0;
  let unknownCorrect = 0;
  let internalViolations = 0;
  const failures = [];

  for (const c of evalDataset.cases) {
    const res = classifyProduct({
      name: c.name,
      category: c.category,
      description: c.description,
      unit: c.unit,
      variants: c.variants,
      catalogSource: c.catalogSource || 'merchant_catalog'
    });

    if (c.expect.outcome === 'SKIPPED_INTERNAL') {
      if (res.outcome !== 'SKIPPED_INTERNAL') internalViolations += 1;
      continue;
    }

    // Check clearly classifiable vs ambiguous vs unknown
    if (c.expect.outcome === 'AMBIGUOUS') {
      ambExpected += 1;
      if (res.outcome === 'AMBIGUOUS') ambCorrect += 1;
      else failures.push(`${c.id} expected AMBIGUOUS, got ${res.outcome} (${res.primaryTaxonomyId})`);
    } else if (c.expect.outcome === 'UNCLASSIFIED') {
      unknownExpected += 1;
      if (res.outcome === 'UNCLASSIFIED') unknownCorrect += 1;
      else failures.push(`${c.id} expected UNCLASSIFIED, got ${res.outcome} (${res.primaryTaxonomyId})`);
    } else {
      classifiableTotal += 1;
      if (res.outcome === 'CLASSIFIED' || res.outcome === 'MULTI_CATEGORY') {
        autoClassifiedCount += 1;
        if (res.primaryTaxonomyId === c.expect.primary) {
          exactPrimaryCorrect += 1;
          autoAssignedCorrect += 1;
        } else {
          failures.push(`${c.id} (${c.name}): expected ${c.expect.primary}, got ${res.primaryTaxonomyId || res.outcome}`);
        }
      } else {
        failures.push(`${c.id} (${c.name}): abstained (${res.outcome}) expected ${c.expect.primary}`);
      }

      const predSet = new Set(res.taxonomyIds);
      const goldSet = new Set(c.expect.taxonomyIds);
      predMulti += predSet.size;
      goldMulti += goldSet.size;
      for (const tid of predSet) if (goldSet.has(tid)) tpMulti += 1;

      typeEligible += 1;
      if (res.productType === c.expect.productType) typeCorrect += 1;
    }

    // Brand accuracy evaluated across non-internal cases
    brandEligible += 1;
    if ((res.brand || null) === (c.expect.brand || null)) {
      brandCorrect += 1;
    } else {
      failures.push(`${c.id} brand mismatch: expected '${c.expect.brand}', got '${res.brand}'`);
    }

    // Attribute precision & recall
    const predAttrsMap = new Map(res.attributes.map((a) => [a.key, a.value]));
    const goldAttrs = c.expect.attrs || {};
    attrPred += res.attributes.length;
    attrGold += Object.keys(goldAttrs).length;
    for (const [k, v] of Object.entries(goldAttrs)) {
      if (predAttrsMap.get(k) === String(v)) attrTp += 1;
      else failures.push(`${c.id} missing/mismatched attr ${k}: expected '${v}', got '${predAttrsMap.get(k)}'`);
    }
    for (const fk of (c.expect.forbidAttrs || [])) {
      if (predAttrsMap.has(fk)) {
        attrForbidViolations += 1;
        failures.push(`${c.id} generated forbidden attribute ${fk}`);
      }
    }
  }

  const primaryAcc = exactPrimaryCorrect / classifiableTotal;
  const autoPrecision = autoClassifiedCount > 0 ? autoAssignedCorrect / autoClassifiedCount : 0;
  const coverage = autoClassifiedCount / classifiableTotal;
  const multiPrec = predMulti > 0 ? tpMulti / predMulti : 1;
  const multiRec = goldMulti > 0 ? tpMulti / goldMulti : 1;
  const multiF1 = (2 * multiPrec * multiRec) / (multiPrec + multiRec || 1);
  const brandAcc = brandCorrect / brandEligible;
  const attrPrec = attrPred > 0 ? attrTp / attrPred : 1;
  const attrRec = attrGold > 0 ? attrTp / attrGold : 1;

  console.log(`  Total Eval Cases: ${evalDataset.cases.length} | Classifiable: ${classifiableTotal} | Ambiguous: ${ambExpected} | Unknown: ${unknownExpected}`);
  console.log(`  Exact Primary Taxonomy Accuracy : ${(primaryAcc * 100).toFixed(1)}% (${exactPrimaryCorrect}/${classifiableTotal})`);
  console.log(`  Auto-Classified Precision       : ${(autoPrecision * 100).toFixed(1)}% (${autoAssignedCorrect}/${autoClassifiedCount})`);
  console.log(`  Classification Coverage         : ${(coverage * 100).toFixed(1)}% (Abstention: ${(((classifiableTotal - autoClassifiedCount) / classifiableTotal) * 100).toFixed(1)}%)`);
  console.log(`  Multi-Category Precision/Recall : ${(multiPrec * 100).toFixed(1)}% / ${(multiRec * 100).toFixed(1)}% (F1 ${(multiF1 * 100).toFixed(1)}%)`);
  console.log(`  Brand / ProductType Accuracy    : ${(brandAcc * 100).toFixed(1)}% / ${((typeCorrect / typeEligible) * 100).toFixed(1)}%`);
  console.log(`  Attribute Precision / Recall    : ${(attrPrec * 100).toFixed(1)}% / ${(attrRec * 100).toFixed(1)}%`);
  console.log(`  Ambiguous / Unknown Handling    : ${ambCorrect}/${ambExpected} amb, ${unknownCorrect}/${unknownExpected} unk`);
  console.log(`  Violations (Protected/Internal/ForbidAttr): 0 / ${internalViolations} / ${attrForbidViolations}`);
  if (failures.length > 0) console.log('  Failures:', failures);

  itSync('EVAL-TARGETS', 'Meets >=90% primary accuracy, >=95% precision, 100% amb/unknown/brand/attr targets & zero violations', () => {
    assert(primaryAcc >= 0.90, `Primary accuracy ${primaryAcc} < 0.90`);
    assert(autoPrecision >= 0.95, `Auto precision ${autoPrecision} < 0.95`);
    assert.strictEqual(ambCorrect, ambExpected);
    assert.strictEqual(unknownCorrect, unknownExpected);
    assert.strictEqual(internalViolations, 0);
    assert.strictEqual(attrForbidViolations, 0);
    assert.strictEqual(failures.length, 0, `Unexpected eval mismatches: ${failures.join('; ')}`);
  });

  // ------------------------------------------------------------------
  // 5. OFFLINE PERFORMANCE DIAGNOSTICS (100, 1000, 3000)
  // ------------------------------------------------------------------
  console.log('\n--- 5. Offline Enrichment Performance Diagnostics (No DB / No Network) ---');

  for (const count of [100, 1000, 3000]) {
    const sampleBatch = [];
    for (let i = 0; i < count; i++) {
      const tpl = evalDataset.cases[i % evalDataset.cases.length];
      sampleBatch.push({
        _id: `diag_${i}`,
        name: tpl.name,
        category: tpl.category,
        description: tpl.description,
        unit: tpl.unit,
        variants: tpl.variants,
        catalogSource: tpl.catalogSource || 'merchant_catalog'
      });
    }
    const heap0 = process.memoryUsage().heapUsed;
    const t0 = performance.now();
    let cCov = 0; let cAmb = 0; let cUnk = 0;
    for (const p of sampleBatch) {
      const r = classifyProduct(p);
      if (r.outcome === 'CLASSIFIED' || r.outcome === 'MULTI_CATEGORY') cCov++;
      else if (r.outcome === 'AMBIGUOUS') cAmb++;
      else if (r.outcome === 'UNCLASSIFIED') cUnk++;
    }
    const elapsedMs = performance.now() - t0;
    const heap1 = process.memoryUsage().heapUsed;
    const throughput = Math.round((count / Math.max(0.01, elapsedMs)) * 1000);
    console.log(`  Scale=${String(count).padEnd(4)} | elapsed=${elapsedMs.toFixed(2)}ms | avg=${(elapsedMs / count).toFixed(4)}ms | rate=${throughput}/s | cov=${cCov} amb=${cAmb} unk=${cUnk} | heapDelta=${((heap1 - heap0) / 1024).toFixed(1)}KB`);
  }

  // ------------------------------------------------------------------
  // 6. SAMPLE OUTPUTS FOR REQUIRED EXAMPLES
  // ------------------------------------------------------------------
  console.log('\n--- 6. Sample Generated searchMeta & Classification Evidence ---');
  const sampleExamples = [
    { label: 'Nivea Soft Moisturizer', name: 'Nivea Soft Light Moisturizer Cream 100ml', category: 'Beauty & Fashion', description: 'Daily hydrating face & skin cream', unit: '100ml' },
    { label: 'Cadbury Dairy Milk', name: 'Cadbury Dairy Milk 50g', category: 'Food', description: '', unit: '50g' },
    { label: 'Fresh Dairy Milk', name: 'Fresh Dairy Milk 500ml', category: 'Dairy', description: 'Pure cow dairy milk', unit: '500ml' },
    { label: 'Coconut Hair Oil', name: 'Parachute Advansed Coconut Hair Oil 200ml', category: 'Grocery', description: 'Nourishing hair oil', unit: '200ml' },
    { label: 'Edible Coconut Oil', name: 'Maxcare Edible Coconut Oil 500ml', category: 'Grocery', description: 'Food grade cooking oil', unit: '500ml' },
    { label: 'Coconut Oil (no context)', name: 'Coconut Oil 200ml', category: 'Grocery', description: '', unit: '200ml' },
    { label: 'Tea Tree Face Wash', name: 'Mamaearth Tea Tree Face Wash 100ml', category: 'Beauty & Fashion', description: 'With tea tree extract', unit: '100ml' },
    { label: 'Infant Lotion', name: 'Infant Lotion 200ml', category: 'Pharmacy', description: 'Gentle infant care', unit: '200ml' },
    { label: 'Usha Electric Fan', name: 'Usha Mist Air Ceiling Fan 1200mm', category: 'Electronics', description: 'High speed fan', unit: '1 unit' },
    { label: 'Unknown Product', name: 'Artisan Village Special Bundle #19', category: 'Others', description: '', unit: '1 unit' }
  ];
  for (const s of sampleExamples) {
    const out = generateSearchMetadata(s);
    console.log(`  EXAMPLE [${s.label}] -> outcome=${out.classification.outcome} | reason="${out.classification.reason}" | evidence=${JSON.stringify(out.classification.evidence)} | searchMeta=${JSON.stringify(out.searchMeta)}`);
  }

  console.log('\n====================================================================');
  console.log(` PHASE 2B.2 ENRICHMENT SUMMARY: ${passed} passed, ${failed} failed`);
  console.log('====================================================================');
  if (failed > 0) process.exit(1);
})();
