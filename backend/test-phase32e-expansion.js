'use strict';

/**
 * Phase 3.2E Final Catalog Classification Refinement & Search Quality Verification Suite
 *
 * Strictly offline, DB-free, zero production IDs or copied records.
 * Verifies:
 * 1. Version consistency & taxonomy invariant preservation
 * 2. Contextual product identity resolution (rolls, thalis, combos, culinary use)
 * 3. Negative cases & preserved genuine contradiction abstention
 * 4. Brand attribution guard (combo beverage mentions vs primary brand)
 * 5. Controlled spelling variations & regional food/grocery normalization
 * 6. Unseen fixture classification precision (>= 95%) and abstention honesty
 * 7. End-to-end Advanced Search V2 retrieval across Section 9 customer queries
 * 8. Metadata staleness detection ('2026-12.2' -> '2026-12.3'), protected lock, and rollback readiness
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const mongoose = require('mongoose');
const { TAXONOMY_VERSION, getTaxonomyNode, validateTaxonomy } = require('./src/search/taxonomy/taxonomyService');
const { BRAND_DICTIONARY_VERSION, detectBrand } = require('./src/search/enrichment/brandDictionary');
const { ENRICHMENT_RULE_VERSION, validateClassificationRules } = require('./src/search/enrichment/classificationRules');
const {
  ENRICHMENT_VERSION,
  CLASSIFICATION_OUTCOMES,
  classifyProduct,
  generateSearchMetadata,
  isSearchMetadataStale,
  planProductEnrichment
} = require('./src/search/enrichment/enrichmentService');
const { understandQuery } = require('./src/search/query/queryUnderstandingService');
const { QUERY_VERSION } = require('./src/search/query/queryFrameValidator');
const {
  createOfflineMigrationAdapter,
  executeEnrichmentMigration,
  executeEnrichmentRollback
} = require('./src/search/enrichment/enrichmentMigrationService');
const { createIsolatedSearchContext } = require('./fixtures/searchTestHarness');
const { TOWN_IDS, SHOP_IDS, buildSyntheticCatalog } = require('./fixtures/syntheticSearchCatalog');
const ProductModel = require('./src/models/Product');

const FIXTURES_PATH = path.join(__dirname, 'fixtures', 'phase32e-eval-fixtures.json');

let passed = 0;
let failed = 0;

function check(name, fn) {
  try {
    fn();
    console.log(`  [PASS] ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`  [FAIL] ${name} -> ${err.message}`);
    failed += 1;
  }
}

async function checkAsync(name, fn) {
  try {
    await fn();
    console.log(`  [PASS] ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`  [FAIL] ${name} -> ${err.message}`);
    failed += 1;
  }
}

function buildRetrievalTestCatalog() {
  const base = buildSyntheticCatalog();
  const TIDS = TOWN_IDS;
  const SIDS = SHOP_IDS;
  const extraProducts = [
    {
      _id: '66f000000000000000009001',
      name: 'Chicken Roll',
      description: 'Spicy shredded chicken rolled inside warm flaky paratha',
      category: 'Food',
      unit: '1 roll',
      price: 110,
      retailPrice: 120,
      wholesalePrice: 80,
      costPrice: 80,
      stock: 25,
      isAvailable: true,
      town: TIDS.MANGALDAI,
      shop: SIDS.KIRANA_MANGALDAI,
      catalogSource: 'merchant_catalog'
    },
    {
      _id: '66f000000000000000009002',
      name: 'Chicken Thali',
      description: 'Steamed rice, two rotis and traditional chicken curry',
      category: 'Food',
      unit: '1 thali',
      price: 190,
      retailPrice: 210,
      wholesalePrice: 150,
      costPrice: 150,
      stock: 20,
      isAvailable: true,
      town: TIDS.MANGALDAI,
      shop: SIDS.KIRANA_MANGALDAI,
      catalogSource: 'merchant_catalog'
    },
    {
      _id: '66f000000000000000009003',
      name: 'Veg Burger Combo',
      description: 'Crispy veg burger served with medium fries and 250ml Coca-Cola',
      category: 'Food',
      unit: '1 combo',
      price: 159,
      retailPrice: 179,
      wholesalePrice: 115,
      costPrice: 115,
      stock: 25,
      isAvailable: true,
      town: TIDS.MANGALDAI,
      shop: SIDS.KIRANA_MANGALDAI,
      catalogSource: 'merchant_catalog'
    },
    {
      _id: '66f000000000000000009004',
      name: 'Chicken Burger Combo',
      description: 'Grilled chicken burger includes salted fries and chilled Coke',
      category: 'Food',
      unit: '1 combo',
      price: 199,
      retailPrice: 220,
      wholesalePrice: 150,
      costPrice: 150,
      stock: 25,
      isAvailable: true,
      town: TIDS.MANGALDAI,
      shop: SIDS.KIRANA_MANGALDAI,
      catalogSource: 'merchant_catalog'
    },
    {
      _id: '66f000000000000000009005',
      name: 'Carrots',
      description: 'Fresh orange carrots ideal for salads, soups, and stir fries',
      category: 'Vegetables',
      unit: '500g',
      price: 35,
      retailPrice: 45,
      wholesalePrice: 24,
      costPrice: 24,
      stock: 30,
      isAvailable: true,
      town: TIDS.MANGALDAI,
      shop: SIDS.KIRANA_MANGALDAI,
      catalogSource: 'merchant_catalog'
    },
    {
      _id: '66f000000000000000009006',
      name: 'Salted French Fries',
      description: 'Crisp golden potato fries',
      category: 'Food',
      unit: '1 medium',
      price: 89,
      retailPrice: 99,
      wholesalePrice: 55,
      costPrice: 55,
      stock: 30,
      isAvailable: true,
      town: TIDS.MANGALDAI,
      shop: SIDS.KIRANA_MANGALDAI,
      catalogSource: 'merchant_catalog'
    },
    {
      _id: '66f000000000000000009007',
      name: 'Chicken Dum Briyani',
      description: 'Fragrant saffron dum briyani with tender pieces',
      category: 'Food',
      unit: '1 plate',
      price: 210,
      retailPrice: 230,
      wholesalePrice: 160,
      costPrice: 160,
      stock: 20,
      isAvailable: true,
      town: TIDS.MANGALDAI,
      shop: SIDS.KIRANA_MANGALDAI,
      catalogSource: 'merchant_catalog'
    },
    {
      _id: '66f000000000000000009008',
      name: 'Masoor Dail',
      description: 'Cleaned red lentils pack',
      category: 'Grocery',
      unit: '500g',
      price: 68,
      retailPrice: 75,
      wholesalePrice: 52,
      costPrice: 52,
      stock: 35,
      isAvailable: true,
      town: TIDS.MANGALDAI,
      shop: SIDS.KIRANA_MANGALDAI,
      catalogSource: 'merchant_catalog'
    },
    {
      _id: '66f000000000000000009009',
      name: 'Mong dail',
      description: 'Split yellow moong lentils',
      category: 'Grocery',
      unit: '500g',
      price: 74,
      retailPrice: 82,
      wholesalePrice: 58,
      costPrice: 58,
      stock: 35,
      isAvailable: true,
      town: TIDS.MANGALDAI,
      shop: SIDS.KIRANA_MANGALDAI,
      catalogSource: 'merchant_catalog'
    },
    {
      _id: '66f000000000000000009010',
      name: 'Ashirwad ata',
      description: 'Whole wheat chakki flour',
      category: 'Grocery',
      unit: '5kg',
      price: 265,
      retailPrice: 295,
      wholesalePrice: 225,
      costPrice: 225,
      stock: 25,
      isAvailable: true,
      town: TIDS.MANGALDAI,
      shop: SIDS.KIRANA_MANGALDAI,
      catalogSource: 'merchant_catalog'
    },
    {
      _id: '66f000000000000000009011',
      name: 'Chicken Chilly',
      description: 'Spicy dry gravy starter tossed with bell peppers and chillies',
      category: 'Food',
      unit: '1 plate',
      price: 175,
      retailPrice: 195,
      wholesalePrice: 130,
      costPrice: 130,
      stock: 20,
      isAvailable: true,
      town: TIDS.MANGALDAI,
      shop: SIDS.KIRANA_MANGALDAI,
      catalogSource: 'merchant_catalog'
    },
    {
      _id: '66f000000000000000009012',
      name: 'Veg Manchurian',
      description: 'Crispy fried vegetable balls in indo chinese sauce',
      category: 'Food',
      unit: '1 plate',
      price: 135,
      retailPrice: 150,
      wholesalePrice: 95,
      costPrice: 95,
      stock: 25,
      isAvailable: true,
      town: TIDS.MANGALDAI,
      shop: SIDS.KIRANA_MANGALDAI,
      catalogSource: 'merchant_catalog'
    },
    {
      _id: '66f000000000000000009013',
      name: 'Duck',
      description: 'Cleaned raw duck cuts',
      category: 'Fish And Meat',
      unit: '1kg',
      price: 420,
      retailPrice: 460,
      wholesalePrice: 360,
      costPrice: 360,
      stock: 10,
      isAvailable: true,
      town: TIDS.MANGALDAI,
      shop: SIDS.KIRANA_MANGALDAI,
      catalogSource: 'merchant_catalog'
    },
    {
      _id: '66f000000000000000009014',
      name: 'Egg Magii',
      description: 'Hot street style magii tossed with egg',
      category: 'Food',
      unit: '1 plate',
      price: 65,
      retailPrice: 75,
      wholesalePrice: 45,
      costPrice: 45,
      stock: 25,
      isAvailable: true,
      town: TIDS.MANGALDAI,
      shop: SIDS.KIRANA_MANGALDAI,
      catalogSource: 'merchant_catalog'
    },
    {
      _id: '66f000000000000000009015',
      name: 'Nova 5G Smartphone',
      description: 'AMOLED display mobile phone',
      category: 'Electronics',
      unit: '1 unit',
      price: 13999,
      retailPrice: 15999,
      wholesalePrice: 12000,
      costPrice: 12000,
      stock: 6,
      isAvailable: true,
      variants: [
        { label: '128 GB + 8 GB', price: 13999, stock: 4 },
        { label: '256 GB + 12 GB', price: 16999, stock: 2 }
      ],
      town: TOWN_IDS.MANGALDAI,
      shop: SHOP_IDS.KIRANA_MANGALDAI,
      catalogSource: 'merchant_catalog'
    }
  ];

  for (const p of extraProducts) {
    const err = new ProductModel(p).validateSync();
    if (err) throw new Error(`Synthetic fixture '${p.name}' invalid: ${err.message}`);
  }

  return {
    towns: base.towns,
    shops: base.shops,
    products: [...base.products, ...extraProducts]
  };
}

async function main() {
  console.log('========================================================================');
  console.log(' JESFI PHASE 3.2E — CLASSIFICATION REFINEMENT & SEARCH QUALITY SUITE');
  console.log('========================================================================\n');

  const rawFixtures = JSON.parse(fs.readFileSync(FIXTURES_PATH, 'utf8'));
  const cases = rawFixtures.classificationCases;

  check('1. Version constants reflect targeted Phase 3.2E updates without unnecessary taxonomy churn', () => {
    assert.strictEqual(TAXONOMY_VERSION, '2026-12.2');
    assert.strictEqual(BRAND_DICTIONARY_VERSION, '2026-12.3');
    assert.strictEqual(ENRICHMENT_RULE_VERSION, '2026-12.3');
    assert.strictEqual(ENRICHMENT_VERSION, '2026-12.3');
    assert.strictEqual(QUERY_VERSION, '2026-12.3');

    const tv = validateTaxonomy();
    assert.strictEqual(tv.valid, true, JSON.stringify(tv.errors));
    const rv = validateClassificationRules();
    assert.strictEqual(rv.valid, true, JSON.stringify(rv.errors));
  });

  check('2. Unseen Phase 3.2E synthetic evaluation fixtures achieve >= 95% exact outcome/taxonomy precision & honest abstention', () => {
    assert(cases.length >= 30, `Expected >= 30 unseen fixtures, got ${cases.length}`);
    let matched = 0;
    const failures = [];

    for (const c of cases) {
      const res = classifyProduct(c.product);
      let ok = res.outcome === c.expectedOutcome && res.primaryTaxonomyId === c.expectedPrimaryTaxonomyId;
      if (ok && Object.prototype.hasOwnProperty.call(c, 'expectedBrand')) {
        ok = res.brand === c.expectedBrand;
      }
      if (ok && Array.isArray(c.expectedContextualComponentIds)) {
        for (const cid of c.expectedContextualComponentIds) {
          if (!Array.isArray(res.evidence?.contextualComponentIds) || !res.evidence.contextualComponentIds.includes(cid)) {
            ok = false;
          }
        }
      }
      if (ok && Array.isArray(c.expectedSuggestedUseIds)) {
        for (const sid of c.expectedSuggestedUseIds) {
          if (!Array.isArray(res.evidence?.suggestedUseIds) || !res.evidence.suggestedUseIds.includes(sid)) {
            ok = false;
          }
        }
      }
      if (ok) {
        matched += 1;
      } else {
        failures.push({
          id: c.id,
          group: c.group,
          name: c.product.name,
          expected: { outcome: c.expectedOutcome, primaryTaxonomyId: c.expectedPrimaryTaxonomyId, brand: c.expectedBrand },
          actual: { outcome: res.outcome, primaryTaxonomyId: res.primaryTaxonomyId, brand: res.brand, reason: res.reason, evidence: res.evidence }
        });
      }
    }

    const accuracy = matched / cases.length;
    console.log(`     Unseen Phase 3.2E accuracy: ${matched}/${cases.length} (${(accuracy * 100).toFixed(2)}%)`);
    assert(accuracy >= 0.95, `Expected >= 95% unseen accuracy, failures: ${JSON.stringify(failures, null, 2)}`);
    assert.strictEqual(failures.length, 0, `Unexpected unseen fixture failures: ${JSON.stringify(failures, null, 2)}`);
  });

  check('3. Contextual brand guard blocks accompaniment Coke on combos while allowing Coca-Cola cans & genuine description brands', () => {
    const combo = {
      name: 'Veg Burger Combo',
      description: '1 Veg Burger with Medium Fries and 1 Coca-Cola',
      category: 'Food',
      unit: '1 combo'
    };
    const comboBrand = detectBrand(combo);
    assert.strictEqual(comboBrand.matched, false);
    assert.strictEqual(comboBrand.brand, null);

    const realCoke = {
      name: 'Coca-Cola Original Can',
      description: 'Refreshing cola beverage',
      category: 'Grocery',
      unit: '300ml'
    };
    const realCokeBrand = detectBrand(realCoke);
    assert.strictEqual(realCokeBrand.matched, true);
    assert.strictEqual(realCokeBrand.brand, 'Coca-Cola');
  });

  check('4. Controlled spelling query understanding resolves regional variants safely without breaking ambiguity/medical guards', () => {
    const briyaniQ = understandQuery('Briyani');
    assert(briyaniQ.expandedTaxonomyTargets.includes('prepared_food.rice_meals.biryani_pulao'));

    const sabdwichQ = understandQuery('Chicken grilled sabdwich');
    assert(sabdwichQ.expandedTaxonomyTargets.includes('prepared_food.fast_food_noodles.burgers_sandwiches'));

    const dailQ = understandQuery('Masoor dail');
    assert(dailQ.expandedTaxonomyTargets.includes('grocery.staples.pulses_legumes'));

    const ataQ = understandQuery('Aashirvaad ata');
    assert(ataQ.brandTargets.includes('Aashirvaad'));
    assert(ataQ.expandedTaxonomyTargets.includes('grocery.staples.flour_atta'));

    const chilliQ = understandQuery('Chicken chilly');
    assert(chilliQ.expandedTaxonomyTargets.includes('prepared_food.curries_breads.curries_gravies'));

    const oilQ = understandQuery('Oil');
    assert.strictEqual(oilQ.interpretationStatus, 'ambiguous');

    const medQ = understandQuery('paracetamol for fever');
    assert.strictEqual(medQ.diagnostics.medicalClaimAbstention, true);
  });

  await checkAsync('5. Version bump invalidates older 2026-12.2 enrichment fingerprints, preserves protected metadata, and supports rollback', async () => {
    const prodId = new mongoose.Types.ObjectId('68f000000000000000009999');
    const prod = {
      _id: prodId,
      shop: SHOP_IDS.KIRANA_MANGALDAI,
      town: TOWN_IDS.MANGALDAI,
      name: 'Ashirwad ata',
      description: 'Whole wheat flour',
      category: 'Grocery',
      unit: '5kg',
      price: 265,
      retailPrice: 295,
      wholesalePrice: 225,
      costPrice: 225,
      stock: 15,
      isAvailable: true
    };
    const oldMeta = {
      taxonomyIds: ['grocery.staples.flour_atta'],
      primaryTaxonomyId: 'grocery.staples.flour_atta',
      taxonomyVersion: '2026-12.2',
      enrichmentVersion: '2026-12.2',
      inputFingerprint: 'legacy_2026_12_2_fingerprint',
      source: 'deterministic_enrichment',
      confidence: 0.9,
      isManuallyVerified: false
    };
    const stale = isSearchMetadataStale({ ...prod, searchMeta: oldMeta });
    assert.strictEqual(stale.isStale, true);

    const protectedProd = {
      ...prod,
      searchMeta: {
        ...oldMeta,
        source: 'manual_review',
        isManuallyVerified: true
      }
    };
    const protectedPlan = planProductEnrichment(protectedProd);
    assert.strictEqual(protectedPlan.action, 'SKIP_PROTECTED');

    const { searchMeta: freshMeta } = generateSearchMetadata(prod, { now: new Date('2026-12-25T10:00:00Z') });
    assert.strictEqual(freshMeta.enrichmentVersion, '2026-12.3');
    assert.strictEqual(freshMeta.taxonomyVersion, '2026-12.2');

    // Offline apply + rollback roundtrip via migration adapter
    const adapter = createOfflineMigrationAdapter({
      products: [{ ...prod }]
    });
    const dryRunConfig = {
      targetUri: 'mongodb://offline-sandbox/offline_test_db',
      targetDbName: 'offline_test_db',
      expectedTargetDbName: 'offline_test_db',
      deploymentEnv: 'test'
    };
    const dryRes = await executeEnrichmentMigration({
      adapter,
      mode: 'DRY_RUN',
      runId: 'run_32e_dry',
      targetConfig: dryRunConfig
    });
    assert(dryRes.planHash, 'Expected reviewed planHash from DRY_RUN');

    const writeConfig = {
      ...dryRunConfig,
      writeAuthorization: 'OFFLINE_TEST_AUTHORIZED',
      planHash: dryRes.planHash
    };
    const applyRes = await executeEnrichmentMigration({
      adapter,
      mode: 'APPLY',
      runId: 'run_32e_apply',
      targetConfig: writeConfig
    });
    assert.strictEqual(applyRes.summary.appliedCount, 1);
    const updatedProd = await adapter.findProductById(prodId);
    assert.strictEqual(updatedProd.searchMeta.enrichmentVersion, '2026-12.3');

    const rollbackRes = await executeEnrichmentRollback({
      adapter,
      runId: 'run_32e_apply',
      targetConfig: writeConfig
    });
    assert.strictEqual(rollbackRes.summary.rollbackCount, 1);
    const revertedProd = await adapter.findProductById(prodId);
    assert.strictEqual(revertedProd.searchMeta, undefined);
  });

  await checkAsync('6. End-to-end Advanced Search V2 Section 9 retrieval, precision, brand separation, and legacy toggle work cleanly', async () => {
    const fixture = buildRetrievalTestCatalog();
    const ctx = createIsolatedSearchContext(fixture);

    // Default flag stays disabled
    assert.strictEqual(process.env.ADVANCED_SEARCH_V2_ENABLED || 'false', 'false');

    // Legacy check with flag OFF + capability header -> legacy route serves 200 without advanced_v2 searchMode
    const legacyRes = await ctx.dispatch('GET', `/api/products?search=Coca-Cola&townId=${TOWN_IDS.MANGALDAI}&limit=20`, {
      'x-jesfi-search-contract': '2c3'
    });
    assert.strictEqual(legacyRes.status, 200);
    assert.notStrictEqual(legacyRes.body?.searchMode, 'advanced_v2');

    const prevFlag = process.env.ADVANCED_SEARCH_V2_ENABLED;
    process.env.ADVANCED_SEARCH_V2_ENABLED = 'true';
    try {
      const runAdv = async (qStr) => {
        const q = new URLSearchParams({
          search: qStr,
          townId: String(TOWN_IDS.MANGALDAI),
          limit: '30'
        });
        const res = await ctx.dispatch('GET', `/api/products?${q.toString()}`, {
          'x-jesfi-search-contract': '2c3'
        });
        assert.strictEqual(res.status, 200, `Query '${qStr}' failed with ${res.status}`);
        return res.body?.data || [];
      };

      const biryani1 = await runAdv('Chicken biryani');
      assert(biryani1.some((p) => p.name === 'Chicken Dum Briyani'), 'Chicken biryani should retrieve Chicken Dum Briyani');

      const biryani2 = await runAdv('Briyani');
      assert(biryani2.some((p) => p.name === 'Chicken Dum Briyani'));

      const thali = await runAdv('Chicken thali');
      assert(thali.some((p) => p.name === 'Chicken Thali'));

      const vegBurger = await runAdv('Veg burger');
      assert(vegBurger.some((p) => p.name === 'Veg Burger Combo'));

      const burgerCombo = await runAdv('Burger combo');
      assert(burgerCombo.some((p) => p.name === 'Veg Burger Combo'));
      assert(burgerCombo.some((p) => p.name === 'Chicken Burger Combo'));

      // Brand-only Coca-Cola MUST NOT include Veg Burger Combo!
      const cokeBrand = await runAdv('Coca-Cola');
      assert(!cokeBrand.some((p) => p.name === 'Veg Burger Combo'), 'Coca-Cola search must not false-attribute Veg Burger Combo');

      // Lexical combo + coke search CAN still match combo mentioning Coca-Cola in description
      const burgerWithCoke = await runAdv('burger with coke');
      assert(burgerWithCoke.some((p) => p.name === 'Chicken Burger Combo'));

      // Carrots query vs Fries query isolation
      const carrots = await runAdv('Carrots');
      assert(carrots.some((p) => p.name === 'Carrots'));

      const fries = await runAdv('Fries');
      assert(fries.some((p) => p.name === 'Salted French Fries'));
      assert(!fries.some((p) => p.name === 'Carrots'), 'Fries search must NOT return Carrots mentioning stir fries');

      const moongDal = await runAdv('Moong dal');
      assert(moongDal.some((p) => p.name === 'Mong dail'));

      const masoorDail = await runAdv('Masoor dail');
      assert(masoorDail.some((p) => p.name === 'Masoor Dail'));

      const atta = await runAdv('Atta');
      assert(atta.some((p) => p.name === 'Ashirwad ata'));

      const aashirvaadAtta = await runAdv('Aashirvaad atta');
      assert(aashirvaadAtta.some((p) => p.name === 'Ashirwad ata'));

      const chilliChicken = await runAdv('Chilli chicken');
      assert(chilliChicken.some((p) => p.name === 'Chicken Chilly'));
      assert.strictEqual(chilliChicken[0].name, 'Chicken Chilly', 'Chicken Chilly should rank #1 for Chilli chicken');

      const manchurian = await runAdv('Veg Manchurian');
      assert(manchurian.some((p) => p.name === 'Veg Manchurian'));

      const rawDuck = await runAdv('Raw duck');
      assert(rawDuck.some((p) => p.name === 'Duck'));

      const eggMaggi = await runAdv('Egg Maggi');
      assert(eggMaggi.some((p) => p.name === 'Egg Magii'));

      const skinCare = await runAdv('Skin care');
      assert(skinCare.length > 0 && !skinCare.some((p) => p.name === 'Duck' || p.name === 'Chicken Roll'));

      const phone = await runAdv('phone 8gb ram 128gb storage under 15000');
      assert(phone.some((p) => p.name === 'Nova 5G Smartphone'));

      const medical = await runAdv('paracetamol for fever');
      assert.strictEqual(medical.length, 0);
    } finally {
      if (prevFlag === undefined) delete process.env.ADVANCED_SEARCH_V2_ENABLED;
      else process.env.ADVANCED_SEARCH_V2_ENABLED = prevFlag;
    }
  });

  console.log('\n========================================================================');
  console.log(` PHASE 3.2E SUMMARY: ${passed} passed, ${failed} failed`);
  console.log('========================================================================');
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
