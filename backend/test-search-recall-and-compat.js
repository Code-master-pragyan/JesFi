'use strict';

/**
 * JesFi Phase 2C.4 — Recall Remediations (6A-6E), Client Capability Negotiation (17A),
 * and Stage 2 Fresh Parent Hydration Revalidation (17C) Test Suite
 *
 * Strictly offline using searchTestHarness. Zero MongoDB or network connections.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { createIsolatedSearchContext } = require('./fixtures/searchTestHarness');
const { TOWN_IDS, SHOP_IDS, PRODUCT_IDS, buildSyntheticCatalog } = require('./fixtures/syntheticSearchCatalog');
const { ENRICHMENT_VERSION, buildEnrichmentFingerprint } = require('./src/search/enrichment/enrichmentService');
const { TAXONOMY_VERSION } = require('./src/search/taxonomy/taxonomyService');
const { SEARCH_CAPABILITY_HEADER, CURRENT_SEARCH_CONTRACT_VERSION } = require('./src/search/retrieval/searchConfig');

let passed = 0;
let failed = 0;

async function runAsync(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  [FAIL] ${name} -> ${err.stack || err.message}`);
  }
}

async function withEnv(overrides, fn) {
  const saved = {};
  for (const [k, v] of Object.entries(overrides)) {
    saved[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return await fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

async function main() {
  console.log('========================================================================');
  console.log(' JESFI PHASE 2C.4 — RECALL 6A-6E, CAPABILITY CONTRACT & 17C SUITE');
  console.log('========================================================================\n');

  const catalog = buildSyntheticCatalog({ validateSchemas: true });
  const ctx = createIsolatedSearchContext(catalog);
  const tId = TOWN_IDS.MANGALDAI.toString();

  // ------------------------------------------------------------------------
  // 1. Adversarial Recall Suite (6A-6E) from separate search-adversarial-2c4.json
  // ------------------------------------------------------------------------
  console.log('--- 1. Adversarial 6A-6E Recall & Phrase Integrity Suite ---');
  const advDs = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'search-adversarial-2c4.json'), 'utf8'));

  await withEnv({ ADVANCED_SEARCH_V2_ENABLED: 'true' }, async () => {
    for (const c of advDs.cases) {
      await runAsync(`${c.id}: "${c.query}" recalls expected targets without false exclusions`, async () => {
        const res = await ctx.dispatch('GET', `/api/products?townId=${tId}&search=${encodeURIComponent(c.query)}&limit=30`, {
          [SEARCH_CAPABILITY_HEADER]: CURRENT_SEARCH_CONTRACT_VERSION
        });
        assert.strictEqual(res.status, 200);
        const ids = res.body.data.map((p) => String(p.id));
        for (const reqId of c.mustContainIds) {
          assert(ids.includes(reqId), `Missing expected ${reqId} for "${c.query}". Got: ${JSON.stringify(ids)}`);
        }
        for (const badId of c.mustExcludeIds) {
          assert(!ids.includes(badId), `Forbidden ${badId} leaked into "${c.query}"`);
        }
      });
    }
  });

  // ------------------------------------------------------------------------
  // 2. Section 17A — Old Play Store APK Compatibility & Capability Header
  // ------------------------------------------------------------------------
  console.log('\n--- 2. Section 17A Client Capability Contract Negotiation ---');

  const varId1L = new mongoose.Types.ObjectId();
  const varProd = await ctx.mocks.ProductMock.create({
    name: 'Amul Special Toned 2C4 Milk',
    category: 'Dairy',
    description: 'Fresh pure milk',
    unit: '500 ml',
    retailPrice: 38,
    wholesalePrice: 32,
    price: 38,
    stock: 20,
    isAvailable: true,
    shop: SHOP_IDS.KIRANA_MANGALDAI,
    town: TOWN_IDS.MANGALDAI,
    catalogSource: 'merchant_catalog',
    variants: [
      { label: '500 ml', price: 38, stock: 10 },
      { _id: varId1L, label: '1 L', price: 72, stock: 5 }
    ],
    searchMeta: {
      taxonomyVersion: TAXONOMY_VERSION,
      enrichmentVersion: ENRICHMENT_VERSION,
      primaryTaxonomyId: 'grocery.dairy.milk',
      taxonomyIds: ['grocery.dairy.milk'],
      brand: 'Amul',
      source: 'deterministic_enrichment',
      isStale: false
    }
  });
  varProd.searchMeta.inputFingerprint = buildEnrichmentFingerprint(varProd);

  // Explicit 4-case capability routing matrix:
  // 1) Flag false + 2c3 -> legacy
  // 2) Flag true + missing header -> legacy
  // 3) Flag true + unsupported capability -> legacy
  // 4) Flag true + 2c3 -> advanced + searchMatchMeta
  await withEnv({ ADVANCED_SEARCH_V2_ENABLED: 'false' }, async () => {
    await runAsync('17A.1 Flag false + compatible 2c3 header still serves legacy search cleanly (no searchMatchMeta, no V2 constraint filter)', async () => {
      const r = await ctx.dispatch('GET', `/api/products?townId=${tId}&search=${encodeURIComponent('biscuits under 50')}&limit=30`, {
        [SEARCH_CAPABILITY_HEADER]: CURRENT_SEARCH_CONTRACT_VERSION
      });
      assert.strictEqual(r.status, 200);
      assert(r.body.data.every((p) => p.searchMatchMeta === undefined), 'Flag false must never emit searchMatchMeta');
      assert(r.body.data.some((p) => Number(p.price) >= 50), 'Legacy search runs when flag is false');

      const s = await ctx.dispatch('GET', `/api/products/suggestions?townId=${tId}&q=${encodeURIComponent('biskut')}`, {
        [SEARCH_CAPABILITY_HEADER]: CURRENT_SEARCH_CONTRACT_VERSION
      });
      assert.strictEqual(s.status, 200);
    });
  });

  await withEnv({
    ADVANCED_SEARCH_V2_ENABLED: 'true'
  }, async () => {
    await runAsync('17A.2 Flag true + older client without capability header routes strictly to LEGACY search (not V2)', async () => {
      // Check both search routes & variant mismatch protection: legacy never uses V2 constraint/variant ranking
      const rMilk = await ctx.dispatch('GET', `/api/products?townId=${tId}&search=${encodeURIComponent('milk 1L under 80')}&limit=30`);
      assert.strictEqual(rMilk.status, 200);
      const hit = rMilk.body.data.find((p) => p.id === String(varProd._id));
      assert(hit, 'Legacy returns generic milk match');
      assert.strictEqual(hit.searchMatchMeta, undefined, 'Legacy path omits searchMatchMeta');

      // Conclusive proof that legacy executed instead of V2: "biscuits under 50" retains legacy items >= 50 and "gakhir" returns 0 on legacy!
      const rLegPrice = await ctx.dispatch('GET', `/api/products?townId=${tId}&search=${encodeURIComponent('biscuits under 50')}&limit=30`);
      assert(rLegPrice.body.data.some((p) => Number(p.price) >= 50), 'Missing capability MUST route to legacy search when flag is true');

      const rSuggNoHeader = await ctx.dispatch('GET', `/api/products/suggestions?townId=${tId}&q=${encodeURIComponent('gakhir')}`);
      assert.strictEqual(rSuggNoHeader.status, 200);
      assert.strictEqual(rSuggNoHeader.body.data.length, 0, 'Older client without 2c3 capability executes legacy suggestions (no V2 Assamese alias gakhir)');
    });

    await runAsync('17A.3 Flag true + unsupported capability (legacy / 1.0 / 999) routes strictly to LEGACY search', async () => {
      for (const badVer of ['legacy', '1.0', '2c2', '999']) {
        const r = await ctx.dispatch('GET', `/api/products?townId=${tId}&search=${encodeURIComponent('biscuits under 50')}&limit=30`, {
          [SEARCH_CAPABILITY_HEADER]: badVer
        });
        assert.strictEqual(r.status, 200);
        assert(r.body.data.every((p) => p.searchMatchMeta === undefined), `Unsupported '${badVer}' must omit searchMatchMeta`);
        assert(r.body.data.some((p) => Number(p.price) >= 50), `Unsupported '${badVer}' must execute legacy search`);
      }
    });

    await runAsync('17A.4 Flag true + compatible client (X-JesFi-Search-Contract: 2c3) executes Advanced V2 with matched-selection metadata', async () => {
      const r = await ctx.dispatch('GET', `/api/products?townId=${tId}&search=${encodeURIComponent('milk 1L under 80')}&limit=30`, {
        [SEARCH_CAPABILITY_HEADER]: CURRENT_SEARCH_CONTRACT_VERSION
      });
      assert.strictEqual(r.status, 200);
      const hit = r.body.data.find((p) => p.id === String(varProd._id));
      assert(hit && hit.searchMatchMeta, 'Compatible 2c3 client receives searchMatchMeta');
      assert.strictEqual(hit.searchMatchMeta.matchedPrice, 72);
      assert.strictEqual(hit.searchMatchMeta.matchedVariantLabel, '1 L');

      const s = await ctx.dispatch('GET', `/api/products/suggestions?townId=${tId}&q=Nivia`, {
        [SEARCH_CAPABILITY_HEADER]: CURRENT_SEARCH_CONTRACT_VERSION
      });
      assert.strictEqual(s.status, 200);
      assert(s.body.data.some((x) => /Nivea/i.test(x.name)), 'Compatible 2c3 client gets Advanced V2 typo suggestions');
    });
  });

  // ------------------------------------------------------------------------
  // 3. Section 17C — Stage 2 Hydration Live Parent Revalidation (No N+1!)
  // ------------------------------------------------------------------------
  console.log('\n--- 3. Section 17C Live Parent Revalidation During Stage 2 Hydration ---');

  await withEnv({ ADVANCED_SEARCH_V2_ENABLED: 'true' }, async () => {
    await runAsync('17C.1 Shop deactivated after Stage 1 cursor scan is excluded cleanly during Stage 2 hydration with O(1) queries', async () => {
      const tempShopId = new mongoose.Types.ObjectId();
      await ctx.mocks.ShopMock.create({
        _id: tempShopId,
        name: 'Temp Toggle Kirana Store',
        category: 'Grocery',
        town: TOWN_IDS.MANGALDAI,
        isActive: true,
        isAcceptingOrders: true,
        location: { type: 'Point', coordinates: [92.03, 26.44] }
      });

      const tempProd = await ctx.mocks.ProductMock.create({
        name: 'Temp Shop Special Alphonso Mango Juice',
        category: 'Beverages',
        description: 'Pure mango fruit drink',
        unit: '1 L',
        retailPrice: 65,
        price: 65,
        stock: 15,
        isAvailable: true,
        shop: tempShopId,
        town: TOWN_IDS.MANGALDAI,
        catalogSource: 'merchant_catalog',
        searchMeta: {
          taxonomyVersion: TAXONOMY_VERSION,
          enrichmentVersion: ENRICHMENT_VERSION,
          primaryTaxonomyId: 'beverages.cold_drinks_juices.fruit_juices',
          taxonomyIds: ['beverages.cold_drinks_juices.fruit_juices'],
          source: 'deterministic_enrichment'
        }
      });

      let toggled = false;
      ctx.setSearchCursorHook({
        onCursorExhausted() {
          if (!toggled) {
            toggled = true;
            const shopRow = ctx.stores.shops.find((s) => String(s._id) === String(tempShopId));
            if (shopRow) shopRow.isActive = false;
          }
        }
      });

      ctx.telemetry.reset();
      const res = await ctx.dispatch('GET', `/api/products?townId=${tId}&search=${encodeURIComponent('mango fruit drink')}&limit=30`, {
        [SEARCH_CAPABILITY_HEADER]: CURRENT_SEARCH_CONTRACT_VERSION
      });
      ctx.setSearchCursorHook(null);

      assert.strictEqual(toggled, true, 'Hook must have toggled shop inactive mid-request between Stage 1 and Stage 2');
      assert.strictEqual(res.status, 200);
      assert(!res.body.data.some((p) => p.id === String(tempProd._id)), 'Deactivated parent shop product must be dropped in Stage 2');
      // Verify O(1) bounded queries rather than per-product N+1 queries
      assert.ok(ctx.telemetry.findCalls <= 6, `Expected bounded parent queries without N+1, got findCalls=${ctx.telemetry.findCalls}`);
    });
  });

  console.log('\n========================================================================');
  console.log(` PHASE 2C.4 RECALL & COMPAT SUMMARY: ${passed} passed, ${failed} failed`);
  console.log('========================================================================');

  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
