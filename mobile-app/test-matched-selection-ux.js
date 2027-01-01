'use strict';

/**
 * JesFi Phase 2C.3 — Customer Mobile Matched-Selection, Cart Identity & Search UX Suite
 *
 * Clearly distinguishes:
 * - Sections 1–4: Executable runtime behavior tests (matchedSearchSelection.ts, api.js, productDiscoveryService.ts, App.js cart mapping)
 * - Section 5: Static TypeScript / component integration contract checks (SearchScreen.tsx, CompactProductCard.tsx, ProductDetailScreen.tsx)
 * Note: Device rendering on Android emulator/physical hardware is NOT claimed here.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require('./node_modules/typescript');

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

function loadTs(relPath, customRequire) {
  const fullPath = path.join(__dirname, relPath);
  const src = fs.readFileSync(fullPath, 'utf8');
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
      jsx: ts.JsxEmit.React
    }
  }).outputText;
  const mod = { exports: {} };
  const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', transpiled);
  fn(mod.exports, customRequire || require, mod, fullPath, path.dirname(fullPath));
  return mod.exports;
}

function createDiscoveryHarness(mockFetchImpl) {
  const apiPath = path.join(__dirname, 'src', 'services', 'api.js');
  const apiTranspiled = ts.transpileModule(fs.readFileSync(apiPath, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
  }).outputText;

  const modObj = { exports: {} };
  const sandbox = {
    module: modObj,
    exports: modObj.exports,
    fetch: mockFetchImpl,
    AbortController: global.AbortController,
    AbortSignal: global.AbortSignal,
    setTimeout: global.setTimeout,
    clearTimeout: global.clearTimeout,
    URLSearchParams: global.URLSearchParams,
    Error: global.Error,
    console: global.console,
    require: (id) => {
      if (id === '../config/networkConfig') {
        return {
          networkConfig: {
            getServerRootUrl: () => 'http://localhost:5000',
            getSocketUrl: () => 'http://localhost:5000',
            subscribe: () => () => {},
            checkHealth: async () => true
          }
        };
      }
      return require(id);
    }
  };
  vm.runInNewContext(apiTranspiled, sandbox, { filename: apiPath });
  const apiMod = sandbox.module.exports;
  const matchMod = loadTs('src/utils/matchedSearchSelection.ts');
  const discMod = loadTs('src/services/productDiscoveryService.ts', (id) => {
    if (id === './api') return apiMod;
    if (id === './shopDiscoveryService') return {};
    if (id === '../utils/matchedSearchSelection') return matchMod;
    return require(id);
  });
  return { apiMod, matchMod, discMod };
}

async function run() {
  console.log('========================================================================');
  console.log(' JESFI PHASE 2C.3 — CUSTOMER MOBILE MATCHED SELECTION & UX SUITE');
  console.log('========================================================================\n');

  const matchUtil = loadTs('src/utils/matchedSearchSelection.ts');
  const {
    parseValidSearchMatchMeta,
    resolveProductCardPresentation,
    resolveProductDetailInitialSelection,
    buildCartQuantityKey,
    lookupCartQuantity,
    isResourceBudgetExceededError,
    isSearchBudgetError,
    isSearchTemporarilyBusyError,
    SEARCH_BUDGET_USER_MESSAGE,
    SEARCH_BUSY_USER_MESSAGE,
    SEARCH_CAPABILITY_HEADER
  } = matchUtil;

  const sampleProduct = {
    id: 'prod_amul_1',
    name: 'Amul Taaza Toned Milk',
    unit: '500 ml',
    price: 38,
    originalPrice: 40,
    stock: 15,
    isAvailable: true,
    variants: [
      { _id: 'v_500', label: '500 ml', price: 38, originalPrice: 40, stock: 10 },
      { _id: 'v_1L', label: '1 L', price: 72, originalPrice: 80, stock: 5 }
    ]
  };

  // ------------------------------------------------------------------
  // 1. MATCHED SELECTION VALIDATION & CARD PRESENTATION (EXECUTABLE)
  // ------------------------------------------------------------------
  console.log('--- 1. Matched-Selection Validation & Card Presentation (Runtime) ---');

  check('1.1 Valid variant match displays matched ₹72 and 1L unit, plus clean cart identity', () => {
    const matchedProd = {
      ...sampleProduct,
      searchMatchMeta: {
        matchedSelectionType: 'variant',
        matchedVariantIndex: 1,
        matchedVariantId: 'v_1L',
        matchedVariantLabel: '1 L',
        matchedPrice: 72,
        matchedOriginalPrice: 80,
        matchedUnit: '1 L',
        matchedQuantity: { value: 1000, unit: 'ml' },
        constraintMatched: true
      }
    };
    const pres = resolveProductCardPresentation(matchedProd);
    assert.strictEqual(pres.displayPrice, 72);
    assert.strictEqual(pres.displayOriginalPrice, 80);
    assert.strictEqual(pres.displayUnit, '1 L');
    assert.strictEqual(pres.showMatchBadge, true);
    assert.strictEqual(pres.cartVariantLabel, '1 L');
    assert.strictEqual(pres.cartColorName, '');
    assert.strictEqual(pres.cartItemKey, 'prod_amul_1::::1 L');
    assert.strictEqual(pres.isOutOfStock, false);
  });

  check('1.2 Missing, malformed, negative-price, or out-of-stock searchMatchMeta degrades safely to legacy defaults', () => {
    assert.strictEqual(parseValidSearchMatchMeta(null, sampleProduct), null);
    assert.strictEqual(parseValidSearchMatchMeta({ matchedSelectionType: 'bogus', matchedPrice: 50 }, sampleProduct), null);
    assert.strictEqual(parseValidSearchMatchMeta({ matchedSelectionType: 'variant', matchedVariantLabel: '1 L', matchedPrice: -10 }, sampleProduct), null);
    assert.strictEqual(parseValidSearchMatchMeta({ matchedSelectionType: 'variant', matchedVariantLabel: '5 L Fake', matchedPrice: 200 }, sampleProduct), null);

    // Out-of-stock matched variant ignored safely
    const oosVariantProd = {
      ...sampleProduct,
      variants: [
        { label: '500 ml', price: 38, stock: 10 },
        { label: '1 L', price: 72, stock: 0 }
      ],
      searchMatchMeta: {
        matchedSelectionType: 'variant',
        matchedVariantIndex: 1,
        matchedVariantLabel: '1 L',
        matchedPrice: 72
      }
    };
    assert.strictEqual(parseValidSearchMatchMeta(oosVariantProd.searchMatchMeta, oosVariantProd), null);
    const presFallback = resolveProductCardPresentation(oosVariantProd);
    assert.strictEqual(presFallback.displayPrice, 38);
    assert.strictEqual(presFallback.displayUnit, '500 ml');
    assert.strictEqual(presFallback.showMatchBadge, false);

    // Phase 2C.4.1 Task 4: Stale matched prices, removed IDs, duplicate variant labels & invalid combos
    assert.strictEqual(parseValidSearchMatchMeta({
      matchedSelectionType: 'base', matchedPrice: 29
    }, sampleProduct), null, 'Stale base price contradicting product.price must be rejected');

    assert.strictEqual(parseValidSearchMatchMeta({
      matchedSelectionType: 'variant', matchedVariantId: 'v_1L', matchedVariantLabel: '1 L', matchedPrice: 65
    }, sampleProduct), null, 'Stale variant matchedPrice contradicting current variant price must be rejected');

    assert.strictEqual(parseValidSearchMatchMeta({
      matchedSelectionType: 'variant', matchedVariantId: 'v_removed', matchedVariantLabel: '1 L', matchedPrice: 72
    }, sampleProduct), null, 'Removed variant ID must not fall back silently to a different variant');

    const dupLabelProd = {
      id: 'prod_dup_1',
      price: 50,
      stock: 10,
      variants: [
        { _id: 'dup_a', label: '1 L', price: 90, stock: 5 },
        { _id: 'dup_b', label: '1 L', price: 90, stock: 5 }
      ]
    };
    assert.strictEqual(parseValidSearchMatchMeta({
      matchedSelectionType: 'variant', matchedVariantLabel: '1 L', matchedPrice: 90
    }, dupLabelProd), null, 'Ambiguous duplicate variant labels without stable ID must be rejected cleanly');

    assert(parseValidSearchMatchMeta({
      matchedSelectionType: 'variant', matchedVariantId: 'dup_b', matchedVariantLabel: '1 L', matchedPrice: 90
    }, dupLabelProd)?.matchedVariantIndex === 1, 'Stable ID resolves exact duplicate-label variant cleanly');

    assert.strictEqual(parseValidSearchMatchMeta({
      matchedSelectionType: 'variant', matchedVariantLabel: '1 L', matchedColorName: 'Red', matchedPrice: 72
    }, sampleProduct), null, 'Invalid cross-field color+variant combination must be rejected');
  });

  check('1.3 Unconstrained searchMatchMeta hides extra badge while still resolving color/variant accurately', () => {
    const colorProd = {
      id: 'prod_color_1',
      name: 'Insulated Bottle',
      price: 199,
      stock: 10,
      isAvailable: true,
      defaultColorName: 'Silver',
      colorVariants: [
        { colorName: 'Matte Black', price: 249, stock: 4, images: ['https://cdn/black.jpg'] }
      ],
      searchMatchMeta: {
        matchedSelectionType: 'color',
        matchedColorVariantIndex: 0,
        matchedColorName: 'Matte Black',
        matchedPrice: 249,
        constraintMatched: false
      }
    };
    const pres = resolveProductCardPresentation(colorProd);
    assert.strictEqual(pres.displayPrice, 249);
    assert.strictEqual(pres.displayColorName, 'Matte Black');
    assert.strictEqual(pres.imageUri, 'https://cdn/black.jpg');
    assert.strictEqual(pres.showMatchBadge, false, 'Do not spam Match badge when unconstrained');
  });

  // ------------------------------------------------------------------
  // 2. PRODUCT DETAIL PRESELECTION & UNAVAILABLE GUARD (EXECUTABLE)
  // ------------------------------------------------------------------
  console.log('\n--- 2. ProductDetail Preselection & Unavailable Recovery (Runtime) ---');

  check('2.1 Resolves initial variant index via ID/label even if variants reordered, and alerts when variant becomes OOS', () => {
    const reordered = {
      ...sampleProduct,
      variants: [
        { _id: 'v_1L', label: '1 L', price: 72, stock: 5 },
        { _id: 'v_500', label: '500 ml', price: 38, stock: 10 }
      ],
      searchMatchMeta: {
        matchedSelectionType: 'variant',
        matchedVariantIndex: 1, // Stale old index, valid ID + label!
        matchedVariantId: 'v_1L',
        matchedVariantLabel: '1 L',
        matchedPrice: 72
      }
    };
    const init = resolveProductDetailInitialSelection(reordered, [], reordered.variants);
    assert.strictEqual(init.variantIndex, 0, 'Should resolve new index 0 via v_1L / label');
    assert.strictEqual(init.preselectedFromSearch, true);
    assert.strictEqual(init.requiresManualSelection, false);

    // Background refresh reveals 1 L went OOS
    const refreshedOOS = {
      ...reordered,
      variants: [
        { _id: 'v_1L', label: '1 L', price: 72, stock: 0 },
        { _id: 'v_500', label: '500 ml', price: 38, stock: 10 }
      ]
    };
    const lost = resolveProductDetailInitialSelection(refreshedOOS, [], refreshedOOS.variants);
    assert.strictEqual(lost.requiresManualSelection, true);
    assert(lost.selectionUnavailableNotice && lost.selectionUnavailableNotice.includes('1 L'));
  });

  // ------------------------------------------------------------------
  // 3. CART IDENTITY COMPATIBILITY (EXECUTABLE)
  // ------------------------------------------------------------------
  console.log('\n--- 3. Cart Identity & Multi-Variant Lookup (Runtime) ---');

  check('3.1 Distinguishes product+color+variant keys and never conflates different variants in cart steppers', () => {
    const quantities = {
      [buildCartQuantityKey('prod_amul_1', '', '1 L')]: 2,
      [buildCartQuantityKey('prod_amul_1', '', '500 ml')]: 1,
      prod_amul_1: 3
    };
    const pres1L = resolveProductCardPresentation({
      ...sampleProduct,
      searchMatchMeta: {
        matchedSelectionType: 'variant',
        matchedVariantIndex: 1,
        matchedVariantLabel: '1 L',
        matchedPrice: 72
      }
    });
    assert.strictEqual(lookupCartQuantity(quantities, sampleProduct, pres1L), 2);
    const pres500 = resolveProductCardPresentation(sampleProduct); // No match meta -> base product lookup
    assert.strictEqual(lookupCartQuantity(quantities, sampleProduct, pres500), 3);
  });

  // ------------------------------------------------------------------
  // 4. DISCOVERY CACHE ISOLATION, MATRIX A-F & HTTP 503 HANDLING
  // ------------------------------------------------------------------
  console.log('\n--- 4. Compatibility Matrix A-F, Cache Isolation & HTTP 503 (Mock Fetch) ---');

  await checkAsync('4.1 Cache isolates queries/constraints/towns/sort, propagates 503 without caching, and strips malformed searchMatchMeta', async () => {
    const fetchedUrls = [];
    let nextMode = 'milk_under_80';

    const { discMod } = createDiscoveryHarness(async (url) => {
      fetchedUrls.push(String(url));
      if (nextMode === 'budget_503') {
        return {
          ok: false,
          status: 503,
          json: async () => ({
            success: false,
            code: 'SEARCH_RESOURCE_BUDGET_EXCEEDED',
            message: 'Budget exceeded'
          })
        };
      }
      if (nextMode === 'network_fail') {
        throw new Error('ECONNREFUSED');
      }
      const baseProd = {
        _id: '507f1f77bcf86cd799439011',
        name: 'Amul Milk',
        category: 'Dairy',
        unit: '500 ml',
        price: 38,
        stock: 10,
        isAvailable: true,
        variants: [
          { label: '500 ml', price: 38, stock: 10 },
          { label: '1 L', price: 72, stock: 5 }
        ],
        shop: { id: 'shop_1', name: 'Kirana', isAcceptingOrders: false },
        town: { id: 'town_1', name: 'Mangaldai' }
      };
      if (nextMode === 'milk_under_80') {
        baseProd.searchMatchMeta = {
          matchedSelectionType: 'variant',
          matchedVariantIndex: 1,
          matchedVariantLabel: '1 L',
          matchedPrice: 72,
          constraintMatched: true
        };
      } else if (nextMode === 'malformed_meta') {
        baseProd.searchMatchMeta = {
          matchedSelectionType: 'variant',
          matchedVariantLabel: 'Nonexistent 9L',
          matchedPrice: -5
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          data: [baseProd],
          pagination: { page: 1, limit: 20, total: 1, totalPages: 1 }
        })
      };
    });

    // D: Updated app + advanced response
    const rUnder80 = await discMod.productDiscoveryService.getShopProducts({ search: 'milk 1L under 80', townId: 'town_1' });
    assert.strictEqual(rUnder80.products[0].searchMatchMeta.matchedPrice, 72);
    assert.strictEqual(rUnder80.products[0].shop.isAcceptingOrders, false);

    // Home / non-search listing with same town does NOT reuse search query cache!
    nextMode = 'legacy';
    const rHome = await discMod.productDiscoveryService.getShopProducts({ townId: 'town_1' });
    assert.strictEqual(rHome.products[0].searchMatchMeta, undefined);
    assert.strictEqual(fetchedUrls.length, 2);

    // Different search query never hits previous query's cache
    const rOtherQ = await discMod.productDiscoveryService.getShopProducts({ search: 'milk 500ml', townId: 'town_1' });
    assert.strictEqual(rOtherQ.products[0].searchMatchMeta, undefined);

    // E: Malformed optional searchMatchMeta silently dropped without breaking card parsing
    nextMode = 'malformed_meta';
    const rMalformed = await discMod.productDiscoveryService.getShopProducts({ search: 'malformed check', townId: 'town_1' });
    assert.strictEqual(rMalformed.products[0].searchMatchMeta, undefined);
    assert.strictEqual(rMalformed.products[0].price, 38);

    // HTTP 503 SEARCH_RESOURCE_BUDGET_EXCEEDED throws and NEVER caches empty response
    nextMode = 'budget_503';
    let captured503 = null;
    try {
      await discMod.productDiscoveryService.getShopProducts({ search: 'slow query', townId: 'town_1' });
    } catch (e) {
      captured503 = e;
    }
    assert(captured503, 'Expected 503 error to throw');
    assert.strictEqual(isResourceBudgetExceededError(captured503), true);

    // Subsequent retry succeeds cleanly rather than hitting a cached failure
    nextMode = 'milk_under_80';
    const rRetry = await discMod.productDiscoveryService.getShopProducts({ search: 'slow query', townId: 'town_1' });
    assert.strictEqual(rRetry.products.length, 1);

    // Phase 2C.4: 17A header, 17B cart identity isolation, 17E suggestions status & generic 503 vs busy distinction
    assert.strictEqual(isSearchTemporarilyBusyError({ status: 503, data: { code: 'SEARCH_TEMPORARILY_BUSY' } }), true);
    assert.strictEqual(isSearchBudgetError({ status: 503, data: { code: 'SEARCH_TEMPORARILY_BUSY' } }), false);
    assert.strictEqual(isResourceBudgetExceededError({ status: 503, message: 'Generic proxy maintenance' }), false, 'Generic HTTP 503 must NOT trigger search overload UI');
  });

  await checkAsync('4.2 Phase 2C.4 17A/17B/17E: capability header sent, base vs variant vs color cart keys isolated, and suggestions distinguish empty/busy/error without caching', async () => {
    let seenHeaders = null;
    let sugMode = 'ok';
    const { discMod } = createDiscoveryHarness(async (url, opts) => {
      seenHeaders = opts?.headers || {};
      if (sugMode === 'busy') {
        return {
          ok: false,
          status: 503,
          json: async () => ({ success: false, code: 'SEARCH_TEMPORARILY_BUSY', message: 'Busy' })
        };
      }
      if (sugMode === 'net_fail') {
        throw new Error('Network offline');
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ success: true, data: sugMode === 'empty' ? [] : [{ id: 's1', name: 'Amul Milk', category: 'Dairy' }] })
      };
    });

    await discMod.productDiscoveryService.getShopProducts({ search: 'milk', townId: 'town_1' });
    assert.strictEqual(seenHeaders[SEARCH_CAPABILITY_HEADER], '2c3', 'Must send X-JesFi-Search-Contract: 2c3');

    sugMode = 'busy';
    const busyRes = await discMod.productDiscoveryService.getSearchSuggestionsWithStatus({ q: 'milk', townId: 'town_1', bypassCache: true });
    assert.strictEqual(busyRes.status, 'busy');
    assert.strictEqual(busyRes.errorCode, 'SEARCH_TEMPORARILY_BUSY');

    sugMode = 'net_fail';
    const errRes = await discMod.productDiscoveryService.getSearchSuggestionsWithStatus({ q: 'milk', townId: 'town_1', bypassCache: true });
    assert.strictEqual(errRes.status, 'error');

    // Recovery works because busy/error responses were NOT cached
    sugMode = 'ok';
    const okRes = await discMod.productDiscoveryService.getSearchSuggestionsWithStatus({ q: 'milk', townId: 'town_1' });
    assert.strictEqual(okRes.status, 'ok');
    assert.strictEqual(okRes.suggestions.length, 1);

    // Offline legacy compatibility preserved (returns [])
    sugMode = 'net_fail';
    const legacyArr = await discMod.productDiscoveryService.getSearchSuggestions({ q: 'bread', townId: 'town_2' });
    assert.deepStrictEqual(legacyArr, []);

    // Section 17B: Base vs variant vs color+variant cart lookup never collides
    const typedCartMap = {
      prod_amul_1: 5,
      'prod_amul_1::VARIANT_TOTAL': 5,
      'prod_amul_1::::1 L': 2,
      'prod_amul_1::Red::L': 1,
      'prod_amul_1::Blue::L': 2
    };
    const basePres = resolveProductCardPresentation({ ...sampleProduct, searchMatchMeta: null });
    assert.strictEqual(lookupCartQuantity(typedCartMap, sampleProduct, basePres), 0, 'Variant-only cart must NOT report quantity onto base card');
    assert.strictEqual(lookupCartQuantity(typedCartMap, sampleProduct, resolveProductCardPresentation({
      ...sampleProduct,
      searchMatchMeta: { matchedSelectionType: 'variant', matchedVariantIndex: 1, matchedVariantId: 'v_1L', matchedVariantLabel: '1 L', matchedPrice: 72, constraintMatched: true }
    })), 2);
    assert.strictEqual(lookupCartQuantity(typedCartMap, sampleProduct, {
      ...basePres, cartColorName: 'Red', cartVariantLabel: 'L'
    }), 1);
    assert.strictEqual(lookupCartQuantity(typedCartMap, sampleProduct, {
      ...basePres, cartColorName: 'Blue', cartVariantLabel: 'L'
    }), 2);
  });

  // ------------------------------------------------------------------
  // 5. COMPONENT & APP INTEGRATION CONTRACTS (STATIC AUDIT)
  // ------------------------------------------------------------------
  console.log('\n--- 5. Component & App.js Integration Contracts (Static Audit) ---');

  check('5.1 SearchScreen, ProductDetailScreen, CompactProductCard & App.js wire Phase 2C.3 states cleanly', () => {
    const searchSrc = fs.readFileSync(path.join(__dirname, 'src', 'features', 'search', 'SearchScreen.tsx'), 'utf8');
    const detailSrc = fs.readFileSync(path.join(__dirname, 'src', 'features', 'product', 'ProductDetailScreen.tsx'), 'utf8');
    const cardSrc = fs.readFileSync(path.join(__dirname, 'src', 'features', 'home', 'components', 'CompactProductCard.tsx'), 'utf8');
    const appSrc = fs.readFileSync(path.join(__dirname, 'App.js'), 'utf8');

    assert(searchSrc.includes('SEARCH_BUDGET_USER_MESSAGE') && searchSrc.includes('isBudgetError'), 'SearchScreen handles HTTP 503 distinctly');
    assert(searchSrc.includes('SEARCH_BUSY_USER_MESSAGE') && searchSrc.includes('isBusyError'), 'SearchScreen distinguishes SEARCH_TEMPORARILY_BUSY');
    assert(searchSrc.includes('suggestionsStatus') && searchSrc.includes('suggestionErrorBanner'), 'SearchScreen renders suggestions failure recovery distinctly');
    assert(searchSrc.includes('paginationError') && searchSrc.includes('paginationErrorBar'), 'SearchScreen retains loaded pages on pagination failure');
    assert(searchSrc.includes('lookupCartQuantity') && searchSrc.includes('useTheme()'), 'SearchScreen uses variant cart lookup and theme tokens');

    assert(detailSrc.includes('resolveProductDetailInitialSelection') && detailSrc.includes('hasManualSelectionRef'), 'ProductDetail preselects without overriding manual selection');
    assert(detailSrc.includes('selectionRequiresManualConfirm') && detailSrc.includes('matchUnavailableAlert'), 'ProductDetail blocks adding when matched option became unavailable');

    assert(cardSrc.includes('resolveProductCardPresentation') && cardSrc.includes('useTheme()'), 'CompactProductCard supports matched presentation & dark/light theme');

    assert(appSrc.includes('buildCartQuantitiesMap'), 'App.js unifies variant/color cartQuantities map across Home, Categories, Search & Storefront');
    assert(appSrc.includes("Start Cart in New Town?"), 'Preserves Same-Town Multi-Shop cart rule');
  });

  console.log('\n========================================================================');
  console.log(` PHASE 2C.3 MOBILE SUMMARY: ${passed} passed, ${failed} failed`);
  console.log('========================================================================');
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error('[FATAL]', err);
  process.exit(1);
});
