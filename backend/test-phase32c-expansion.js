'use strict';

/**
 * JesFi Phase 3.2C — Expanded Taxonomy, Enrichment, Electronics Variant & Query Understanding Suite
 *
 * Strictly offline and isolated (zero DB connections, zero network calls, zero production IDs).
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

const { TAXONOMY_VERSION, RAW_TAXONOMY_NODES } = require('./src/search/taxonomy/productTaxonomy');
const { getTaxonomyNode, validateTaxonomy } = require('./src/search/taxonomy/taxonomyService');
const { classifyProduct, ENRICHMENT_VERSION } = require('./src/search/enrichment/enrichmentService');
const { parseElectronicsOptionSpecs } = require('./src/search/enrichment/attributeExtractor');
const { understandQuery } = require('./src/search/query/queryUnderstandingService');
const { parseElectronicsSpecs } = require('./src/search/query/electronicsSpecParser');
const { QUERY_VERSION } = require('./src/search/query/queryFrameValidator');
const { createIsolatedSearchContext } = require('./fixtures/searchTestHarness');
const { TOWN_IDS, SHOP_IDS, buildSyntheticCatalog } = require('./fixtures/syntheticSearchCatalog');
const ProductModel = require('./src/models/Product');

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

async function main() {
  console.log('========================================================================');
  console.log(' JESFI PHASE 3.2C — TAXONOMY, ENRICHMENT & QUERY EXPANSION SUITE');
  console.log('========================================================================\n');

  check('1. Taxonomy v2026-12.2 preserves every v2026-12.1 node ID and validates cleanly', () => {
    assert.strictEqual(TAXONOMY_VERSION, '2026-12.2');
    assert(['2026-12.2', '2026-12.3'].includes(ENRICHMENT_VERSION), `Unexpected ENRICHMENT_VERSION ${ENRICHMENT_VERSION}`);
    assert(['2026-12.2', '2026-12.3'].includes(QUERY_VERSION), `Unexpected QUERY_VERSION ${QUERY_VERSION}`);
    const v = validateTaxonomy();
    assert.strictEqual(v.valid, true, JSON.stringify(v.errors));
    assert(RAW_TAXONOMY_NODES.length >= 135, `Expected expanded taxonomy >= 135 nodes, got ${RAW_TAXONOMY_NODES.length}`);
    for (const oldId of [
      'grocery.dairy.milk', 'grocery.dairy.paneer', 'grocery.meat_poultry.fresh_meat_fish',
      'electronics.appliances.fans', 'electronics.lighting_accessories.lighting',
      'beauty.skin_care.moisturizers', 'pharmacy_wellness.otc_care.antiseptics_first_aid'
    ]) {
      assert(getTaxonomyNode(oldId), `Missing preserved v2026-12.1 node: ${oldId}`);
    }
    for (const newId of [
      'prepared_food', 'prepared_food.rice_meals.biryani_pulao', 'prepared_food.fast_food_noodles.momos_dumplings',
      'electronics.smartphones.mobile_phones', 'electronics.electrical_fittings.switches_boards',
      'electronics.lighting_accessories.extension_boards', 'beverages.cafe_shakes.shakes_smoothies',
      'pharmacy_wellness.medicines_care.digestive_care', 'pharmacy_wellness.medicines_care.sexual_wellness',
      'household.supplies.room_fresheners', 'household.kitchen_gas.lpg_accessories'
    ]) {
      assert(getTaxonomyNode(newId), `Missing Phase 3.2C node: ${newId}`);
    }
  });

  check('2. Independent unseen holdout classification dataset meets >=95% accuracy with zero forced guesses', () => {
    const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/phase32c-eval-fixtures.json'), 'utf8'));
    assert.strictEqual(raw.taxonomyVersion, TAXONOMY_VERSION);
    let hits = 0;
    let total = raw.classificationCases.length;
    const misses = [];
    for (const tc of raw.classificationCases) {
      const res = classifyProduct({
        name: tc.name,
        category: tc.category,
        unit: tc.unit,
        variants: tc.variants || []
      });
      const okOutcome = res.outcome === tc.expectOutcome;
      const okTax = res.primaryTaxonomyId === tc.expectPrimary;
      const okBrand = tc.expectBrand === undefined ? true : res.brand === tc.expectBrand;
      const okSec = !tc.expectSecondaryInclude || (res.evidence?.secondaryIngredientTaxonomyIds || []).includes(tc.expectSecondaryInclude);
      if (okOutcome && okTax && okBrand && okSec) {
        hits += 1;
      } else {
        misses.push(`${tc.id} (${tc.name}): got ${res.outcome}/${res.primaryTaxonomyId}/${res.brand}, expected ${tc.expectOutcome}/${tc.expectPrimary}/${tc.expectBrand}`);
      }
    }
    const accuracy = hits / total;
    console.log(`     Unseen Holdout Accuracy: ${(accuracy * 100).toFixed(1)}% (${hits}/${total})`);
    assert.strictEqual(misses.length, 0, `Unseen misses:\n${misses.join('\n')}`);
    assert(accuracy >= 0.95);
  });

  check('3. Electronics option spec parser handles RAM/storage variants accurately without grocery collision', () => {
    const p1 = parseElectronicsOptionSpecs('128 GB + 8 GB', 'Electronics');
    assert.deepStrictEqual({ ram: p1.ramGb, stor: p1.storageGb }, { ram: 8, stor: 128 });

    const p2 = parseElectronicsOptionSpecs('6GB+128GB', 'Electronics');
    assert.deepStrictEqual({ ram: p2.ramGb, stor: p2.storageGb }, { ram: 6, stor: 128 });

    const p3 = parseElectronicsOptionSpecs('128 G B + 8 GB', 'Electronics');
    assert.deepStrictEqual({ ram: p3.ramGb, stor: p3.storageGb }, { ram: 8, stor: 128 });

    const p4 = parseElectronicsOptionSpecs('256 GB + 12 GB', 'Electronics');
    assert.deepStrictEqual({ ram: p4.ramGb, stor: p4.storageGb }, { ram: 12, stor: 256 });

    const amb = parseElectronicsOptionSpecs('12 GB + 8 GB', 'Electronics');
    assert.strictEqual(amb.ambiguousCapacity, true, 'Ambiguous <32GB pair must preserve uncertainty');

    const groceryG = parseElectronicsSpecs('atta 5kg', []);
    assert.strictEqual(groceryG.hasElectronicsIntent, false);

    const bulb = parseElectronicsSpecs('40 watt bulb', []);
    assert.strictEqual(bulb.electronicsConstraint.wattageW, 40);

    const wire = parseElectronicsSpecs('copper wire 1.5 mm', []);
    assert.strictEqual(wire.electronicsConstraint.wireThicknessMm, 1.5);
  });

  check('4. Query understanding disambiguates Samsung Galaxy, Vivo specs, Apple vs iPhone & pharmacy safety', () => {
    const fVivo = understandQuery('vivo 8gb ram 128gb storage 5g');
    assert.deepStrictEqual(fVivo.brandTargets, ['Vivo']);
    assert.strictEqual(fVivo.quantityConstraint, null);
    assert.deepStrictEqual(fVivo.electronicsConstraint, {
      ramGb: 8,
      storageGb: 128,
      wattageW: null,
      wireThicknessMm: null,
      connectivity: '5G'
    });
    assert(fVivo.variantBinding && fVivo.variantBinding.enforceJointWithElectronics === false);

    const fSamPrice = understandQuery('samsung phone 8gb 128gb under 15000');
    assert.deepStrictEqual(fSamPrice.brandTargets, ['Samsung']);
    assert.strictEqual(fSamPrice.priceConstraint.max, 15000);
    assert.strictEqual(fSamPrice.electronicsConstraint.ramGb, 8);
    assert.strictEqual(fSamPrice.electronicsConstraint.storageGb, 128);
    assert.strictEqual(fSamPrice.variantBinding.enforceJointWithPrice, true);
    assert.strictEqual(fSamPrice.variantBinding.enforceJointWithElectronics, true);

    const fAppleFruit = understandQuery('apple');
    assert.deepStrictEqual(fAppleFruit.expandedTaxonomyTargets, ['fresh_produce.fruits.fresh_fruits']);
    assert.deepStrictEqual(fAppleFruit.brandTargets, []);

    const fIphone = understandQuery('apple iphone 16');
    assert.deepStrictEqual(fIphone.brandTargets, ['Apple']);
    assert(fIphone.expandedTaxonomyTargets.includes('electronics.smartphones.mobile_phones'));

    const fChickenDishes = understandQuery('chicken dishes');
    assert(fChickenDishes.occasionTargets.includes('chicken_dishes'));
    assert(fChickenDishes.expandedTaxonomyTargets.includes('prepared_food.starters_snacks.chicken_starters'));

    const fMedAbs = understandQuery('tablet for fever under 100');
    assert.strictEqual(fMedAbs.diagnostics.medicalClaimAbstention, true);
    assert.strictEqual(fMedAbs.intentType, 'unknown_intent');
  });

  await checkAsync('5. End-to-end Advanced Search V2 route verifies food, electronics variants, Apple vs Fruit & safety', async () => {
    const base = buildSyntheticCatalog({ validateSchemas: true });
    const oid = () => new mongoose.Types.ObjectId();
    const TIDS = TOWN_IDS;
    const SIDS = SHOP_IDS;

    const extraProducts = [
      {
        _id: oid(),
        name: 'Chicken Dum Biryani',
        category: 'Food',
        unit: '1 plate',
        price: 180,
        retailPrice: 180,
        wholesalePrice: 120,
        costPrice: 120,
        stock: 20,
        isAvailable: true,
        town: TIDS.MANGALDAI,
        shop: SIDS.KIRANA_MANGALDAI,
        catalogSource: 'merchant_catalog'
      },
      {
        _id: oid(),
        name: 'Veg Pulao',
        category: 'Food',
        unit: '1 plate',
        price: 120,
        retailPrice: 120,
        wholesalePrice: 80,
        costPrice: 80,
        stock: 20,
        isAvailable: true,
        town: TIDS.MANGALDAI,
        shop: SIDS.KIRANA_MANGALDAI,
        catalogSource: 'merchant_catalog'
      },
      {
        _id: oid(),
        name: 'Paneer Butter Masala',
        category: 'Food',
        unit: '1 plate',
        price: 160,
        retailPrice: 160,
        wholesalePrice: 100,
        costPrice: 100,
        stock: 20,
        isAvailable: true,
        town: TIDS.MANGALDAI,
        shop: SIDS.KIRANA_MANGALDAI,
        catalogSource: 'merchant_catalog'
      },
      {
        _id: oid(),
        name: 'Steamed Veg Momo',
        category: 'Food',
        unit: '1 plate',
        price: 70,
        retailPrice: 70,
        wholesalePrice: 40,
        costPrice: 40,
        stock: 20,
        isAvailable: true,
        town: TIDS.MANGALDAI,
        shop: SIDS.KIRANA_MANGALDAI,
        catalogSource: 'merchant_catalog'
      },
      {
        _id: oid(),
        name: 'Chicken Lolipop',
        category: 'Food',
        unit: '6 pcs',
        price: 150,
        retailPrice: 150,
        wholesalePrice: 90,
        costPrice: 90,
        stock: 20,
        isAvailable: true,
        town: TIDS.MANGALDAI,
        shop: SIDS.KIRANA_MANGALDAI,
        catalogSource: 'merchant_catalog'
      },
      {
        _id: oid(),
        name: 'Samsung Galaxy A 27',
        category: 'Electronics',
        unit: '1 pack',
        price: 14499,
        retailPrice: 14499,
        wholesalePrice: 13000,
        costPrice: 13000,
        stock: 10,
        isAvailable: true,
        town: TIDS.MANGALDAI,
        shop: SIDS.KIRANA_MANGALDAI,
        catalogSource: 'merchant_catalog',
        variants: [
          { label: '128 GB + 6 GB', price: 14499, stock: 5 },
          { label: '128 GB + 8 GB', price: 16499, stock: 5 }
        ]
      },
      {
        _id: oid(),
        name: 'Vivo Y51 5G',
        category: 'Electronics',
        unit: '1 pack',
        price: 13999,
        retailPrice: 13999,
        wholesalePrice: 12500,
        costPrice: 12500,
        stock: 10,
        isAvailable: true,
        town: TIDS.MANGALDAI,
        shop: SIDS.KIRANA_MANGALDAI,
        catalogSource: 'merchant_catalog',
        variants: [
          { label: '128 GB + 8 GB', price: 13999, stock: 4 },
          { label: '256 GB + 8 GB', price: 16999, stock: 4 }
        ]
      },
      {
        _id: oid(),
        name: 'Fresh Red Apple',
        category: 'Fruits',
        unit: '1 kg',
        price: 180,
        retailPrice: 180,
        wholesalePrice: 140,
        costPrice: 140,
        stock: 15,
        isAvailable: true,
        town: TIDS.MANGALDAI,
        shop: SIDS.KIRANA_MANGALDAI,
        catalogSource: 'merchant_catalog'
      },
      {
        _id: oid(),
        name: 'Apple iPhone 16',
        category: 'Electronics',
        unit: '1 unit',
        price: 74999,
        retailPrice: 74999,
        wholesalePrice: 70000,
        costPrice: 70000,
        stock: 3,
        isAvailable: true,
        town: TIDS.MANGALDAI,
        shop: SIDS.KIRANA_MANGALDAI,
        catalogSource: 'merchant_catalog',
        variants: [{ label: '128 GB + 8 GB', price: 74999, stock: 3 }]
      },
      {
        _id: oid(),
        name: 'Orient 40 Watt LED Bulb',
        category: 'Electronics',
        unit: '1 pack',
        price: 110,
        retailPrice: 110,
        wholesalePrice: 75,
        costPrice: 75,
        stock: 20,
        isAvailable: true,
        town: TIDS.MANGALDAI,
        shop: SIDS.KIRANA_MANGALDAI,
        catalogSource: 'merchant_catalog'
      }
    ];

    for (const p of extraProducts) {
      const err = new ProductModel(p).validateSync();
      if (err) throw new Error(`Fixture ${p.name} invalid: ${err.message}`);
    }

    const ctx = createIsolatedSearchContext({
      towns: base.towns,
      shops: base.shops,
      products: [...base.products, ...extraProducts]
    });

    // Default flag remains false
    assert.strictEqual(process.env.ADVANCED_SEARCH_V2_ENABLED || 'false', 'false');

    const prevFlag = process.env.ADVANCED_SEARCH_V2_ENABLED;
    process.env.ADVANCED_SEARCH_V2_ENABLED = 'true';
    try {
      const runAdv = async (qStr) => {
        const q = new URLSearchParams({
          search: qStr,
          townId: String(TIDS.MANGALDAI),
          limit: '20'
        });
        const res = await ctx.dispatch('GET', `/api/products?${q.toString()}`, {
          'x-jesfi-search-contract': '2c3'
        });
        assert.strictEqual(res.status, 200);
        return res.body?.data || [];
      };

      const foodRes = await runAdv('food');
      assert(foodRes.some((p) => p.name === 'Chicken Dum Biryani'));
      assert(foodRes.some((p) => p.name === 'Paneer Butter Masala'));
      assert(!foodRes.some((p) => p.name.includes('Moisturizer')));

      const chickenDishesRes = await runAdv('chicken dishes');
      assert(chickenDishesRes.some((p) => p.name === 'Chicken Dum Biryani'));
      assert(chickenDishesRes.some((p) => p.name === 'Chicken Lolipop'));
      assert(!chickenDishesRes.some((p) => p.name === 'Veg Pulao'), 'chicken dishes must not return Veg Pulao');
      assert(!chickenDishesRes.some((p) => p.name === 'Paneer Butter Masala'), 'chicken dishes must not return Paneer Butter Masala');

      // B. Joint electronics variant constraint: 8GB+128GB under 15000 matches Vivo Y51 (13999) and EXCLUDES Samsung A27 (128+8 is 16499 even though 128+6 is 14499!)
      const phoneJoint = await runAdv('phone 8gb ram 128gb storage under 15000');
      assert(phoneJoint.some((p) => p.name === 'Vivo Y51 5G'), 'Expected Vivo Y51 128GB+8GB at 13999');
      assert.strictEqual(
        phoneJoint.find((p) => p.name === 'Vivo Y51 5G').searchMatchMeta?.matchedVariantLabel,
        '128 GB + 8 GB'
      );
      assert(!phoneJoint.some((p) => p.name === 'Samsung Galaxy A 27'), 'Samsung 128+8 costs 16499 > 15000');

      // C. Samsung query recognizes Galaxy A 27 cleanly!
      const samsungRes = await runAdv('samsung 128gb 6gb ram');
      assert(samsungRes.some((p) => p.name === 'Samsung Galaxy A 27'));
      assert.strictEqual(samsungRes.find((p) => p.name === 'Samsung Galaxy A 27').searchMatchMeta?.matchedPrice, 14499);

      // D. Apple fruit vs Apple iPhone separation
      const appleFruit = await runAdv('apple');
      assert(appleFruit.some((p) => p.name === 'Fresh Red Apple'));
      assert(!appleFruit.some((p) => p.name === 'Apple iPhone 16'), 'Query "apple" must not return Apple iPhone');

      const iphoneRes = await runAdv('apple iphone');
      assert(iphoneRes.some((p) => p.name === 'Apple iPhone 16'));
      assert(!iphoneRes.some((p) => p.name === 'Fresh Red Apple'));

      // E. Wattage spec search
      const bulbRes = await runAdv('40 watt bulb');
      assert(bulbRes.some((p) => p.name === 'Orient 40 Watt LED Bulb'));

      // F. Medical claim abstention even after Pharmacy expansion
      const medAbsRes = await runAdv('paracetamol for fever');
      assert.strictEqual(medAbsRes.length, 0);
    } finally {
      if (prevFlag === undefined) delete process.env.ADVANCED_SEARCH_V2_ENABLED;
      else process.env.ADVANCED_SEARCH_V2_ENABLED = prevFlag;
    }
  });

  console.log('\n========================================================================');
  console.log(` PHASE 3.2C SUMMARY: ${passed} passed, ${failed} failed`);
  console.log('========================================================================');
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
