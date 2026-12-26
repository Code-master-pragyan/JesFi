'use strict';

/**
 * Isolated Phase 2B.1 Taxonomy, Alias, SearchMeta Schema & Write Security Tests
 *
 * Strictly offline: mocks Mongoose DB connections and uses isolated fixtures only.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

const Product = require('./src/models/Product');
const { RAW_TAXONOMY_NODES, TAXONOMY_VERSION } = require('./src/search/taxonomy/productTaxonomy');
const taxonomyService = require('./src/search/taxonomy/taxonomyService');
const {
  getTaxonomyVersion,
  listTaxonomyNodes,
  getTaxonomyStats,
  getTaxonomyNode,
  getTaxonomyChildren,
  getTaxonomyAncestors,
  getTaxonomyDescendants,
  isDescendantOf,
  resolveTaxonomyAlias,
  validateTaxonomy,
  getOccasionExtensionPoints
} = taxonomyService;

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
    console.error(`  [FAIL] [${group}] ${name} -> ${err.message}`);
    failed += 1;
  }
}

async function itAsync(group, name, fn) {
  try {
    await fn();
    console.log(`  [PASS] [${group}] ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`  [FAIL] [${group}] ${name} -> ${err.message}`);
    failed += 1;
  }
}

(async () => {
  console.log('====================================================================');
  console.log(' JESFI SEARCH PHASE 2B.1 — TAXONOMY & SEARCHMETA TEST SUITE');
  console.log('====================================================================\n');

  // ------------------------------------------------------------------
  // 1. TAXONOMY HIERARCHY & IMMUTABILITY
  // ------------------------------------------------------------------
  console.log('--- 1. Taxonomy Hierarchy & Lookup Utilities ---');

  itSync('HIERARCHY', 'Production taxonomy definition passes validateTaxonomy() with zero errors and immutable nodes', () => {
    const validation = validateTaxonomy();
    assert.strictEqual(validation.valid, true, validation.errors.join('; '));
    assert.strictEqual(getTaxonomyVersion(), TAXONOMY_VERSION);
    assert(Object.isFrozen(RAW_TAXONOMY_NODES));
    assert(Object.isFrozen(RAW_TAXONOMY_NODES[0]));
    const stats = getTaxonomyStats();
    assert(stats.nodeCount >= 60 && stats.maxDepth === 3, `Expected practical depth=3 taxonomy, got count=${stats.nodeCount}, depth=${stats.maxDepth}`);
  });

  itSync('HIERARCHY', 'getTaxonomyNode, getTaxonomyChildren, getTaxonomyAncestors, getTaxonomyDescendants, isDescendantOf work deterministically', () => {
    const root = getTaxonomyNode('beauty');
    assert(root && root.nodeType === 'root' && root.parentId === null);

    const beautyKids = getTaxonomyChildren('beauty');
    assert.deepStrictEqual(beautyKids.map((k) => k.id), ['beauty.hair_care', 'beauty.personal_care', 'beauty.skin_care']);

    const ancestors = getTaxonomyAncestors('beauty.skin_care.moisturizers');
    assert.deepStrictEqual(ancestors.map((a) => a.id), ['beauty.skin_care', 'beauty']);

    const skinDescendants = getTaxonomyDescendants('beauty.skin_care');
    assert(skinDescendants.length === 9);
    assert(skinDescendants.some((n) => n.id === 'beauty.skin_care.moisturizers'));
    assert(skinDescendants.some((n) => n.id === 'beauty.skin_care.face_wash'));
    // Must be deterministically sorted by id
    const sortedIds = [...skinDescendants.map((n) => n.id)].sort((a, b) => a.localeCompare(b));
    assert.deepStrictEqual(skinDescendants.map((n) => n.id), sortedIds);

    assert.strictEqual(isDescendantOf('beauty.skin_care.moisturizers', 'beauty'), true);
    assert.strictEqual(isDescendantOf('beauty.skin_care.moisturizers', 'grocery'), false);
    assert.strictEqual(isDescendantOf('beauty', 'beauty'), false);
  });

  itSync('HIERARCHY', 'Safe handling of unknown IDs and malformed inputs without throwing', () => {
    assert.strictEqual(getTaxonomyNode('does.not.exist'), null);
    assert.strictEqual(getTaxonomyNode(null), null);
    assert.deepStrictEqual(getTaxonomyChildren('does.not.exist'), []);
    assert.deepStrictEqual(getTaxonomyAncestors(''), []);
    assert.deepStrictEqual(getTaxonomyDescendants(undefined), []);
    assert.strictEqual(isDescendantOf('beauty.skin_care', null), false);
    assert.strictEqual(getTaxonomyNode('unclassified.unknown')?.nodeType, 'leaf');
  });

  // ------------------------------------------------------------------
  // 2. TAXONOMY VALIDATION ENGINE
  // ------------------------------------------------------------------
  console.log('\n--- 2. Taxonomy Validation Rules ---');

  itSync('VALIDATION', 'Rejects duplicate IDs, invalid ID format, missing parents, self-parents, cycles, empty labels, wrong version, and invalid aliases', () => {
    const dup = validateTaxonomy([
      { id: 'a', label: 'A', parentId: null, nodeType: 'root', aliases: [], taxonomyVersion: TAXONOMY_VERSION },
      { id: 'a', label: 'A2', parentId: null, nodeType: 'root', aliases: [], taxonomyVersion: TAXONOMY_VERSION }
    ], {});
    assert.strictEqual(dup.valid, false);
    assert(dup.errors.some((e) => e.includes('Duplicate taxonomy ID')));

    const badFormat = validateTaxonomy([
      { id: 'Skin Care', label: 'Skin', parentId: null, nodeType: 'root', aliases: [], taxonomyVersion: TAXONOMY_VERSION }
    ], {});
    assert.strictEqual(badFormat.valid, false);
    assert(badFormat.errors.some((e) => e.includes('Invalid taxonomy ID format')));

    const missingParent = validateTaxonomy([
      { id: 'beauty.face', label: 'Face', parentId: 'beauty', nodeType: 'leaf', aliases: [], taxonomyVersion: TAXONOMY_VERSION }
    ], {});
    assert.strictEqual(missingParent.valid, false);
    assert(missingParent.errors.some((e) => e.includes('missing parentId')));

    const selfParent = validateTaxonomy([
      { id: 'a', label: 'A', parentId: 'a', nodeType: 'category', aliases: [], taxonomyVersion: TAXONOMY_VERSION }
    ], {});
    assert.strictEqual(selfParent.valid, false);
    assert(selfParent.errors.some((e) => e.includes('own parent')));

    const cycle = validateTaxonomy([
      { id: 'a', label: 'A', parentId: 'b', nodeType: 'category', aliases: [], taxonomyVersion: TAXONOMY_VERSION },
      { id: 'b', label: 'B', parentId: 'a', nodeType: 'category', aliases: [], taxonomyVersion: TAXONOMY_VERSION }
    ], {});
    assert.strictEqual(cycle.valid, false);
    assert(cycle.errors.some((e) => e.includes('Cycle detected')));

    const badMeta = validateTaxonomy([
      { id: 'a', label: ' ', parentId: null, nodeType: 'bogus', aliases: [''], taxonomyVersion: '0.0.0' }
    ], {});
    assert.strictEqual(badMeta.valid, false);
    assert(badMeta.errors.length >= 4);

    const unannotatedConflict = validateTaxonomy(
      [
        { id: 'food', label: 'Food', parentId: null, nodeType: 'root', aliases: [], taxonomyVersion: TAXONOMY_VERSION },
        { id: 'food.cooking_oil', label: 'Cooking Oil', parentId: 'food', nodeType: 'leaf', aliases: [], taxonomyVersion: TAXONOMY_VERSION },
        { id: 'hair', label: 'Hair', parentId: null, nodeType: 'root', aliases: [], taxonomyVersion: TAXONOMY_VERSION },
        { id: 'hair.hair_oil', label: 'Hair Oil', parentId: 'hair', nodeType: 'leaf', aliases: [], taxonomyVersion: TAXONOMY_VERSION }
      ],
      {
        exactEquivalents: [
          { alias: 'oil', canonicalTerm: 'cooking oil', taxonomyIds: ['food.cooking_oil'] },
          { alias: 'oil', canonicalTerm: 'hair oil', taxonomyIds: ['hair.hair_oil'] }
        ],
        ambiguousTerms: []
      }
    );
    assert.strictEqual(unannotatedConflict.valid, false);
    assert(unannotatedConflict.errors.some((e) => e.includes('without explicit ambiguousTerms')));
  });

  // ------------------------------------------------------------------
  // 3. SEMANTIC SEPARATION RULES
  // ------------------------------------------------------------------
  console.log('\n--- 3. Semantic Separation Rules ---');

  itSync('SEMANTIC', 'Separates parent-child dairy hierarchy from true synonyms, oils, tea/tea-tree, fan/infant, brands, and occasions', () => {
    const dairyDescendants = getTaxonomyDescendants('grocery.dairy').map((n) => n.id);
    assert(dairyDescendants.includes('grocery.dairy.milk') && dairyDescendants.includes('grocery.dairy.cheese') && dairyDescendants.includes('grocery.dairy.paneer'));

    const milkAlias = resolveTaxonomyAlias('milk');
    assert(!milkAlias.taxonomyIds.includes('grocery.dairy.cheese'));
    assert(!milkAlias.taxonomyIds.includes('grocery.dairy.paneer'));
    assert(milkAlias.excludedPhraseContexts.includes('milk chocolate'));

    const cookingOil = resolveTaxonomyAlias('cooking oil');
    const hairOil = resolveTaxonomyAlias('hair oil');
    assert.deepStrictEqual(cookingOil.taxonomyIds, ['grocery.staples.cooking_oils']);
    assert.deepStrictEqual(hairOil.taxonomyIds, ['beauty.hair_care.hair_oil']);

    const teaTreeWash = resolveTaxonomyAlias('tea tree face wash');
    assert.deepStrictEqual(teaTreeWash.taxonomyIds, ['beauty.skin_care.face_wash']);
    const beverageTea = resolveTaxonomyAlias('tea');
    assert(beverageTea.excludedPhraseContexts.includes('tea tree'));

    const infantLotion = resolveTaxonomyAlias('infant lotion');
    assert.deepStrictEqual(infantLotion.taxonomyIds, ['baby_care.essentials.baby_skincare']);
    assert(!infantLotion.taxonomyIds.includes('electronics.appliances.fans'));

    const occasions = getOccasionExtensionPoints();
    assert(Array.isArray(occasions.occasionIntents.breakfast) && Array.isArray(occasions.occasionIntents.tea_time_snacks));
    assert(!resolveTaxonomyAlias('tea').taxonomyIds.includes('grocery.snacks_bakery.biscuits_cookies'));
    assert.strictEqual(resolveTaxonomyAlias('spf 50').matched, false, 'Attributes must not resolve as taxonomy categories');
  });

  // ------------------------------------------------------------------
  // 4. MULTILINGUAL & AMBIGUOUS ALIAS RESOLUTION
  // ------------------------------------------------------------------
  console.log('\n--- 4. Multilingual & Ambiguous Aliases ---');

  itSync('ALIASES', 'Supports English, Hindi/Assamese Unicode, verified transliterations, ambiguous "oil", and unverified review candidates', () => {
    assert.deepStrictEqual(resolveTaxonomyAlias('Skin Care').taxonomyIds, ['beauty.skin_care']);
    assert.deepStrictEqual(resolveTaxonomyAlias('moisturiser').taxonomyIds, ['beauty.skin_care.moisturizers']);
    assert.deepStrictEqual(resolveTaxonomyAlias('doodh').taxonomyIds, ['grocery.dairy.milk']);
    assert.deepStrictEqual(resolveTaxonomyAlias('gakhir').taxonomyIds, ['grocery.dairy.milk']);
    assert.deepStrictEqual(resolveTaxonomyAlias('গাখীৰ').taxonomyIds, ['grocery.dairy.milk']);
    assert.deepStrictEqual(resolveTaxonomyAlias('दूध').taxonomyIds, ['grocery.dairy.milk']);
    assert.deepStrictEqual(resolveTaxonomyAlias('দही'.normalize('NFC')).matched, false); // Bengali/Assamese script variant not claimed without entry
    assert.deepStrictEqual(resolveTaxonomyAlias('दही').taxonomyIds, ['grocery.dairy.curd_yogurt']);
    assert.deepStrictEqual(resolveTaxonomyAlias('বিলাহী').taxonomyIds, ['fresh_produce.vegetables.fresh_vegetables']);
    assert.deepStrictEqual(resolveTaxonomyAlias('bilahi').taxonomyIds, ['fresh_produce.vegetables.fresh_vegetables']);
    assert.deepStrictEqual(resolveTaxonomyAlias('mithatel').taxonomyIds, ['grocery.staples.cooking_oils']);
    assert.deepStrictEqual(resolveTaxonomyAlias('মিঠাতেল').taxonomyIds, ['grocery.staples.cooking_oils']);
    assert.deepStrictEqual(resolveTaxonomyAlias('pankha').taxonomyIds, ['electronics.appliances.fans']);
    assert.deepStrictEqual(resolveTaxonomyAlias('पंखा').taxonomyIds, ['electronics.appliances.fans']);

    const oil = resolveTaxonomyAlias('oil');
    assert.strictEqual(oil.ambiguous, true);
    assert.deepStrictEqual(oil.taxonomyIds, []);
    assert(oil.ambiguityCandidates.includes('grocery.staples.cooking_oils'));
    assert(oil.ambiguityCandidates.includes('beauty.hair_care.hair_oil'));

    const saul = resolveTaxonomyAlias('saul');
    assert.strictEqual(saul.verified, false);
    assert.strictEqual(saul.requiresReview, true);
    assert.strictEqual(saul.matched, false);
    assert.deepStrictEqual(saul.taxonomyIds, []);

    const unknown = resolveTaxonomyAlias('helicopter rotor');
    assert.strictEqual(unknown.matched, false);
    assert.strictEqual(unknown.ambiguous, false);
  });

  // ------------------------------------------------------------------
  // 5. PRODUCT SCHEMA SEARCHMETA COMPATIBILITY & CONSTRAINTS
  // ------------------------------------------------------------------
  console.log('\n--- 5. Product Schema Compatibility & SearchMeta Validation ---');

  itSync('SCHEMA', 'Legacy Product without searchMeta validates cleanly with undefined searchMeta (no empty subdoc/arrays added)', () => {
    const legacyProd = new Product({
      shop: SHOP_IDS.KIRANA_MANGALDAI,
      town: TOWN_IDS.MANGALDAI,
      name: 'Legacy Loose Rice 1kg',
      category: 'Grocery',
      retailPrice: 65,
      wholesalePrice: 50,
      stock: 20
    });
    const err = legacyProd.validateSync();
    assert.strictEqual(err, undefined);
    const obj = legacyProd.toObject();
    assert.strictEqual(obj.searchMeta, undefined, 'Must NOT inject default empty searchMeta on legacy records');
    assert.strictEqual(obj.catalogSource, 'merchant_catalog');
    assert.strictEqual(obj.category, 'Grocery');
  });

  itSync('SCHEMA', 'Valid optional searchMeta validates cleanly without auto _id and keeps operational fields unchanged', () => {
    const enriched = new Product({
      shop: SHOP_IDS.PHARMACY_MANGALDAI,
      town: TOWN_IDS.MANGALDAI,
      name: 'Minimalist Sunscreen SPF 50',
      category: 'Pharmacy',
      retailPrice: 399,
      wholesalePrice: 310,
      stock: 12,
      searchMeta: {
        taxonomyIds: ['beauty.skin_care.sunscreens'],
        primaryTaxonomyId: 'beauty.skin_care.sunscreens',
        brand: 'Minimalist',
        productType: 'sunscreen',
        aliases: ['sunscreen spf 50', 'sunblock'],
        tags: ['uva uvb'],
        attributes: [{ key: 'spf', value: '50' }],
        taxonomyVersion: TAXONOMY_VERSION,
        enrichmentVersion: '2026-12.1',
        source: 'deterministic_enrichment',
        confidence: 0.92,
        isManuallyVerified: false,
        updatedAt: new Date('2026-12-24T00:00:00.000Z')
      }
    });
    assert.strictEqual(enriched.validateSync(), undefined);
    const obj = enriched.toObject();
    assert.strictEqual(obj.searchMeta._id, undefined, 'searchMeta subdocument must not auto-generate _id');
    assert.strictEqual(obj.searchMeta.attributes[0]._id, undefined, 'attribute subdocuments must not auto-generate _id');
    assert.strictEqual(obj.category, 'Pharmacy', 'Legacy Product.category must remain untouched');
    assert.strictEqual(obj.retailPrice, 399);
    assert.strictEqual(obj.stock, 12);
    assert.strictEqual(obj.catalogSource, 'merchant_catalog');
  });

  itSync('SCHEMA', 'Rejects invalid taxonomyIds, exceeded limits, invalid confidence, and invalid provenance source', () => {
    const mk = (searchMeta) =>
      new Product({
        shop: SHOP_IDS.KIRANA_MANGALDAI,
        town: TOWN_IDS.MANGALDAI,
        name: 'Validation Probe',
        category: 'Grocery',
        retailPrice: 50,
        wholesalePrice: 40,
        searchMeta
      }).validateSync();

    assert(mk({ primaryTaxonomyId: 'Invalid Space ID' })?.errors['searchMeta.primaryTaxonomyId']);
    assert(mk({ taxonomyIds: Array(9).fill('grocery.dairy.milk') })?.errors['searchMeta.taxonomyIds']);
    assert(mk({ aliases: Array(21).fill('alias') })?.errors['searchMeta.aliases']);
    assert(mk({ tags: Array(21).fill('tag') })?.errors['searchMeta.tags']);
    assert(mk({ attributes: Array(13).fill({ key: 'k', value: 'v' }) })?.errors['searchMeta.attributes']);
    assert(mk({ confidence: 1.5 })?.errors['searchMeta.confidence']);
    assert(mk({ confidence: -0.2 })?.errors['searchMeta.confidence']);
    assert(mk({ source: 'untrusted_source' })?.errors['searchMeta.source']);
    assert(mk({ brand: 'x'.repeat(85) })?.errors['searchMeta.brand']);
  });

  // ------------------------------------------------------------------
  // 6. TAXONOMY EVALUATION FIXTURES VERIFICATION
  // ------------------------------------------------------------------
  console.log('\n--- 6. Taxonomy Evaluation Fixtures Verification ---');

  itSync('FIXTURES', 'All expected taxonomy IDs in taxonomy-eval-fixtures.json resolve cleanly in taxonomy v2026-12.1', () => {
    const fixtureFile = path.join(__dirname, 'fixtures', 'taxonomy-eval-fixtures.json');
    const raw = JSON.parse(fs.readFileSync(fixtureFile, 'utf8'));
    assert.strictEqual(raw.taxonomyVersion, TAXONOMY_VERSION);
    assert(raw.items.length >= 22);

    for (const item of raw.items) {
      if (item.expectedPrimaryTaxonomyId) {
        assert(getTaxonomyNode(item.expectedPrimaryTaxonomyId), `Unknown primaryTaxonomyId in ${item.fixtureId}: ${item.expectedPrimaryTaxonomyId}`);
      }
      for (const tid of (item.expectedTaxonomyIds || [])) {
        assert(getTaxonomyNode(tid), `Unknown expectedTaxonomyId in ${item.fixtureId}: ${tid}`);
      }
      for (const cid of (item.ambiguousCandidates || [])) {
        assert(getTaxonomyNode(cid), `Unknown ambiguousCandidate in ${item.fixtureId}: ${cid}`);
      }
    }

    const cadbury = raw.items.find((i) => i.fixtureId === 'TX13');
    const teaTree = raw.items.find((i) => i.fixtureId === 'TX17');
    const infant = raw.items.find((i) => i.fixtureId === 'TX19');
    assert.strictEqual(cadbury.expectedPrimaryTaxonomyId, 'grocery.snacks_bakery.chocolates_sweets');
    assert.strictEqual(teaTree.expectedPrimaryTaxonomyId, 'beauty.skin_care.face_wash');
    assert.strictEqual(infant.expectedPrimaryTaxonomyId, 'baby_care.essentials.baby_skincare');
  });

  // ------------------------------------------------------------------
  // 7. WRITE SECURITY & PUBLIC API SERIALIZATION ISOLATION
  // ------------------------------------------------------------------
  console.log('\n--- 7. Metadata Write Security & Public API Compatibility ---');

  await itAsync('SECURITY', 'POST / PATCH /api/products block unauthorized searchMeta & dotted injection while public responses omit searchMeta', async () => {
    const catalog = buildSyntheticCatalog({ validateSchemas: false });
    // Attach realistic searchMeta on one fixture product to prove public endpoints strip it cleanly
    const milkFixture = catalog.products.find((p) => String(p._id) === PRODUCT_IDS.MILK_COW_1L_KIRANA);
    milkFixture.searchMeta = {
      taxonomyIds: ['grocery.dairy.milk'],
      primaryTaxonomyId: 'grocery.dairy.milk',
      source: 'manual_review',
      confidence: 0.99,
      taxonomyVersion: TAXONOMY_VERSION
    };

    const ctx = createIsolatedSearchContext(catalog);
    const mgrAuth = ctx.makeAuthHeader(USER_IDS.MANAGER_MANGALDAI);
    const custAuth = ctx.makeAuthHeader(USER_IDS.CUSTOMER_1);

    // 1. POST attempt injecting searchMeta
    const postRes = await ctx.dispatch('POST', '/api/products', mgrAuth, {
      shop: SHOP_IDS.KIRANA_MANGALDAI,
      name: 'Merchant Honest Oats 500g',
      category: 'Grocery',
      retailPrice: 120,
      wholesalePrice: 95,
      stock: 10,
      searchMeta: {
        primaryTaxonomyId: 'beauty.skin_care.moisturizers',
        source: 'manual_review',
        confidence: 1.0
      }
    });
    assert.strictEqual(postRes.status, 201);
    const createdRaw = ctx.stores.products.find((p) => p.name === 'Merchant Honest Oats 500g');
    assert(createdRaw.searchMeta && typeof createdRaw.searchMeta === 'object');
    assert.strictEqual(createdRaw.searchMeta.primaryTaxonomyId, 'grocery.breakfast_packaged.oats', 'POST /api/products must ignore caller-supplied primaryTaxonomyId');
    assert.strictEqual(createdRaw.searchMeta.source, 'deterministic_enrichment', 'POST /api/products must ignore caller-supplied source');
    assert.strictEqual(createdRaw.searchMeta.isManuallyVerified, false);
    assert.strictEqual(postRes.body.data.searchMeta, undefined);
    assert.strictEqual(postRes.body.data.wholesalePrice, 95, 'Merchant wholesale pricing contract preserved');

    // 2. PATCH attempt injecting searchMeta & dotted searchMeta.brand
    const patchRes = await ctx.dispatch('PATCH', `/api/products/${PRODUCT_IDS.MILK_COW_1L_KIRANA}`, mgrAuth, {
      stock: 30,
      searchMeta: { primaryTaxonomyId: 'electronics.appliances.fans', source: 'manual_review' },
      'searchMeta.brand': 'HijackedBrand'
    });
    assert.strictEqual(patchRes.status, 200);
    const updatedStored = ctx.stores.products.find((p) => String(p._id) === PRODUCT_IDS.MILK_COW_1L_KIRANA);
    assert.strictEqual(updatedStored.stock, 30);
    assert.strictEqual(updatedStored.searchMeta.primaryTaxonomyId, 'grocery.dairy.milk', 'PATCH must NOT overwrite protected searchMeta');
    assert.strictEqual(updatedStored.searchMeta.brand, undefined);
    assert.strictEqual(patchRes.body.data.searchMeta, undefined);

    // 3. Public GET /api/products (search & non-search), /suggestions, /:id, and /api/wishlist never expose searchMeta
    const searchRes = await ctx.dispatch('GET', `/api/products?search=milk&townId=${TOWN_IDS.MANGALDAI}`);
    const listRes = await ctx.dispatch('GET', `/api/products?townId=${TOWN_IDS.MANGALDAI}`);
    const sugRes = await ctx.dispatch('GET', `/api/products/suggestions?q=milk&townId=${TOWN_IDS.MANGALDAI}`);
    const pdpRes = await ctx.dispatch('GET', `/api/products/${PRODUCT_IDS.MILK_COW_1L_KIRANA}`);

    await ctx.dispatch('POST', '/api/wishlist', custAuth, { productId: PRODUCT_IDS.MILK_COW_1L_KIRANA });
    const wlRes = await ctx.dispatch('GET', '/api/wishlist', custAuth);

    for (const payload of [searchRes.body, listRes.body, sugRes.body, pdpRes.body, wlRes.body]) {
      const jsonStr = JSON.stringify(payload);
      assert(!jsonStr.includes('searchMeta'), 'Public endpoint must NOT expose internal searchMeta');
      assert(!jsonStr.includes('manual_review'), 'Public endpoint must NOT expose internal provenance enum');
    }
  });

  console.log('\n====================================================================');
  console.log(` TAXONOMY & METADATA SUMMARY: ${passed} passed, ${failed} failed`);
  console.log('====================================================================');
  if (failed > 0) process.exit(1);
})();
