'use strict';

/**
 * PHASE 2A.1 ISOLATED SEARCH REGRESSION & CONTRACT TEST SUITE
 *
 * Strictly offline & non-destructive:
 * - Zero production source edits, zero DB connections, zero network calls.
 * - Separates Regression Suite (existing behavior & contracts) from Known Defect Suite (reproducible existing issues).
 */

const assert = require('assert');
const http = require('http');
const https = require('https');
const mongoose = require('mongoose');

const {
  createIsolatedSearchContext,
  matchMongoFilter
} = require('./fixtures/searchTestHarness');
const {
  TOWN_IDS,
  SHOP_IDS,
  USER_IDS,
  PRODUCT_IDS,
  CUSTOMER_COORDS,
  buildSyntheticCatalog,
  buildStressCatalog
} = require('./fixtures/syntheticSearchCatalog');

const stats = {
  passed: 0,
  failed: 0,
  expectedFail: 0,
  unexpectedPass: 0
};

function reportPass(suite, name) {
  stats.passed += 1;
  console.log(`  [PASS] [${suite}] ${name}`);
}

function reportFail(suite, name, err) {
  stats.failed += 1;
  console.error(`  [FAIL] [${suite}] ${name} -> ${err.message || err}`);
}

function it(suite, name, fn) {
  try {
    fn();
    reportPass(suite, name);
  } catch (err) {
    reportFail(suite, name, err);
  }
}

async function itAsync(suite, name, fn) {
  try {
    await fn();
    reportPass(suite, name);
  } catch (err) {
    reportFail(suite, name, err);
  }
}

async function expectedDefect(defectId, description, fnReproducesDefect) {
  try {
    const reproduced = await fnReproducesDefect();
    if (reproduced) {
      stats.expectedFail += 1;
      console.log(`  [EXPECTED_FAIL] [${defectId}] ${description}`);
    } else {
      stats.unexpectedPass += 1;
      console.error(`  [UNEXPECTED_PASS] [${defectId}] Defect did NOT reproduce as expected: ${description}`);
    }
  } catch (err) {
    stats.failed += 1;
    console.error(`  [FAIL] [${defectId}] Error while checking known defect -> ${err.message}`);
  }
}

const SENSITIVE_KEYS = new Set([
  'costPrice',
  'wholesalePrice',
  'productMargin',
  'commissionRate',
  'manager',
  'shopkeeperName',
  'shopkeeperEmail',
  'shopkeeperPhone',
  'catalogSource'
]);

function assertNoSensitiveFieldsRecursive(value, pathLabel = 'root') {
  if (value === null || value === undefined || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertNoSensitiveFieldsRecursive(item, `${pathLabel}[${idx}]`));
    return;
  }
  for (const [k, v] of Object.entries(value)) {
    assert(!SENSITIVE_KEYS.has(k), `Sensitive key '${k}' leaked at ${pathLabel}.${k}`);
    assertNoSensitiveFieldsRecursive(v, `${pathLabel}.${k}`);
  }
}

async function main() {
  console.log('====================================================================');
  console.log(' JESFI SEARCH PHASE 2A.1 — ISOLATED REGRESSION & SECURITY SUITE');
  console.log('====================================================================\n');

  const catalog = buildSyntheticCatalog({ validateSchemas: true });
  const ctx = createIsolatedSearchContext(catalog);
  const { dispatch, makeAuthHeader, telemetry, productSearchService, mocks } = ctx;

  // ------------------------------------------------------------------
  // 1. MOCK HARNESS INTEGRITY & ISOLATION SELF-TESTS
  // ------------------------------------------------------------------
  console.log('--- 1. Mock Harness Integrity & Isolation Verification ---');

  await itAsync('HARNESS', '1.1 Blocks unexpected mongoose.connect() calls', async () => {
    await assert.rejects(() => mongoose.connect('mongodb://blocked.invalid/test'), /ISOLATION VIOLATION/);
  });

  it('HARNESS', '1.2 Blocks unexpected outbound http/https requests', () => {
    assert.throws(() => http.request('http://blocked.invalid'), /ISOLATION VIOLATION/);
    assert.throws(() => https.request('https://blocked.invalid'), /ISOLATION VIOLATION/);
  });

  it('HARNESS', '1.3 Positive controls for $and, $or, $in, $nin, $ne, numeric comparisons, nested & array paths', () => {
    const doc = {
      _id: new mongoose.Types.ObjectId('675400000000000000000001'),
      stock: 10,
      price: 50,
      name: 'Nivea Cream',
      tags: ['skin', 'cream'],
      variants: [{ label: '100 ml', price: 50 }],
      shop: SHOP_IDS.KIRANA_MANGALDAI
    };
    assert.strictEqual(matchMongoFilter(doc, { $and: [{ stock: { $gt: 5, $lte: 10 } }, { price: { $gte: 50, $lt: 60 } }] }), true);
    assert.strictEqual(matchMongoFilter(doc, { shop: { $in: [SHOP_IDS.KIRANA_MANGALDAI] }, tags: { $nin: ['milk'] } }), true);
    assert.strictEqual(matchMongoFilter(doc, { price: { $ne: 99 }, 'variants.label': { $regex: '100 ml', $options: 'i' } }), true);
    assert.strictEqual(matchMongoFilter(doc, { $or: [{ tags: 'milk' }, { name: /^nivea/i }] }), true);
  });

  it('HARNESS', '1.4 Negative controls for $nin, $ne, ObjectId mismatch, and explicit error on unsupported operators', () => {
    const doc = { stock: 0, shop: SHOP_IDS.KIRANA_MANGALDAI, name: 'Test' };
    assert.strictEqual(matchMongoFilter(doc, { stock: { $gt: 0 } }), false);
    assert.strictEqual(matchMongoFilter(doc, { shop: SHOP_IDS.PHARMACY_MANGALDAI }), false);
    assert.strictEqual(matchMongoFilter(doc, { name: { $ne: 'Test' } }), false);
    assert.throws(() => matchMongoFilter(doc, { $text: { $search: 'milk' } }), /Unsupported/);
    assert.throws(() => matchMongoFilter(doc, { name: { $bogusOp: 1 } }), /Unsupported/);
  });

  await itAsync('HARNESS', '1.5 Supports select(), populate(), sort(), skip(), limit(), countDocuments(), distinct()', async () => {
    const count = await mocks.ProductMock.countDocuments({ town: TOWN_IDS.MANGALDAI, isAvailable: true, stock: { $gt: 0 } });
    assert(count > 50, `Expected >50 eligible Mangaldai products, got ${count}`);
    const cats = await mocks.ProductMock.distinct('category', { isAvailable: true, stock: { $gt: 0 } });
    assert(cats.includes('Grocery') && cats.includes('Electronics'));
    const two = await mocks.ProductMock.find({ town: TOWN_IDS.MANGALDAI, isAvailable: true, stock: { $gt: 0 } })
      .populate('shop', 'name')
      .select('name price shop costPrice')
      .sort({ price: 1, name: 1 })
      .skip(1)
      .limit(2)
      .lean();
    assert.strictEqual(two.length, 2);
    assert(two[0].shop && typeof two[0].shop.name === 'string');
    assert(two[0].price <= two[1].price);
  });

  await itAsync('HARNESS', '1.6 Supports cursor(), batchSize(), maxTimeMS(), dotted projections, cursor cleanup, and invalid-arg failures', async () => {
    telemetry.reset();
    const cursor = mocks.ProductMock.find({ town: TOWN_IDS.MANGALDAI, isAvailable: true, stock: { $gt: 0 } })
      .sort({ _id: 1 })
      .select('name variants.label colorVariants.colorName')
      .batchSize(10)
      .maxTimeMS(4000)
      .lean()
      .cursor({ batchSize: 10 });

    const first = await cursor.next();
    assert(first && first.name && first.wholesalePrice === undefined && first.images === undefined, 'Projection must drop omitted fields');
    if (Array.isArray(first.variants) && first.variants.length > 0) {
      assert('label' in first.variants[0] && first.variants[0].price === undefined, 'Nested dotted projection must include only variants.label');
    }
    assert.strictEqual(telemetry.activeOpenCursors, 1);
    await cursor.close();
    assert.strictEqual(telemetry.activeOpenCursors, 0);
    assert.strictEqual(telemetry.cursorCloses, 1);
    assert.strictEqual(await cursor.next(), null, 'Closed cursor must return null');
    assert.throws(() => mocks.ProductMock.find({}).batchSize(0), /positive finite integer/);
    assert.throws(() => mocks.ProductMock.find({}).maxTimeMS(-5), /positive milliseconds/);
    assert.throws(() => mocks.ProductMock.find({}).cursor({ batchSize: 0 }), /positive bounded batchSize/);
  });

  // ------------------------------------------------------------------
  // 2. EXISTING SEARCH SERVICE UNIT TESTS
  // ------------------------------------------------------------------
  console.log('\n--- 2. Existing productSearchService.js Unit Tests ---');

  const {
    analyzeSearchQuery,
    buildCandidateMongoFilter,
    scoreProductMatch,
    rankSearchResults,
    normalizeText,
    generateStemVariants
  } = productSearchService;

  it('UNIT', '2.1 Query normalization & whitespace/punctuation cleanup', () => {
    assert.strictEqual(normalizeText("  Nivea's  Soft   Cream (200ml)! "), 'niveas soft cream 200ml');
    assert.strictEqual(normalizeText(''), '');
    assert.strictEqual(normalizeText('   \t\n  '), '');
  });

  it('UNIT', '2.2 Existing stemming behavior (plurals & -ies)', () => {
    assert(generateStemVariants('fans').includes('fan'));
    assert(generateStemVariants('fan').includes('fans'));
    assert(generateStemVariants('chips').includes('chip'));
    assert(generateStemVariants('biscuits').includes('biscuit'));
    assert(generateStemVariants('berries').includes('berry'));
    assert(generateStemVariants('berry').includes('berries'));
  });

  it('UNIT', '2.3 Existing synonym expansion for chips, fan, tea, milk, oil', () => {
    const chipsQ = analyzeSearchQuery('chips');
    assert(chipsQ.relatedTerms.includes('lays') && chipsQ.relatedTerms.includes('kurkure'));
    const fanQ = analyzeSearchQuery('fan');
    assert(fanQ.relatedTerms.includes('ceiling fan') && fanQ.relatedTerms.includes('pankha'));
    const milkQ = analyzeSearchQuery('doodh');
    assert(milkQ.relatedTerms.includes('milk'));
  });

  it('UNIT', '2.4 Exact, partial, and out-of-order multi-token matching & scoring', () => {
    const ushaProd = catalog.products.find((x) => x._id.toString() === PRODUCT_IDS.ELEC_USHA_CEILING_FAN);
    const cromptonProd = catalog.products.find((x) => x._id.toString() === PRODUCT_IDS.ELEC_CROMPTON_TABLE_FAN);
    const infantProd = catalog.products.find((x) => x._id.toString() === PRODUCT_IDS.BABY_INFANT_LOTION_FAN_TRAP);

    const exactQ = analyzeSearchQuery('Usha Mist Air Ceiling Fan');
    const partialQ = analyzeSearchQuery('Ceiling');
    const multiQ = analyzeSearchQuery('ceiling usha');
    const fanQ = analyzeSearchQuery('fan');

    assert(scoreProductMatch(ushaProd, exactQ) > scoreProductMatch(ushaProd, partialQ));
    assert(scoreProductMatch(ushaProd, multiQ) >= 80, 'Out-of-order multi-word must score high');
    assert.strictEqual(scoreProductMatch(infantProd, fanQ), 0, '"fan" must not match "Infant"');
    assert(scoreProductMatch(cromptonProd, fanQ) > 0);
  });

  it('UNIT', '2.5 Existing Damerau-Levenshtein & fuzzy thresholds', () => {
    const bananaChips = catalog.products.find((x) => x._id.toString() === PRODUCT_IDS.CHIPS_BANANA_KIRANA);
    const fanProd = catalog.products.find((x) => x._id.toString() === PRODUCT_IDS.ELEC_USHA_CEILING_FAN);

    const swapChips = analyzeSearchQuery('chpis'); // transposition distance 1
    assert.strictEqual(scoreProductMatch(bananaChips, swapChips, { allowFuzzy: false }), 0);
    assert(scoreProductMatch(bananaChips, swapChips, { allowFuzzy: true }) > 0);

    // Threshold <= 3 chars: "fna" must not trigger fuzzy (guard requires term.length >= 4)
    const shortTypo = analyzeSearchQuery('fna');
    assert.strictEqual(scoreProductMatch(fanProd, shortTypo, { allowFuzzy: true }), 0);

    // >2 edit distance must not match
    const farTypo = analyzeSearchQuery('chxxxx');
    assert.strictEqual(scoreProductMatch(bananaChips, farTypo, { allowFuzzy: true }), 0);
  });

  it('UNIT', '2.6 Deterministic ranking order & tie-breaking', () => {
    const qInfo = analyzeSearchQuery('fan');
    const candidates = catalog.products
      .map((p, idx) => ({
        product: p,
        score: scoreProductMatch(p, qInfo),
        distanceKm: (idx % 3) + 0.5
      }))
      .filter((e) => e.score > 0);

    const run1 = rankSearchResults(candidates, 'distance_asc').map((e) => e.product._id.toString());
    const run2 = rankSearchResults([...candidates].reverse(), 'distance_asc').map((e) => e.product._id.toString());
    assert.deepStrictEqual(run1, run2, 'Ranking must be strictly deterministic regardless of input array order');
  });

  it('UNIT', '2.7 Edge inputs: empty, whitespace, special chars, unicode, long, repeated, numeric, regex metachars', () => {
    const edgeInputs = [
      '',
      '     ',
      '!@#$%^&*()-_=+[]{}|;:",.<>?/',
      'दूध 🥛 চা পাত অসম',
      'a'.repeat(1500),
      'zzzzzzzzzz',
      '123456',
      '.*+?^${}()|[]\\'
    ];
    const sample = catalog.products[0];
    for (const raw of edgeInputs) {
      const qi = analyzeSearchQuery(raw);
      const filter = buildCandidateMongoFilter(qi, []);
      assert.strictEqual(typeof filter, 'object');
      const s = scoreProductMatch(sample, qi, { allowFuzzy: true });
      assert(Number.isFinite(s));
    }
  });

  // ------------------------------------------------------------------
  // 3. PUBLIC PRODUCT SEARCH ROUTE REGRESSION TESTS (GET /api/products)
  // ------------------------------------------------------------------
  console.log('\n--- 3. GET /api/products Public Route Regression Tests ---');

  await itAsync('ROUTE', '3.1 Exact & partial search returns expected matches', async () => {
    const r = await dispatch('GET', `/api/products?search=${encodeURIComponent('Amul Taaza Milk')}&townId=${TOWN_IDS.MANGALDAI}`);
    assert.strictEqual(r.status, 200);
    assert(r.body.data.some((p) => p.id === PRODUCT_IDS.MILK_AMUL_TAAZA_KIRANA));

    const partial = await dispatch('GET', `/api/products?search=Taaza&townId=${TOWN_IDS.MANGALDAI}`);
    assert.strictEqual(partial.status, 200);
    assert(partial.body.data.some((p) => p.id === PRODUCT_IDS.MILK_AMUL_TAAZA_KIRANA));
  });

  await itAsync('ROUTE', '3.2 Existing synonyms ("fan", "chips", "doodh") & typo ("chpis") work cleanly', async () => {
    const fanRes = await dispatch('GET', `/api/products?search=fan&townId=${TOWN_IDS.MANGALDAI}&limit=50`);
    const fanIds = fanRes.body.data.map((p) => p.id);
    assert(fanIds.includes(PRODUCT_IDS.ELEC_USHA_CEILING_FAN));
    assert(fanIds.includes(PRODUCT_IDS.ELEC_CROMPTON_TABLE_FAN));
    assert(fanIds.includes(PRODUCT_IDS.ELEC_BAJAJ_PEDESTAL_FAN));
    assert(fanIds.includes(PRODUCT_IDS.ELEC_ORIENT_EXHAUST_FAN));
    assert(!fanIds.includes(PRODUCT_IDS.BABY_INFANT_LOTION_FAN_TRAP));

    const chipsRes = await dispatch('GET', `/api/products?search=chips&townId=${TOWN_IDS.MANGALDAI}&limit=50`);
    const chipsIds = chipsRes.body.data.map((p) => p.id);
    assert(chipsIds.includes(PRODUCT_IDS.CHIPS_BANANA_KIRANA));
    assert(chipsIds.includes(PRODUCT_IDS.CHIPS_LAYS_KIRANA));
    assert(chipsIds.includes(PRODUCT_IDS.CHIPS_KURKURE_KIRANA));

    const typoRes = await dispatch('GET', `/api/products?search=chpis&townId=${TOWN_IDS.MANGALDAI}`);
    assert(typoRes.body.data.some((p) => p.id === PRODUCT_IDS.CHIPS_BANANA_KIRANA));
  });

  await itAsync('ROUTE', '3.3 Multi-word ("usha fan") & category + search combined ("Electronics" + "fan")', async () => {
    const r = await dispatch('GET', `/api/products?search=${encodeURIComponent('usha fan')}&townId=${TOWN_IDS.MANGALDAI}`);
    assert.strictEqual(r.body.data[0].id, PRODUCT_IDS.ELEC_USHA_CEILING_FAN);

    const catSearch = await dispatch('GET', `/api/products?category=Electronics&search=fan&townId=${TOWN_IDS.MANGALDAI}`);
    assert(catSearch.body.data.length >= 4);
    assert(catSearch.body.data.every((p) => p.category === 'Electronics'));
  });

  await itAsync('ROUTE', '3.4 Town isolation, Shop isolation, Same-town Multi-shop, and Invalid ID / Mismatch errors', async () => {
    // Explicit Mangaldai excludes Kharupetia and GhostTown
    const mRes = await dispatch('GET', `/api/products?search=${encodeURIComponent('Amul Taaza Milk')}&townId=${TOWN_IDS.MANGALDAI}`);
    const mIds = mRes.body.data.map((p) => p.id);
    assert(mIds.includes(PRODUCT_IDS.MILK_AMUL_TAAZA_KIRANA));
    assert(!mIds.includes(PRODUCT_IDS.MILK_AMUL_TAAZA_KHARU));
    assert(!mIds.includes(PRODUCT_IDS.INACTIVE_TOWN_PRODUCT));
    assert(!mIds.includes(PRODUCT_IDS.INACTIVE_SHOP_PRODUCT));

    // Multiple shops inside Mangaldai remain discoverable
    const shopIdsReturned = new Set(mRes.body.data.map((p) => String(p.shop.id)));
    assert(shopIdsReturned.size >= 2, 'Multiple eligible shops in same town must be returned');

    // Explicit shopId restricts strictly to that shop
    const sRes = await dispatch('GET', `/api/products?shopId=${SHOP_IDS.PHARMACY_MANGALDAI}&search=milk`);
    assert(sRes.body.data.every((p) => String(p.shop.id) === SHOP_IDS.PHARMACY_MANGALDAI.toString()));

    // Mismatched townId + shopId -> 400
    const mismatch = await dispatch('GET', `/api/products?townId=${TOWN_IDS.MANGALDAI}&shopId=${SHOP_IDS.SUPERBAZAAR_KHARUPETIA}`);
    assert.strictEqual(mismatch.status, 400);

    // Inactive town -> 404
    const deadTown = await dispatch('GET', `/api/products?townId=${TOWN_IDS.GHOST_INACTIVE}`);
    assert.strictEqual(deadTown.status, 404);

    // Inactive shop -> 404
    const deadShop = await dispatch('GET', `/api/products?shopId=${SHOP_IDS.INACTIVE_SHOP_MANGALDAI}`);
    assert.strictEqual(deadShop.status, 404);

    // Invalid ObjectIds -> 400
    assert.strictEqual((await dispatch('GET', '/api/products?townId=not-an-id')).status, 400);
    assert.strictEqual((await dispatch('GET', '/api/products?shopId=bad-id')).status, 400);
    assert.strictEqual((await dispatch('GET', '/api/products?lat=26.44')).status, 400); // missing lng

    // Omitted townId preserves existing active-town browsing across Mangaldai & Kharupetia
    const noTown = await dispatch('GET', `/api/products?search=${encodeURIComponent('Amul Taaza Milk')}&limit=50`);
    const noTownIds = noTown.body.data.map((p) => p.id);
    assert(noTownIds.includes(PRODUCT_IDS.MILK_AMUL_TAAZA_KIRANA) && noTownIds.includes(PRODUCT_IDS.MILK_AMUL_TAAZA_KHARU));
  });

  await itAsync('ROUTE', '3.5 Stock=0, isAvailable=false excluded & duplicate product names across shops kept distinct', async () => {
    const milkRes = await dispatch('GET', `/api/products?search=milk&townId=${TOWN_IDS.MANGALDAI}&limit=50`);
    const ids = milkRes.body.data.map((p) => p.id);
    assert(!ids.includes(PRODUCT_IDS.OUT_OF_STOCK_MILK), 'stock=0 must be excluded');

    const biscRes = await dispatch('GET', `/api/products?search=bourbon&townId=${TOWN_IDS.MANGALDAI}&limit=50`);
    assert(!biscRes.body.data.some((p) => p.id === PRODUCT_IDS.UNAVAILABLE_BISCUIT), 'isAvailable=false must be excluded');

    const amulMatches = milkRes.body.data.filter((p) => p.name === 'Amul Taaza Milk');
    assert(amulMatches.length >= 2, 'Same product name across multiple eligible shops must stay distinct');
    assert.notStrictEqual(String(amulMatches[0].id), String(amulMatches[1].id));
  });

  await itAsync('ROUTE', '3.6 Sorting (distance_asc, price_asc, price_desc) & Pagination stability', async () => {
    const priceAsc = await dispatch('GET', `/api/products?search=fan&townId=${TOWN_IDS.MANGALDAI}&sort=price_asc`);
    for (let k = 1; k < priceAsc.body.data.length; k++) {
      assert(priceAsc.body.data[k - 1].price <= priceAsc.body.data[k].price);
    }

    const priceDesc = await dispatch('GET', `/api/products?search=fan&townId=${TOWN_IDS.MANGALDAI}&sort=price_desc`);
    for (let k = 1; k < priceDesc.body.data.length; k++) {
      assert(priceDesc.body.data[k - 1].price >= priceDesc.body.data[k].price);
    }

    const p1 = await dispatch('GET', `/api/products?search=oil&townId=${TOWN_IDS.MANGALDAI}&lat=${CUSTOMER_COORDS.MANGALDAI_CENTER.lat}&lng=${CUSTOMER_COORDS.MANGALDAI_CENTER.lng}&sort=distance_asc&page=1&limit=2`);
    const p2 = await dispatch('GET', `/api/products?search=oil&townId=${TOWN_IDS.MANGALDAI}&lat=${CUSTOMER_COORDS.MANGALDAI_CENTER.lat}&lng=${CUSTOMER_COORDS.MANGALDAI_CENTER.lng}&sort=distance_asc&page=2&limit=2`);
    assert.strictEqual(p1.body.pagination.limit, 2);
    assert(p1.body.pagination.total >= 3);
    assert.strictEqual(p1.body.pagination.totalPages, Math.ceil(p1.body.pagination.total / 2));
    const p1Ids = new Set(p1.body.data.map((x) => x.id));
    assert(p2.body.data.every((x) => !p1Ids.has(x.id)), 'No duplicate IDs across unchanged pages');

    // Empty result pagination
    const emptyRes = await dispatch('GET', `/api/products?search=xyznonexistentproduct999&townId=${TOWN_IDS.MANGALDAI}`);
    assert.strictEqual(emptyRes.status, 200);
    assert.deepStrictEqual(emptyRes.body.data, []);
    assert.strictEqual(emptyRes.body.pagination.total, 0);
    assert.strictEqual(emptyRes.body.pagination.totalPages, 0);
  });

  await itAsync('ROUTE', '3.7 Empty / omitted search preserves non-search listing behavior', async () => {
    const emptySearch = await dispatch('GET', `/api/products?search=&townId=${TOWN_IDS.MANGALDAI}&limit=5`);
    const noSearch = await dispatch('GET', `/api/products?townId=${TOWN_IDS.MANGALDAI}&limit=5`);
    assert.strictEqual(emptySearch.status, 200);
    assert.strictEqual(noSearch.status, 200);
    assert.strictEqual(emptySearch.body.data.length, 5);
    assert.deepStrictEqual(emptySearch.body.data.map((x) => x.id), noSearch.body.data.map((x) => x.id));
  });

  // ------------------------------------------------------------------
  // 4. SUGGESTIONS API REGRESSION TESTS (GET /api/products/suggestions)
  // ------------------------------------------------------------------
  console.log('\n--- 4. GET /api/products/suggestions Regression Tests ---');

  await itAsync('SUGGESTIONS', '4.1 Rejects/returns empty for <2 chars or empty query', async () => {
    const empty = await dispatch('GET', `/api/products/suggestions?q=&townId=${TOWN_IDS.MANGALDAI}`);
    const oneChar = await dispatch('GET', `/api/products/suggestions?q=m&townId=${TOWN_IDS.MANGALDAI}`);
    assert.strictEqual(empty.status, 200);
    assert.deepStrictEqual(empty.body, { success: true, data: [] });
    assert.deepStrictEqual(oneChar.body, { success: true, data: [] });
  });

  await itAsync('SUGGESTIONS', '4.2 Exact, prefix, synonym, fuzzy fallback, dedup, limit, town & stock isolation', async () => {
    const exact = await dispatch('GET', `/api/products/suggestions?q=Maggi&townId=${TOWN_IDS.MANGALDAI}`);
    assert(exact.body.data.some((s) => s.name.includes('Maggi')));

    const fan = await dispatch('GET', `/api/products/suggestions?q=fan&townId=${TOWN_IDS.MANGALDAI}&lat=${CUSTOMER_COORDS.MANGALDAI_CENTER.lat}&lng=${CUSTOMER_COORDS.MANGALDAI_CENTER.lng}`);
    assert(fan.body.data.length >= 4);
    assert(!fan.body.data.some((s) => s.name.includes('Infant')));
    assert(fan.body.data.every((s) => typeof s.distanceKm === 'number'));

    // Fuzzy fallback in suggestions ("chpis")
    const fuzzySug = await dispatch('GET', `/api/products/suggestions?q=chpis&townId=${TOWN_IDS.MANGALDAI}`);
    assert(fuzzySug.body.data.some((s) => s.name.includes('Chips')));

    // Case-insensitive name deduplication ("Amul Taaza Milk" appears once even though in 2 Mangaldai shops)
    const milkSug = await dispatch('GET', `/api/products/suggestions?q=amul%20taaza&townId=${TOWN_IDS.MANGALDAI}`);
    const taazaCount = milkSug.body.data.filter((s) => s.name.toLowerCase() === 'amul taaza milk').length;
    assert.strictEqual(taazaCount, 1, 'Suggestions must deduplicate identical product titles');

    // Limit respected & inactive/zero-stock excluded & malformed params safe
    const limited = await dispatch('GET', `/api/products/suggestions?q=oil&townId=${TOWN_IDS.MANGALDAI}&limit=2`);
    assert(limited.body.data.length <= 2);

    const oosSug = await dispatch('GET', `/api/products/suggestions?q=${encodeURIComponent('Amul Full Cream Milk Out of Stock')}&townId=${TOWN_IDS.MANGALDAI}`);
    assert(!oosSug.body.data.some((s) => s.name.includes('Out of Stock')), 'Out of stock SKU must not appear in suggestions');

    const badParams = await dispatch('GET', '/api/products/suggestions?q=milk&townId=invalid-id&lat=abc&lng=def&limit=-5');
    assert.strictEqual(badParams.status, 200);
    assert.strictEqual(badParams.body.success, true);
    assert(Array.isArray(badParams.body.data));
  });

  // ------------------------------------------------------------------
  // 5. API CONTRACT, MERCHANT ROUTE & DATA SECURITY TESTS
  // ------------------------------------------------------------------
  console.log('\n--- 5. API Contracts, Merchant Route & Security Tests ---');

  await itAsync('SECURITY', '5.1 Public product & suggestion contracts & zero sensitive data leaks (incl. nested variants)', async () => {
    const prodRes = await dispatch('GET', `/api/products?search=fan&townId=${TOWN_IDS.MANGALDAI}&lat=${CUSTOMER_COORDS.MANGALDAI_CENTER.lat}&lng=${CUSTOMER_COORDS.MANGALDAI_CENTER.lng}`);
    assert.strictEqual(prodRes.status, 200);
    assert.strictEqual(prodRes.body.success, true);
    assert(Array.isArray(prodRes.body.data));
    assert(prodRes.body.pagination && typeof prodRes.body.pagination.total === 'number');

    const usha = prodRes.body.data.find((p) => p.id === PRODUCT_IDS.ELEC_USHA_CEILING_FAN);
    assert(usha && Array.isArray(usha.colorVariants) && usha.colorVariants.length === 1);
    assert(Array.isArray(usha.colorVariants[0].variants) && usha.colorVariants[0].variants.length === 1);
    assertNoSensitiveFieldsRecursive(prodRes.body, 'productsSearch');

    const nonSearchRes = await dispatch('GET', `/api/products?townId=${TOWN_IDS.MANGALDAI}&limit=10`);
    assertNoSensitiveFieldsRecursive(nonSearchRes.body, 'productsNonSearch');

    const sugRes = await dispatch('GET', `/api/products/suggestions?q=fan&townId=${TOWN_IDS.MANGALDAI}`);
    assert.strictEqual(sugRes.body.success, true);
    assertNoSensitiveFieldsRecursive(sugRes.body, 'suggestions');

    const detailRes = await dispatch('GET', `/api/products/${PRODUCT_IDS.ELEC_USHA_CEILING_FAN}`);
    assert.strictEqual(detailRes.status, 200);
    assertNoSensitiveFieldsRecursive(detailRes.body, 'productDetail');
  });

  await itAsync('MERCHANT', '5.2 GET /api/products/merchant preserves auth, summary & wholesale fields for managers', async () => {
    const unauth = await dispatch('GET', '/api/products/merchant');
    assert.strictEqual(unauth.status, 401);

    const cust = await dispatch('GET', '/api/products/merchant', makeAuthHeader(USER_IDS.CUSTOMER_1));
    assert.strictEqual(cust.status, 403);

    const mgr = await dispatch('GET', '/api/products/merchant?search=milk&limit=20', makeAuthHeader(USER_IDS.MANAGER_MANGALDAI));
    assert.strictEqual(mgr.status, 200);
    assert.strictEqual(mgr.body.success, true);
    assert(mgr.body.summary && typeof mgr.body.summary.total === 'number');
    // Manager payload legitimately includes wholesalePrice, costPrice, productMargin and out-of-stock items
    assert(mgr.body.data.some((p) => p.wholesalePrice !== undefined && p.productMargin !== undefined));
    assert(mgr.body.data.some((p) => p.id === PRODUCT_IDS.OUT_OF_STOCK_MILK), 'Merchant view includes stock=0');
    assert(!mgr.body.data.some((p) => p.id === PRODUCT_IDS.MILK_AMUL_TAAZA_KHARU), 'Manager scoped to own town');
  });

  // ------------------------------------------------------------------
  // 6. PHASE 2A.2A SAFETY, PROVENANCE, CLOSED-SHOP & VALIDATION TESTS
  // ------------------------------------------------------------------
  console.log('\n--- 6. Phase 2A.2A Mandatory Safety, Provenance & Validation Tests ---');

  await itAsync('SAFETY-A', '6.1 Explicitly marked internal product excluded from search, suggestions, non-search listing, categories, storefront, totals & PDP', async () => {
    const searchRes = await dispatch('GET', `/api/products?search=${encodeURIComponent('Slip Internal Placeholder Record')}&townId=${TOWN_IDS.MANGALDAI}&limit=100`);
    assert(!searchRes.body.data.some((p) => p.id === PRODUCT_IDS.SLIP_INTERNAL_MARKED), 'Marked internal SKU must not appear in search');

    const sugRes = await dispatch('GET', `/api/products/suggestions?q=${encodeURIComponent('Slip Internal Placeholder')}&townId=${TOWN_IDS.MANGALDAI}`);
    assert(!sugRes.body.data.some((s) => s.id === PRODUCT_IDS.SLIP_INTERNAL_MARKED), 'Marked internal SKU must not appear in suggestions');

    const listRes = await dispatch('GET', `/api/products?townId=${TOWN_IDS.MANGALDAI}&limit=100`);
    assert(!listRes.body.data.some((p) => p.id === PRODUCT_IDS.SLIP_INTERNAL_MARKED), 'Marked internal SKU must not appear in non-search catalog');

    const catRes = await dispatch('GET', `/api/products?category=Grocery&townId=${TOWN_IDS.MANGALDAI}&limit=100`);
    assert(!catRes.body.data.some((p) => p.id === PRODUCT_IDS.SLIP_INTERNAL_MARKED), 'Marked internal SKU must not appear in category listing');

    const storefrontRes = await dispatch('GET', `/api/products?shopId=${SHOP_IDS.KIRANA_MANGALDAI}&limit=100`);
    assert(!storefrontRes.body.data.some((p) => p.id === PRODUCT_IDS.SLIP_INTERNAL_MARKED), 'Marked internal SKU must not appear in storefront listing');

    const expectedEligibleKiranaCount = catalog.products.filter(
      (p) =>
        String(p.shop) === String(SHOP_IDS.KIRANA_MANGALDAI) &&
        p.isAvailable === true &&
        p.stock > 0 &&
        p.catalogSource !== 'shopping_slip_internal'
    ).length;
    assert.strictEqual(storefrontRes.body.pagination.total, expectedEligibleKiranaCount, 'Internal product must not inflate pagination.total');

    const pdpRes = await dispatch('GET', `/api/products/${PRODUCT_IDS.SLIP_INTERNAL_MARKED}`);
    assert.strictEqual(pdpRes.status, 404, 'Internal product PDP must return 404');

    // Genuine merchant product with same name & legacy merchant product without catalogSource stay discoverable
    const genuineRes = await dispatch('GET', `/api/products?search=${encodeURIComponent('Shopping Slip Order')}&townId=${TOWN_IDS.MANGALDAI}&limit=50`);
    assert(genuineRes.body.data.some((p) => p.id === PRODUCT_IDS.GENUINE_SLIP_NAMED_MERCHANT), 'Genuine merchant SKU sharing internal name must remain discoverable');

    const legacyRes = await dispatch('GET', `/api/products?search=${encodeURIComponent('Heritage Mustard Oil')}&townId=${TOWN_IDS.MANGALDAI}`);
    assert(legacyRes.body.data.some((p) => p.id === PRODUCT_IDS.ORDINARY_LEGACY_NO_PROVENANCE), 'Ordinary legacy merchant product without catalogSource must stay discoverable');

    const distCats = await dispatch('GET', `/api/products/categories?shopId=${SHOP_IDS.KIRANA_MANGALDAI}`);
    assert.strictEqual(distCats.status, 200);
    assert(Array.isArray(distCats.body.data));
  });

  await itAsync('SAFETY-B', '6.2 Provenance enforcement on POST/PATCH /api/products & POST /api/slips/:id/accept + /confirm', async () => {
    // 1) Merchant POST cannot spoof catalogSource='shopping_slip_internal'
    const spoofPost = await dispatch(
      'POST',
      '/api/products',
      makeAuthHeader(USER_IDS.MANAGER_MANGALDAI),
      {
        shop: SHOP_IDS.KIRANA_MANGALDAI.toString(),
        name: 'Spoof Provenance Test Biscuit',
        category: 'Grocery',
        retailPrice: 30,
        wholesalePrice: 20,
        stock: 10,
        catalogSource: 'shopping_slip_internal'
      }
    );
    assert.strictEqual(spoofPost.status, 201);
    const createdMerchant = ctx.stores.products.find((p) => String(p._id) === String(spoofPost.body.data.id));
    assert.strictEqual(createdMerchant.catalogSource, 'merchant_catalog', 'POST /api/products must force catalogSource=merchant_catalog');

    // 2) Merchant PATCH cannot mutate catalogSource
    const patchRes = await dispatch(
      'PATCH',
      `/api/products/${PRODUCT_IDS.MILK_COW_1L_KIRANA}`,
      makeAuthHeader(USER_IDS.MANAGER_MANGALDAI),
      { price: 72, catalogSource: 'shopping_slip_internal' }
    );
    assert.strictEqual(patchRes.status, 200);
    const milkDoc = ctx.stores.products.find((p) => String(p._id) === PRODUCT_IDS.MILK_COW_1L_KIRANA);
    assert.notStrictEqual(milkDoc.catalogSource, 'shopping_slip_internal', 'PATCH must ignore catalogSource override');

    // 3) Shopping Slip /accept marks newly generated internal product as shopping_slip_internal while preserving genuine linked product
    const acceptSlipId = new mongoose.Types.ObjectId('675900000000000000000001');
    ctx.stores.slips.push({
      _id: acceptSlipId,
      customer: USER_IDS.CUSTOMER_1,
      shop: SHOP_IDS.KIRANA_MANGALDAI,
      town: TOWN_IDS.MANGALDAI,
      status: 'quoted',
      subtotal: 120,
      deliveryFee: 20,
      deliveryDistanceKm: 1.0,
      deliveryRatePerKm: 8,
      totalQuotedAmount: 140,
      deliveryAddress: { address: 'Station Road', lat: 26.44, lng: 92.03 },
      notes: 'Slip accept test',
      quotedItems: [
        { product: null, name: 'Slip Quoted Adhoc Loose Dal 500g', retailPrice: 48, wholesalePrice: 40, price: 48, quantity: 1, unit: '500 g' },
        { product: PRODUCT_IDS.MILK_COW_1L_KIRANA, name: 'Mother Dairy Full Cream Milk 1L', retailPrice: 72, wholesalePrice: 55, price: 72, quantity: 1, unit: '1 L' }
      ]
    });
    const acceptRes = await dispatch('POST', `/api/slips/${acceptSlipId}/accept`, makeAuthHeader(USER_IDS.CUSTOMER_1), {});
    assert.strictEqual(acceptRes.status, 200);
    const generatedAcceptProd = ctx.stores.products.find((p) => p.name === 'Slip Quoted Adhoc Loose Dal 500g');
    assert(generatedAcceptProd, 'Slip accept must create internal product for unlinked quote item');
    assert.strictEqual(generatedAcceptProd.catalogSource, 'shopping_slip_internal');
    // Verify genuine product linked by slip was NOT reclassified
    assert.notStrictEqual(milkDoc.catalogSource, 'shopping_slip_internal');
    // Verify internal product excluded from public search while existing order keeps item reference
    const hiddenAcceptSearch = await dispatch('GET', `/api/products?search=${encodeURIComponent('Slip Quoted Adhoc Loose Dal')}&townId=${TOWN_IDS.MANGALDAI}`);
    assert(!hiddenAcceptSearch.body.data.some((p) => String(p.id) === String(generatedAcceptProd._id)), 'Internal slip-created product must not appear in public search');
    assert(acceptRes.body.order.items.some((it) => String(it.product) === String(generatedAcceptProd._id)));

    // 4) Shopping Slip /confirm path sets catalogSource='shopping_slip_internal' on new Shopping Slip Order placeholder
    const confirmSlipId = new mongoose.Types.ObjectId('675900000000000000000002');
    ctx.stores.slips.push({
      _id: confirmSlipId,
      customer: USER_IDS.CUSTOMER_1,
      customerName: 'Test Customer',
      phone: '9876543210',
      shop: SHOP_IDS.PHARMACY_MANGALDAI, // shop without existing placeholder!
      town: TOWN_IDS.MANGALDAI,
      status: 'submitted',
      subtotal: 190,
      imageUrl: 'https://cdn.example.invalid/slip.jpg',
      deliveryAddress: { address: 'Hospital Road', lat: 26.445, lng: 92.035 }
    });
    const confirmRes = await dispatch('POST', `/api/slips/${confirmSlipId}/confirm`, makeAuthHeader(USER_IDS.MANAGER_MANGALDAI), {
      itemsTotal: 190,
      itemsSummary: 'Slip Pharmacy Items'
    });
    assert.strictEqual(confirmRes.status, 200);
    const createdConfirmPlaceholder = ctx.stores.products.find(
      (p) => String(p.shop) === String(SHOP_IDS.PHARMACY_MANGALDAI) && p.name === 'Shopping Slip Order'
    );
    assert(createdConfirmPlaceholder && createdConfirmPlaceholder.catalogSource === 'shopping_slip_internal');

    // 5) Dedicated placeholder lookup collision: genuine merchant product named "Shopping Slip Order" in ELECTRONICS must NOT be reused as internal placeholder
    const collisionSlipId = new mongoose.Types.ObjectId('675900000000000000000003');
    ctx.stores.slips.push({
      _id: collisionSlipId,
      customer: USER_IDS.CUSTOMER_1,
      customerName: 'Test Customer',
      phone: '9876543210',
      shop: SHOP_IDS.ELECTRONICS_MANGALDAI, // hosts GENUINE_SLIP_NAMED_MERCHANT named "Shopping Slip Order" with catalogSource='merchant_catalog'!
      town: TOWN_IDS.MANGALDAI,
      status: 'submitted',
      subtotal: 250,
      imageUrl: 'https://cdn.example.invalid/slip2.jpg',
      deliveryAddress: { address: 'Bhebarghat', lat: 26.45, lng: 92.04 }
    });
    const collisionConfirm = await dispatch('POST', `/api/slips/${collisionSlipId}/confirm`, makeAuthHeader(USER_IDS.MANAGER_MANGALDAI), {
      itemsTotal: 250,
      itemsSummary: 'LED Strip Slip'
    });
    assert.strictEqual(collisionConfirm.status, 200);
    const genuineBook = ctx.stores.products.find((p) => String(p._id) === PRODUCT_IDS.GENUINE_SLIP_NAMED_MERCHANT);
    assert.strictEqual(genuineBook.catalogSource, 'merchant_catalog', 'Genuine merchant product sharing placeholder name must NEVER be reclassified');
    const createdInternalElecPlaceholder = ctx.stores.products.find(
      (p) => String(p.shop) === String(SHOP_IDS.ELECTRONICS_MANGALDAI) &&
        p.name === 'Shopping Slip Order' &&
        p.catalogSource === 'shopping_slip_internal'
    );
    assert(createdInternalElecPlaceholder, 'Dedicated internal placeholder must be created separately from genuine merchant SKU');
    assert.notStrictEqual(String(createdInternalElecPlaceholder._id), PRODUCT_IDS.GENUINE_SLIP_NAMED_MERCHANT);
    assert.strictEqual(String(collisionConfirm.body.order.items[0].product), String(createdInternalElecPlaceholder._id));

    // 6) Item-specific slip /accept preserves reuse of genuine matching catalog product without changing provenance
    const reuseSlipId = new mongoose.Types.ObjectId('675900000000000000000004');
    ctx.stores.slips.push({
      _id: reuseSlipId,
      customer: USER_IDS.CUSTOMER_1,
      shop: SHOP_IDS.PRODUCE_MANGALDAI,
      town: TOWN_IDS.MANGALDAI,
      status: 'quoted',
      subtotal: 38,
      deliveryFee: 20,
      deliveryDistanceKm: 1.0,
      deliveryRatePerKm: 8,
      totalQuotedAmount: 58,
      deliveryAddress: { address: 'Bazar', lat: 26.44, lng: 92.03 },
      quotedItems: [
        { product: null, name: 'Fresh Farm Tomatoes (Tamatar)', retailPrice: 38, wholesalePrice: 28, price: 38, quantity: 1, unit: '1 kg' }
      ]
    });
    const reuseAccept = await dispatch('POST', `/api/slips/${reuseSlipId}/accept`, makeAuthHeader(USER_IDS.CUSTOMER_1), {});
    assert.strictEqual(reuseAccept.status, 200);
    assert.strictEqual(String(reuseAccept.body.order.items[0].product), PRODUCT_IDS.VEG_TOMATO_PRODUCE, 'Existing merchant SKU reused on name match');
    const tomatoDoc = ctx.stores.products.find((p) => String(p._id) === PRODUCT_IDS.VEG_TOMATO_PRODUCE);
    assert.notStrictEqual(tomatoDoc.catalogSource, 'shopping_slip_internal', 'Reused merchant SKU must NOT become internal');
  });

  await itAsync('SAFETY-C', '6.3 Hardened historical audit classifies 8 adversarial fixtures conservatively, blocks unsafe writes, and honors reviewed IDs idempotently', async () => {
    const auditMod = require('./scripts/audit-shopping-slip-products');
    const { CLASSIFICATION_STATES } = auditMod;
    const histSlipId = new mongoose.Types.ObjectId('675a00000000000000000001');
    const histOrderId = new mongoose.Types.ObjectId('675a00000000000000000002');
    const regOrderId = new mongoose.Types.ObjectId('675a00000000000000000003');

    // All 8 mandatory adversarial historical fixtures
    const p1MerchantLookalike = { _id: '675b00000000000000000001', name: 'Artisan Bulk Salt', unit: '1 pack', stock: 999, description: '' };
    const p2GenuineSlipNamed = { _id: '675b00000000000000000002', name: 'Shopping Slip Order', unit: '1 book', stock: 10, description: 'Printed slip book' };
    const p3GenuineUnit1Slip = { _id: '675b00000000000000000003', name: 'Chit Slip Pad', unit: '1 slip', stock: 25, description: 'Stationery pad' };
    const p4AuthoritativeLegacy = { _id: '675b00000000000000000004', name: 'Shopping Slip Order', unit: '1 slip', stock: 999, description: '', isInternalSlipGenerated: true };
    const p5BothOrders = { _id: '675b00000000000000000005', name: 'Dual Order Item', unit: '1 unit', stock: 999, description: '' };
    const p6InternalShapeNoOrder = { _id: '675b00000000000000000006', name: 'Shopping Slip Order', unit: '1 slip', stock: 999, description: '' };
    const p7ExplicitMerchant = { _id: '675b00000000000000000007', name: 'Shopping Slip Order', unit: '1 slip', stock: 999, description: '', catalogSource: 'merchant_catalog' };
    const p8ExplicitInternal = { _id: '675b00000000000000000008', name: 'Shopping Slip Order', unit: '1 slip', stock: 999, description: '', catalogSource: 'shopping_slip_internal' };

    const auditCtx = createIsolatedSearchContext({
      towns: catalog.towns,
      shops: catalog.shops,
      users: catalog.users,
      products: [
        p1MerchantLookalike,
        p2GenuineSlipNamed,
        p3GenuineUnit1Slip,
        p4AuthoritativeLegacy,
        p5BothOrders,
        p6InternalShapeNoOrder,
        p7ExplicitMerchant,
        p8ExplicitInternal
      ],
      slips: [{ _id: histSlipId, orderId: histOrderId, quotedItems: [] }],
      orders: [
        { _id: histOrderId, items: [{ product: p1MerchantLookalike._id }, { product: p4AuthoritativeLegacy._id }, { product: p5BothOrders._id }, { product: p7ExplicitMerchant._id }] },
        { _id: regOrderId, items: [{ product: p5BothOrders._id }, { product: p2GenuineSlipNamed._id }] }
      ]
    });

    assert.strictEqual(Boolean(CLASSIFICATION_STATES.ALREADY_MARKED_INTERNAL), true);
    assert.strictEqual(Boolean(CLASSIFICATION_STATES.VERIFIED_MERCHANT_CATALOG), true);
    assert.strictEqual(Boolean(CLASSIFICATION_STATES.CONFIRMED_INTERNAL_WITH_AUTHORITATIVE_EVIDENCE), true);
    assert.strictEqual(Boolean(CLASSIFICATION_STATES.REVIEW_REQUIRED), true);
    assert.strictEqual(Boolean(CLASSIFICATION_STATES.AMBIGUOUS_SKIPPED), true);

    // Dry-run: p1 must be REVIEW_REQUIRED (not auto-confirmed!), p7 VERIFIED_MERCHANT_CATALOG, p8 ALREADY_MARKED_INTERNAL, p4 CONFIRMED, p5 & p6 AMBIGUOUS_SKIPPED
    const dry = await auditMod.executeAuditBackfill({
      ProductModel: auditCtx.mocks.ProductMock,
      SlipModel: auditCtx.mocks.SlipMock,
      OrderModel: auditCtx.mocks.OrderMock,
      write: false
    });
    assert.strictEqual(dry.mode, 'DRY_RUN');
    assert.strictEqual(dry.updatedCount, 0, 'Dry-run must perform zero writes');
    assert.strictEqual(dry.counts.alreadyMarkedInternal, 1);
    assert.strictEqual(dry.counts.verifiedMerchantCatalog, 1);
    assert.strictEqual(dry.counts.confirmedInternalWithAuthoritativeEvidence, 1);
    assert.strictEqual(dry.counts.reviewRequired, 1);
    assert.strictEqual(dry.reviewRequiredRecords[0].id, p1MerchantLookalike._id);
    assert.strictEqual(dry.counts.ambiguousSkipped, 2);
    assert.strictEqual(dry.counts.genuineMerchantCatalog, 2); // p2 & p3

    // Write mode WITHOUT reviewedIds only updates authoritative p4 — NEVER auto-hides heuristic p1 or explicit merchant p7!
    const writeAutoOnly = await auditMod.executeAuditBackfill({
      ProductModel: auditCtx.mocks.ProductMock,
      SlipModel: auditCtx.mocks.SlipMock,
      OrderModel: auditCtx.mocks.OrderMock,
      write: true,
      reviewedIds: [p7ExplicitMerchant._id, p5BothOrders._id] // malicious/erroneous IDs must be rejected!
    });
    assert.strictEqual(writeAutoOnly.updatedCount, 1);
    assert.strictEqual(auditCtx.stores.products[3].catalogSource, 'shopping_slip_internal'); // p4 updated
    assert.strictEqual(auditCtx.stores.products[0].catalogSource, undefined, 'Heuristic p1 must NOT be modified without review approval');
    assert.strictEqual(auditCtx.stores.products[6].catalogSource, 'merchant_catalog', 'Explicit merchant_catalog p7 must NEVER be overwritten');
    assert.strictEqual(auditCtx.stores.products[4].catalogSource, undefined, 'Ambiguous p5 must NEVER be modified');
    assert(writeAutoOnly.rejectedReviewedIds.includes(p7ExplicitMerchant._id));
    assert(writeAutoOnly.rejectedReviewedIds.includes(p5BothOrders._id));

    // Write mode WITH explicit reviewedId for p1 transitions p1 idempotently without changing price/stock/name
    const writeReviewed = await auditMod.executeAuditBackfill({
      ProductModel: auditCtx.mocks.ProductMock,
      SlipModel: auditCtx.mocks.SlipMock,
      OrderModel: auditCtx.mocks.OrderMock,
      write: true,
      reviewedIds: [p1MerchantLookalike._id]
    });
    assert.strictEqual(writeReviewed.updatedCount, 1);
    assert.strictEqual(auditCtx.stores.products[0].catalogSource, 'shopping_slip_internal');
    assert.strictEqual(auditCtx.stores.products[0].stock, 999);

    const writeIdempotent = await auditMod.executeAuditBackfill({
      ProductModel: auditCtx.mocks.ProductMock,
      SlipModel: auditCtx.mocks.SlipMock,
      OrderModel: auditCtx.mocks.OrderMock,
      write: true,
      reviewedIds: [p1MerchantLookalike._id]
    });
    assert.strictEqual(writeIdempotent.updatedCount, 0, 'Repeated backfill must be idempotent');
    assert.strictEqual(auditMod.isLikelyProductionUri('mongodb+srv://cluster0.mongodb.net/jesfi'), true);
    assert.strictEqual(auditMod.isLikelyProductionUri('mongodb://127.0.0.1:27017/jesfi_test'), false);
  });

  await itAsync('SAFETY-D', '6.4 Closed-shop visibility exposes shop.isAcceptingOrders truthfully without dropping discoverability or altering ranking', async () => {
    const r = await dispatch('GET', `/api/products?search=${encodeURIComponent('Fruit Cake Bar')}&townId=${TOWN_IDS.MANGALDAI}`);
    const closedHit = r.body.data.find((p) => p.id === PRODUCT_IDS.CAKE_FRUIT_BAR_BAKERY_CLOSED);
    assert(closedHit, 'Temporarily closed active shop must remain discoverable');
    assert.strictEqual(closedHit.shop.isAcceptingOrders, false);

    const openRes = await dispatch('GET', `/api/products?search=${encodeURIComponent('Amul Taaza Milk')}&townId=${TOWN_IDS.MANGALDAI}`);
    const openMilk = openRes.body.data.find((p) => p.id === PRODUCT_IDS.MILK_AMUL_TAAZA_KIRANA);
    const closedMilk = openRes.body.data.find((p) => p.id === PRODUCT_IDS.MILK_AMUL_TAAZA_BAKERY_CLOSED);
    assert.strictEqual(openMilk.shop.isAcceptingOrders, true);
    assert.strictEqual(closedMilk.shop.isAcceptingOrders, false);

    const sugRes = await dispatch('GET', `/api/products/suggestions?q=${encodeURIComponent('Fruit Cake Bar')}&townId=${TOWN_IDS.MANGALDAI}`);
    assert.strictEqual(sugRes.body.data[0].shopIsAcceptingOrders, false);
  });

  await itAsync('SAFETY-E', '6.5 Request safety blocks object/array injection and handles Assamese/Hindi Unicode, mixed-script, and pure punctuation safely', async () => {
    assert.strictEqual((await dispatch('GET', '/api/products?search[$ne]=1')).status, 400);
    assert.strictEqual((await dispatch('GET', '/api/products?search[]=a&search[]=b')).status, 400);
    assert.strictEqual((await dispatch('GET', '/api/products?category[$gt]=')).status, 400);
    assert.strictEqual((await dispatch('GET', '/api/products?townId[$ne]=1')).status, 400);
    assert.strictEqual((await dispatch('GET', '/api/products?shopId[$ne]=1')).status, 400);
    assert.strictEqual((await dispatch('GET', '/api/products/suggestions?q[$ne]=1')).status, 400);
    assert.strictEqual((await dispatch('GET', '/api/products/suggestions?q[]=a')).status, 400);
    assert.strictEqual((await dispatch('GET', `/api/products?search=${'a'.repeat(130)}`)).status, 400);
    assert.strictEqual((await dispatch('GET', `/api/products?search=${encodeURIComponent(Array(20).fill('a').join(' '))}`)).status, 400);

    // Pure punctuation returns empty cleanly (never scans/dumps catalog)
    const pureMeta = await dispatch('GET', `/api/products?search=${encodeURIComponent('.*+?^${}()|[]\\')}&townId=${TOWN_IDS.MANGALDAI}`);
    assert.strictEqual(pureMeta.status, 200);
    assert.deepStrictEqual(pureMeta.body.data, []);

    const sugMeta = await dispatch('GET', `/api/products/suggestions?q=${encodeURIComponent('.*+?^${}()|[]\\')}&townId=${TOWN_IDS.MANGALDAI}`);
    assert.strictEqual(sugMeta.status, 200);
    assert.deepStrictEqual(sugMeta.body.data, []);

    // Pure Assamese & Hindi Unicode accepted safely (HTTP 200, no error & no bogus catalog dump!)
    const assameseRes = await dispatch('GET', `/api/products?search=${encodeURIComponent('গাখীৰ')}&townId=${TOWN_IDS.MANGALDAI}`);
    assert.strictEqual(assameseRes.status, 200);
    assert.strictEqual(assameseRes.body.data.length, 0);

    const hindiRes = await dispatch('GET', `/api/products/suggestions?q=${encodeURIComponent('दूध')}&townId=${TOWN_IDS.MANGALDAI}`);
    assert.strictEqual(hindiRes.status, 200);
    assert(Array.isArray(hindiRes.body.data));

    // Mixed script query ("গাখীৰ milk") searches ASCII tokens cleanly without failing validation
    const mixedRes = await dispatch('GET', `/api/products?search=${encodeURIComponent('গাখীৰ milk')}&townId=${TOWN_IDS.MANGALDAI}`);
    assert.strictEqual(mixedRes.status, 200);
    assert(mixedRes.body.data.some((p) => p.id === PRODUCT_IDS.MILK_COW_1L_KIRANA));

    const nlQuery = await dispatch('GET', `/api/products?search=${encodeURIComponent('something to eat with tea under 100')}&townId=${TOWN_IDS.MANGALDAI}`);
    assert.strictEqual(nlQuery.status, 200);
  });

  await itAsync('SAFETY-F', '6.6 Wishlist routes block adding internal products and hide historical saved internal items without deleting records or leaking fields', async () => {
    // Attempt to save internal slip product to wishlist -> 404
    const addInternal = await dispatch(
      'POST',
      '/api/wishlist',
      makeAuthHeader(USER_IDS.CUSTOMER_1),
      { productId: PRODUCT_IDS.SLIP_INTERNAL_MARKED }
    );
    assert.strictEqual(addInternal.status, 404);

    // Pre-existing saved wishlist records referencing an internal product + a genuine product
    ctx.stores.wishlists.push(
      { _id: new mongoose.Types.ObjectId(), customer: USER_IDS.CUSTOMER_1, product: PRODUCT_IDS.SLIP_INTERNAL_MARKED, shop: SHOP_IDS.KIRANA_MANGALDAI, town: TOWN_IDS.MANGALDAI, createdAt: new Date() },
      { _id: new mongoose.Types.ObjectId(), customer: USER_IDS.CUSTOMER_1, product: PRODUCT_IDS.MILK_COW_1L_KIRANA, shop: SHOP_IDS.KIRANA_MANGALDAI, town: TOWN_IDS.MANGALDAI, createdAt: new Date() }
    );
    const getWishlist = await dispatch('GET', '/api/wishlist', makeAuthHeader(USER_IDS.CUSTOMER_1));
    assert.strictEqual(getWishlist.status, 200);
    assert(getWishlist.body.some((w) => String(w.productId) === PRODUCT_IDS.MILK_COW_1L_KIRANA));
    assert(!getWishlist.body.some((w) => String(w.productId) === PRODUCT_IDS.SLIP_INTERNAL_MARKED), 'Wishlist retrieval must hide internal product');
    assertNoSensitiveFieldsRecursive(getWishlist.body, 'wishlist');
    assert.strictEqual(ctx.stores.wishlists.length, 2, 'Must NOT delete existing Wishlist database records');
  });

  // ------------------------------------------------------------------
  // 6B. PHASE 2A.2C RETRIEVAL HARDENING, PROMOTED DEFECTS & STRESS SUITE
  // ------------------------------------------------------------------
  console.log('\n--- 6B. Phase 2A.2C Retrieval Hardening, Promoted Defects & Stress Suite ---');

  await itAsync('PROMOTED-DEFECT-05', '6.7 Primary GET /api/products?search=... executes bounded cursor streaming with zero unbounded Product.find() calls & hydrates only page items', async () => {
    telemetry.reset();
    const r = await dispatch('GET', `/api/products?search=milk&townId=${TOWN_IDS.MANGALDAI}&limit=5&page=1`);
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.data.length, 5);
    assert(r.body.pagination.total >= 17);
    assert.strictEqual(telemetry.unboundedProductFinds, 0, 'Primary search path must have ZERO unbounded Product.find() calls');
    assert(telemetry.cursorOpens >= 1 && telemetry.cursorCloses === telemetry.cursorOpens, 'Cursors must open and close cleanly');
    assert.strictEqual(telemetry.activeOpenCursors, 0);
    assert.strictEqual(telemetry.hydratedProductDocs, 5, 'Final hydration must fetch ONLY the 5 requested page products');
    assertNoSensitiveFieldsRecursive(r.body, 'promoted-defect-05');
  });

  await itAsync('PROMOTED-DEFECT-06', '6.8 Tail-end fuzzy typo "Nivia" past 250-doc boundary succeeds deterministically across normal, reversed, and randomized insertion orders', async () => {
    const baseStress = buildStressCatalog(265);
    const tailId = baseStress.stressTailTargetId;

    // 1. Normal order (tail SKU at #265)
    const ctxNormal = createIsolatedSearchContext(baseStress);
    const rNorm = await ctxNormal.dispatch('GET', `/api/products?search=Nivia&townId=${TOWN_IDS.MANGALDAI}&limit=20`);
    assert.strictEqual(rNorm.status, 200);
    assert(rNorm.body.data.some((p) => p.id === tailId), 'Tail SKU past #250 must be discoverable in normal insertion order');
    assert.strictEqual(ctxNormal.telemetry.activeOpenCursors, 0);

    // 2. Reversed order
    const revProducts = [...baseStress.products].reverse();
    const ctxRev = createIsolatedSearchContext({ ...baseStress, products: revProducts });
    const rRev = await ctxRev.dispatch('GET', `/api/products?search=Nivia&townId=${TOWN_IDS.MANGALDAI}&limit=20`);
    assert(rRev.body.data.some((p) => p.id === tailId), 'Tail SKU must be discoverable in reversed insertion order');

    // 3. Deterministic pseudo-random seeded shuffle
    const shuffled = [...baseStress.products];
    let seed = 421337;
    for (let i = shuffled.length - 1; i > 0; i--) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const j = seed % (i + 1);
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    const ctxRand = createIsolatedSearchContext({ ...baseStress, products: shuffled });
    const rRand = await ctxRand.dispatch('GET', `/api/products?search=Nivia&townId=${TOWN_IDS.MANGALDAI}&limit=20`);
    assert(rRand.body.data.some((p) => p.id === tailId), 'Tail SKU must be discoverable in randomized insertion order');
    assert.deepStrictEqual(
      rNorm.body.data.map((x) => x.id),
      rRev.body.data.map((x) => x.id),
      'Deterministic _id ordering across batches must keep result ordering identical regardless of insertion order'
    );
  });

  await itAsync('PERF-13A', '6.9 Broad Catalog Search (1,000+ matching items): complete pagination coverage, zero truncation, zero duplicates, bounded batch size', async () => {
    const stress1k = buildStressCatalog(1050);
    const ctx1k = createIsolatedSearchContext(stress1k);
    const seenIds = new Set();
    let expectedTotal = null;
    let totalPages = 1;

    for (let p = 1; p <= 11; p++) {
      ctx1k.telemetry.reset();
      const res = await ctx1k.dispatch('GET', `/api/products?search=Item&townId=${TOWN_IDS.MANGALDAI}&limit=100&page=${p}`);
      assert.strictEqual(res.status, 200);
      assert.strictEqual(ctx1k.telemetry.unboundedProductFinds, 0);
      assert(ctx1k.telemetry.maxRetainedBatchSize <= 200, `Batch size must stay <= 200, got ${ctx1k.telemetry.maxRetainedBatchSize}`);
      assert.strictEqual(ctx1k.telemetry.activeOpenCursors, 0);

      if (expectedTotal === null) {
        expectedTotal = res.body.pagination.total;
        totalPages = res.body.pagination.totalPages;
        assert(expectedTotal >= 1000, `Expected >= 1000 matching items, got ${expectedTotal}`);
      }
      assert.strictEqual(res.body.pagination.total, expectedTotal);
      for (const item of res.body.data) {
        assert(!seenIds.has(item.id), `Duplicate product ID ${item.id} across pages`);
        seenIds.add(item.id);
      }
      if (p >= totalPages) break;
    }
    assert.strictEqual(seenIds.size, expectedTotal, 'Full pagination must recover every qualifying item cleanly');
  });

  await itAsync('PERF-13C-D', '6.10 Suggestions tail coverage (>150 boundary) & multi-shop duplicate-name deduplication keeping best-ranked item', async () => {
    const stress300 = buildStressCatalog(300);
    const ctxS = createIsolatedSearchContext(stress300);
    ctxS.telemetry.reset();
    const res = await ctxS.dispatch('GET', `/api/products/suggestions?q=Nivia&townId=${TOWN_IDS.MANGALDAI}&limit=8`);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(ctxS.telemetry.unboundedProductFinds, 0);
    assert(ctxS.telemetry.cursorOpens >= 1 && ctxS.telemetry.activeOpenCursors === 0);
    assert(res.body.data.some((s) => String(s.id) === stress300.stressTailTargetId), 'Suggestion past #150 boundary must be discoverable');

    // Duplicate title "Amul Taaza Milk" across KIRANA & PRODUCE shops deduplicates in suggestions while keeping both in search
    const sugDup = await dispatch('GET', `/api/products/suggestions?q=${encodeURIComponent('Amul Taaza Milk')}&townId=${TOWN_IDS.MANGALDAI}&lat=26.440&lng=92.030&limit=8`);
    const amulMatches = sugDup.body.data.filter((s) => s.name.toLowerCase() === 'amul taaza milk');
    assert.strictEqual(amulMatches.length, 1, 'Suggestions must deduplicate exact case-insensitive product names');
    const searchDup = await dispatch('GET', `/api/products?search=${encodeURIComponent('Amul Taaza Milk')}&townId=${TOWN_IDS.MANGALDAI}&lat=26.440&lng=92.030`);
    const amulSearchMatches = searchDup.body.data.filter((p) => p.name.toLowerCase() === 'amul taaza milk');
    assert(amulSearchMatches.length >= 2, 'Full search must retain distinct multi-shop listings separately');
  });

  await itAsync('PERF-13F', '6.11 Final hydration excludes products deactivated/OOS/marked internal between candidate scan and hydration without leaking', async () => {
    const freshCat = buildSyntheticCatalog({ validateSchemas: false });
    const ctxMut = createIsolatedSearchContext(freshCat);
    const targetId = PRODUCT_IDS.MILK_COW_1L_KIRANA;

    ctxMut.setSearchCursorHook({
      onCursorExhausted: ({ products }) => {
        const doc = products.find((p) => String(p._id) === targetId);
        if (doc) doc.isAvailable = false; // Became unavailable mid-request before final hydration!
      }
    });

    const res = await ctxMut.dispatch('GET', `/api/products?search=milk&townId=${TOWN_IDS.MANGALDAI}&limit=24`);
    ctxMut.setSearchCursorHook(null);
    assert.strictEqual(res.status, 200);
    assert(!res.body.data.some((p) => String(p.id) === targetId), 'Ineligible product modified pre-hydration must NEVER be returned');
    assertNoSensitiveFieldsRecursive(res.body, 'hydration-revalidation');
  });

  await itAsync('PERF-13G', '6.12 Cross-batch global sorting preserves exact ordering for distance_asc, price_asc, and price_desc across batches', async () => {
    const stress500 = buildStressCatalog(450);
    // Inject an ultra-cheap matching pantry item at the very end of the catalog (batch 3)
    const lateCheapId = new mongoose.Types.ObjectId('675f00000000000000000001');
    stress500.products.push({
      _id: lateCheapId,
      shop: SHOP_IDS.KIRANA_MANGALDAI,
      town: TOWN_IDS.MANGALDAI,
      name: 'Budget Generic Pantry Essential Item Ultra',
      category: 'Grocery',
      description: 'Lowest priced item placed in late batch',
      unit: '1 unit',
      retailPrice: 5,
      wholesalePrice: 3,
      price: 5,
      costPrice: 3,
      stock: 50,
      isAvailable: true,
      soldCount: 1,
      createdAt: new Date(),
      updatedAt: new Date()
    });
    const ctxSort = createIsolatedSearchContext(stress500);
    const resLow = await ctxSort.dispatch('GET', `/api/products?search=Item&townId=${TOWN_IDS.MANGALDAI}&sort=price_asc&limit=5`);
    assert.strictEqual(resLow.status, 200);
    assert.strictEqual(resLow.body.data[0].id, String(lateCheapId), 'Lowest-priced item in batch #3 must rank #1 under price_asc');
  });

  await itAsync('PERF-13H', '6.13 Cursor failure releases cursor cleanly (no leaked open cursors, HTTP 500) & deep page overflow handles safely without crash', async () => {
    const freshCat = buildSyntheticCatalog({ validateSchemas: false });
    const ctxErr = createIsolatedSearchContext(freshCat);
    ctxErr.setSearchCursorHook({
      failAtCursorDocIndex: 2,
      failWithError: new Error('Simulated mid-batch cursor failure')
    });

    const errRes = await ctxErr.dispatch('GET', `/api/products?search=milk&townId=${TOWN_IDS.MANGALDAI}`);
    ctxErr.setSearchCursorHook(null);
    assert.strictEqual(errRes.status, 500);
    assert.strictEqual(errRes.body.success, false);
    assert.strictEqual(ctxErr.telemetry.cursorOpens, ctxErr.telemetry.cursorCloses, 'Cursor MUST close cleanly in finally after error');
    assert.strictEqual(ctxErr.telemetry.activeOpenCursors, 0, 'Zero open cursors may remain after failure');

    // Subsequent unrelated search succeeds cleanly
    const okRes = await ctxErr.dispatch('GET', `/api/products?search=milk&townId=${TOWN_IDS.MANGALDAI}`);
    assert.strictEqual(okRes.status, 200);
    assert(okRes.body.data.length > 0);

    // Numeric page overflow returns safe empty data without integer overflow crash
    const overflowRes = await ctxErr.dispatch('GET', `/api/products?search=milk&townId=${TOWN_IDS.MANGALDAI}&page=999999999999999999999&limit=20`);
    assert.strictEqual(overflowRes.status, 200);
    assert.deepStrictEqual(overflowRes.body.data, []);

    // Explicit scan budget exhaustion check (direct stress > 5000 docs on fuzzy scan returns explicit 503 rather than partial 200 OK!)
    const hugeStress = buildStressCatalog(5050);
    const ctxBudget = createIsolatedSearchContext(hugeStress);
    const budgetRes = await ctxBudget.dispatch('GET', `/api/products?search=zzzzzznonexistent&townId=${TOWN_IDS.MANGALDAI}`);
    assert.strictEqual(budgetRes.status, 503, 'Fuzzy scan budget exhaustion must return explicit 503 rather than silent incomplete 200 OK');
    assert.strictEqual(budgetRes.body.code, 'SEARCH_RESOURCE_BUDGET_EXCEEDED');
    assert.strictEqual(ctxBudget.telemetry.activeOpenCursors, 0, 'Budget exhaustion must still close cursor cleanly');
  });

  // ------------------------------------------------------------------
  // 7. KNOWN PRE-EXISTING DEFECT SUITE (EXPLICIT EXPECTED FAILURES)
  // ------------------------------------------------------------------
  console.log('\n--- 7. Known Pre-Existing Defect Suite (Expected Failures — Do Not Mask!) ---');

  await expectedDefect('DEFECT-01-LEGACY [HISTORICAL BLOCKER]', 'Historical unclassified internal "Shopping Slip Order" without catalogSource still leaks until production backfill runs', async () => {
    const r = await dispatch('GET', `/api/products?search=${encodeURIComponent('Shopping Slip Order')}&townId=${TOWN_IDS.MANGALDAI}`);
    return r.body.data.some((p) => p.id === PRODUCT_IDS.SLIP_PLACEHOLDER);
  });

  await expectedDefect('DEFECT-03', 'Fuzzy brand matching is skipped when "face wash" yields Channel 1 candidates, so "Nivia face wash" does not rank Nivea #1 and leaks unrelated wash items', async () => {
    const r = await dispatch('GET', `/api/products?search=${encodeURIComponent('Nivia face wash')}&townId=${TOWN_IDS.MANGALDAI}`);
    const topName = r.body.data[0]?.name || '';
    const leakedDishwash = r.body.data.some((p) => p.name.includes('Dishwash') || p.name.includes('Detergent'));
    return !topName.toLowerCase().includes('nivea') && leakedDishwash;
  });

  await expectedDefect('DEFECT-04', '"biscuits under 50" treats "under"/"50" as literal tokens rather than price <= 50 filter', async () => {
    const r = await dispatch('GET', `/api/products?search=${encodeURIComponent('biscuits under 50')}&townId=${TOWN_IDS.MANGALDAI}`);
    const overPriced = r.body.data.some((p) => Number(p.price) > 50);
    const missedCheap = !r.body.data.some((p) => p.id === PRODUCT_IDS.BISCUIT_PARLE_G_KIRANA);
    return overPriced || missedCheap;
  });

  console.log('\n====================================================================');
  console.log(` REGRESSION PASSED: ${stats.passed}`);
  console.log(` UNEXPECTED FAILURES: ${stats.failed}`);
  console.log(` KNOWN DEFECTS REPRODUCED (EXPECTED_FAIL): ${stats.expectedFail}`);
  console.log(` UNEXPECTED PASSES IN DEFECT SUITE: ${stats.unexpectedPass}`);
  console.log('====================================================================\n');

  if (stats.failed > 0 || stats.unexpectedPass > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('FATAL HARNESS ERROR:', err);
  process.exit(1);
});
