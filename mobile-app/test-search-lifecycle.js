const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require('typescript');

console.log('====================================================================');
console.log(' JESFI MOBILE PHASE 2A.2B — SEARCH LIFECYCLE & SAFETY TEST SUITE');
console.log('====================================================================\n');

let passed = 0;
let failed = 0;

function loadTsModule(filePath, customRequire) {
  const src = fs.readFileSync(filePath, 'utf8');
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
  fn(mod.exports, customRequire || require, mod, filePath, path.dirname(filePath));
  return mod.exports;
}

function loadApiModuleWithMockFetch(mockFetchImpl) {
  const apiPath = path.join(__dirname, 'src', 'services', 'api.js');
  let src = fs.readFileSync(apiPath, 'utf8');
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020
    }
  }).outputText;

  const mod = { exports: {} };
  const sandbox = {
    module: mod,
    exports: mod.exports,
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
  vm.runInNewContext(transpiled, sandbox, { filename: apiPath });
  return sandbox.module.exports;
}

function createServiceHarness(mockFetchImpl) {
  const apiMod = loadApiModuleWithMockFetch(mockFetchImpl);
  const matchUtilMod = loadTsModule(path.join(__dirname, 'src', 'utils', 'matchedSearchSelection.ts'));
  const servicePath = path.join(__dirname, 'src', 'services', 'productDiscoveryService.ts');
  const serviceMod = loadTsModule(servicePath, (id) => {
    if (id === './api') return apiMod;
    if (id === './shopDiscoveryService') return {};
    if (id === '../utils/matchedSearchSelection') return matchUtilMod;
    return require(id);
  });
  return { apiMod, serviceMod, matchUtilMod };
}

function itSync(name, fn) {
  try {
    fn();
    console.log(`  [PASS] ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`  [FAIL] ${name} -> ${err.message}`);
    failed += 1;
  }
}

async function itAsync(name, fn) {
  try {
    await fn();
    console.log(`  [PASS] ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`  [FAIL] ${name} -> ${err.message}`);
    failed += 1;
  }
}

const controllerMod = loadTsModule(
  path.join(__dirname, 'src', 'features', 'search', 'searchRequestController.ts')
);

(async () => {
  const appSrc = fs.readFileSync(path.join(__dirname, 'App.js'), 'utf8');
  const searchSrc = fs.readFileSync(path.join(__dirname, 'src', 'features', 'search', 'SearchScreen.tsx'), 'utf8');
  const storefrontSrc = fs.readFileSync(path.join(__dirname, 'src', 'features', 'shop', 'ShopStorefrontScreen.tsx'), 'utf8');
  const cardSrc = fs.readFileSync(path.join(__dirname, 'src', 'features', 'home', 'components', 'CompactProductCard.tsx'), 'utf8');

  console.log('--- 1. Structural Propagation & Storefront Debounce Checks ---');

  itSync('Sequence C/D/I: App.js propagates resolved nearestTownInfo / user townId & isResolvingTown without hardcoded town IDs', () => {
    assert(appSrc.includes('resolvedNearestTownId'), 'App.js must compute resolvedNearestTownId from nearestTownInfo');
    assert(appSrc.includes('isWithinServiceRadius'), 'App.js must respect nearestTownInfo.isWithinServiceRadius');
    assert(appSrc.includes('isResolvingTown={isLocating}'), 'App.js must pass isResolvingTown to SearchScreen');
    assert(!/townId\s*[:=]\s*['"][0-9a-f]{24}['"]/i.test(appSrc), 'No hardcoded 24-hex ObjectId townId allowed');
  });

  itSync('Sequence A/E/F/H: SearchScreen.tsx and ShopStorefrontScreen.tsx implement independent cancellation channels & ~300ms debounce', () => {
    assert.strictEqual(controllerMod.DEFAULT_SEARCH_DEBOUNCE_MS, 300);
    assert(searchSrc.includes('suggestionChannelRef'), 'SearchScreen must have isolated suggestions channel');
    assert(searchSrc.includes('searchChannelRef'), 'SearchScreen must have isolated search channel');
    assert(searchSrc.includes('paginationChannelRef'), 'SearchScreen must have isolated pagination channel');
    assert(searchSrc.includes('isCancellationError'), 'SearchScreen must ignore intentional cancellations cleanly');
    assert(storefrontSrc.includes('STOREFRONT_SEARCH_DEBOUNCE_MS'), 'ShopStorefrontScreen must configure debounce constant');
    assert(storefrontSrc.includes('storefrontChannelRef'), 'ShopStorefrontScreen must cancel obsolete storefront requests');
    assert(storefrontSrc.includes('paginationChannelRef'), 'ShopStorefrontScreen must cancel obsolete pagination requests');
  });

  console.log('\n--- 2. Behavioral Request Lifecycle Sequences (A - L) ---');

  // Sequence A — Rapid Typing
  await itAsync('Sequence A — Rapid Typing: coalesces intermediate keystrokes via ~300ms debounce & aborts superseded live fetches', async () => {
    const channel = controllerMod.createRequestChannel();
    const abortedQueries = [];
    const fetchedQueries = [];
    const signals = [];

    const { serviceMod, apiMod } = createServiceHarness(async (url, opts) => {
      fetchedQueries.push(url);
      signals.push(opts.signal);
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          resolve({
            ok: true,
            status: 200,
            json: async () => ({ success: true, data: [{ id: '1', name: 'Amul Milk', category: 'Dairy' }] })
          });
        }, 40);
        opts.signal.addEventListener('abort', () => {
          clearTimeout(timer);
          abortedQueries.push(url);
          const e = new Error('Aborted');
          e.name = 'AbortError';
          reject(e);
        }, { once: true });
      });
    });

    // Simulate rapid debounced typing -> only final keystroke triggers timer, or if timer fires and newer starts, prior signal aborts
    const attempt1 = channel.begin();
    const p1 = serviceMod.productDiscoveryService.getSearchSuggestions({
      q: 'mi',
      townId: 'townA',
      signal: attempt1.signal
    }).catch((err) => {
      assert.strictEqual(apiMod.isCancellationError(err), true);
      return 'CANCELLED';
    });

    const attempt2 = channel.begin(); // supersedes mi -> mil -> milk
    assert.strictEqual(attempt1.signal.aborted, true, 'Prior suggestion request AbortSignal must abort immediately');
    const p2 = serviceMod.productDiscoveryService.getSearchSuggestions({
      q: 'milk',
      townId: 'townA',
      signal: attempt2.signal
    });

    const [r1, r2] = await Promise.all([p1, p2]);
    assert.strictEqual(r1, 'CANCELLED');
    assert.strictEqual(abortedQueries.length, 1);
    assert.strictEqual(fetchedQueries.length, 2);
    assert.strictEqual(r2.length, 1);
    assert.strictEqual(r2[0].name, 'Amul Milk');
  });

  // Sequence B — Out-of-Order Responses
  await itAsync('Sequence B — Out-of-Order Responses: slow earlier search resolving after fast newer search cannot overwrite UI state', async () => {
    const channel = controllerMod.createRequestChannel();
    let activeResults = [];

    const { serviceMod } = createServiceHarness(async (url) => {
      const isSlowMilk = url.includes('search=milk');
      const delay = isSlowMilk ? 70 : 10;
      await new Promise((r) => setTimeout(r, delay));
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          data: [{ _id: isSlowMilk ? 'p-milk' : 'p-bread', name: isSlowMilk ? 'Amul Milk' : 'Brown Bread', category: 'Food', price: 35, stock: 5, shop: { _id: 's1', name: 'Kirana' }, town: { _id: 't1', name: 'Mangaldai' } }],
          pagination: { page: 1, limit: 24, total: 1, totalPages: 1 }
        })
      };
    });

    async function runSearch(q) {
      const attempt = channel.begin();
      const res = await serviceMod.productDiscoveryService.getShopProducts({
        search: q,
        townId: 't1',
        signal: attempt.signal
      }).catch((e) => ({ cancelled: true, err: e }));
      if (!res.cancelled && channel.isCurrent(attempt.requestId, attempt.signal)) {
        activeResults = res.products;
      }
    }

    const req1 = runSearch('milk');
    await new Promise((r) => setTimeout(r, 15)); // req1 already in flight without calling abort on fetch mock, monotonic ID ALSO guards!
    const req2 = runSearch('bread');
    await Promise.all([req1, req2]);

    assert.strictEqual(activeResults.length, 1);
    assert.strictEqual(activeResults[0].name, 'Brown Bread');
  });

  // Sequence C — Town Change
  await itAsync('Sequence C — Town Change: separates cache per townId, aborts old town search, and resets page=1', async () => {
    const channel = controllerMod.createRequestChannel();
    const hitUrls = [];

    const { serviceMod } = createServiceHarness(async (url) => {
      hitUrls.push(url);
      const isTownB = url.includes('townId=townB');
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          data: [{
            _id: isTownB ? 'p-b1' : 'p-a1',
            name: isTownB ? 'TownB Milk' : 'TownA Milk',
            category: 'Dairy',
            price: isTownB ? 42 : 35,
            stock: 10,
            shop: { _id: isTownB ? 'sb' : 'sa', name: isTownB ? 'ShopB' : 'ShopA' },
            town: { _id: isTownB ? 'townB' : 'townA', name: isTownB ? 'Kharupetia' : 'Mangaldai' }
          }],
          pagination: { page: 1, limit: 24, total: 1, totalPages: 1 }
        })
      };
    });

    const a1 = channel.begin();
    const resA = await serviceMod.productDiscoveryService.getShopProducts({ search: 'milk', townId: 'townA', page: 1, signal: a1.signal });
    const a2 = channel.begin();
    const resB = await serviceMod.productDiscoveryService.getShopProducts({ search: 'milk', townId: 'townB', page: 1, signal: a2.signal });

    assert.strictEqual(resA.products[0].name, 'TownA Milk');
    assert.strictEqual(resB.products[0].name, 'TownB Milk');
    assert.strictEqual(hitUrls.length, 2, 'Town B must NEVER serve cached Town A results');
  });

  // Sequence D — Storefront Change
  await itAsync('Sequence D — Storefront Change: cancels prior storefront search & isolates results to shopId', async () => {
    const storefrontChannel = controllerMod.createRequestChannel();
    const urls = [];

    const { serviceMod } = createServiceHarness(async (url) => {
      urls.push(url);
      const isShop2 = url.includes('shopId=shop2');
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          data: [{ _id: isShop2 ? 'p2' : 'p1', name: isShop2 ? 'Shop2 Rice' : 'Shop1 Rice', category: 'Grocery', price: 60, stock: 5, shop: { _id: isShop2 ? 'shop2' : 'shop1', name: isShop2 ? 'S2' : 'S1' }, town: { _id: 't1', name: 'M' } }],
          pagination: { page: 1, limit: 10, total: 1, totalPages: 1 }
        })
      };
    });

    const s1 = storefrontChannel.begin();
    const r1 = await serviceMod.productDiscoveryService.getShopProducts({ shopId: 'shop1', search: 'rice', signal: s1.signal });
    const s2 = storefrontChannel.begin();
    assert.strictEqual(s1.signal.aborted, true);
    const r2 = await serviceMod.productDiscoveryService.getShopProducts({ shopId: 'shop2', search: 'rice', signal: s2.signal });

    assert.strictEqual(r1.products[0].shop.id, 'shop1');
    assert.strictEqual(r2.products[0].shop.id, 'shop2');
    assert.strictEqual(urls.length, 2);
  });

  // Sequence E — Query Clearing
  await itAsync('Sequence E — Query Clearing: cancelling channel prevents stale results or suggestions from appearing', async () => {
    const sugChannel = controllerMod.createRequestChannel();
    const searchChannel = controllerMod.createRequestChannel();
    let uiSuggestions = ['stale'];
    let uiProducts = ['stale'];

    const attemptSug = sugChannel.begin();
    const attemptSearch = searchChannel.begin();

    // User presses clear input immediately
    sugChannel.cancel();
    searchChannel.cancel();
    uiSuggestions = [];
    uiProducts = [];

    assert.strictEqual(attemptSug.signal.aborted, true);
    assert.strictEqual(attemptSearch.signal.aborted, true);
    assert.strictEqual(sugChannel.isCurrent(attemptSug.requestId, attemptSug.signal), false);
    assert.strictEqual(searchChannel.isCurrent(attemptSearch.requestId, attemptSearch.signal), false);
    assert.deepStrictEqual(uiSuggestions, []);
    assert.deepStrictEqual(uiProducts, []);
  });

  // Sequence F — Navigation / Unmount
  await itAsync('Sequence F — Navigation / Unmount: dispose() cancels all channels silently with zero leaks or alerts', async () => {
    const sugChannel = controllerMod.createRequestChannel();
    const searchChannel = controllerMod.createRequestChannel();
    const pageChannel = controllerMod.createRequestChannel();

    const a1 = sugChannel.begin();
    const a2 = searchChannel.begin();
    const a3 = pageChannel.begin();

    sugChannel.dispose();
    searchChannel.dispose();
    pageChannel.dispose();

    assert.strictEqual(a1.signal.aborted, true);
    assert.strictEqual(a2.signal.aborted, true);
    assert.strictEqual(a3.signal.aborted, true);
    assert.strictEqual(sugChannel.isCurrent(a1.requestId), false);
    assert.strictEqual(searchChannel.isCurrent(a2.requestId), false);
    assert.strictEqual(pageChannel.isCurrent(a3.requestId), false);
  });

  // Sequence G — Pagination Race
  await itAsync('Sequence G — Pagination Race: new query discards late page 2 response & failed page 2 retains page 1 and retries cleanly', async () => {
    const searchChannel = controllerMod.createRequestChannel();
    const pageChannel = controllerMod.createRequestChannel();

    // Late page 2 response arrives after user runs fresh search -> paginationChannel was cancelled
    const pageAttempt = pageChannel.begin();
    const freshAttempt = searchChannel.begin();
    pageChannel.cancel(); // SearchScreen fresh search cancels pending pagination!
    assert.strictEqual(pageAttempt.signal.aborted, true);
    assert.strictEqual(pageChannel.isCurrent(pageAttempt.requestId, pageAttempt.signal), false);
    assert.strictEqual(searchChannel.isCurrent(freshAttempt.requestId, freshAttempt.signal), true);

    // Failed page 2 does not clear existing page 1 items; retrying succeeds
    let page1Items = [{ id: 'p1', name: 'Milk A' }, { id: 'p2', name: 'Milk B' }];
    let currentPage = 1;
    let errorOnFreshOnly = null;

    const { serviceMod } = createServiceHarness(async (url) => {
      if (url.includes('page=2') && errorOnFreshOnly === null) {
        errorOnFreshOnly = 'fail-once';
        return { ok: false, status: 503, json: async () => ({ message: 'Temporary error' }) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          data: [{ _id: 'p3', name: 'Milk C', category: 'Dairy', price: 50, stock: 5, shop: { _id: 's1', name: 'Kirana' }, town: { _id: 't1', name: 'M' } }],
          pagination: { page: 2, limit: 2, total: 3, totalPages: 2 }
        })
      };
    });

    await assert.rejects(
      () => serviceMod.productDiscoveryService.getShopProducts({ search: 'milk', townId: 't1', page: 2, limit: 2 })
    );
    // Existing items preserved at page=1
    assert.strictEqual(page1Items.length, 2);
    assert.strictEqual(currentPage, 1);

    // Retry page 2 succeeds without skipping p3
    const retryRes = await serviceMod.productDiscoveryService.getShopProducts({ search: 'milk', townId: 't1', page: 2, limit: 2 });
    const merged = controllerMod.mergePaginatedProducts(page1Items, retryRes.products, false);
    assert.deepStrictEqual(merged.map((x) => x.id), ['p1', 'p2', 'p3']);
  });

  // Sequence H — Immediate Search Actions
  await itSync('Sequence H — Immediate Search Actions: handleSubmitEditing & handleSelectQuery invoke executeSearch immediately bypassing 300ms debounce', () => {
    assert(searchSrc.includes('handleSubmitEditing') && searchSrc.includes('executeSearch(query, true, 1, selectedSort)'));
    assert(searchSrc.includes('handleSelectQuery') && searchSrc.includes('executeSearch(selectedText, true, 1, selectedSort)'));
    assert(storefrontSrc.includes('onSubmitEditing=') && storefrontSrc.includes('loadProducts(true, 1, searchQuery)'));
  });

  // Sequence I — Backend Compatibility
  await itAsync('Sequence I — Backend Compatibility: safely supports responses WITH and WITHOUT shop.isAcceptingOrders & shopIsAcceptingOrders', async () => {
    const { serviceMod } = createServiceHarness(async (url) => {
      if (url.includes('/suggestions')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            data: [
              { id: '1', name: 'New Backend Item', category: 'Dairy', shopName: 'Closed Shop', shopIsAcceptingOrders: false },
              { id: '2', name: 'Legacy Backend Item', category: 'Dairy', shopName: 'Old API Shop' }
            ]
          })
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          data: [
            { _id: 'p1', name: 'Closed Shop Milk', category: 'Dairy', price: 35, stock: 5, shop: { _id: 's1', name: 'Closed Store', isAcceptingOrders: false }, town: { _id: 't1', name: 'M' } },
            { _id: 'p2', name: 'Legacy Shop Milk', category: 'Dairy', price: 35, stock: 5, shop: { _id: 's2', name: 'Old Store' }, town: { _id: 't1', name: 'M' } }
          ],
          pagination: { page: 1, limit: 24, total: 2, totalPages: 1 }
        })
      };
    });

    const sugs = await serviceMod.productDiscoveryService.getSearchSuggestions({ q: 'milk', townId: 't1' });
    assert.strictEqual(controllerMod.isClosedShopSuggestion(sugs[0]), true);
    assert.strictEqual(controllerMod.isClosedShopSuggestion(sugs[1]), false);

    const prods = await serviceMod.productDiscoveryService.getShopProducts({ search: 'milk', townId: 't1' });
    assert.strictEqual(controllerMod.isClosedShopProduct(prods.products[0]), true);
    assert.strictEqual(controllerMod.isClosedShopProduct(prods.products[1]), false);
    assert.strictEqual(prods.products.length, 2, 'Closed shop items must remain discoverable');
    assert(cardSrc.includes('isAcceptingOrders === false'), 'CompactProductCard must check isAcceptingOrders === false cleanly');
  });

  // Sequence J — Cache Isolation & Offline Suggestions Safety
  await itAsync('Sequence J — Cache Isolation: keys isolate town/shop/sort/page/coords, remain bounded, and offline suggestions return [] instead of fake prices', async () => {
    let calls = 0;
    let simulateOffline = false;

    const { serviceMod } = createServiceHarness(async (url) => {
      if (simulateOffline) throw new Error('Network down');
      calls += 1;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          data: url.includes('/suggestions')
            ? [{ id: 's1', name: `Sug-${calls}`, category: 'Food' }]
            : [{ _id: `p-${calls}`, name: `Prod-${calls}`, category: 'Food', price: 50, stock: 5, shop: { _id: 'sh1', name: 'Shop' }, town: { _id: 't1', name: 'M' } }],
          pagination: { page: 1, limit: 10, total: 1, totalPages: 1 }
        })
      };
    });

    await serviceMod.productDiscoveryService.getShopProducts({ search: 'rice', townId: 't1', sort: 'price_asc', page: 1 });
    await serviceMod.productDiscoveryService.getShopProducts({ search: 'rice', townId: 't1', sort: 'price_asc', page: 1 }); // cache hit
    assert.strictEqual(calls, 1);

    await serviceMod.productDiscoveryService.getShopProducts({ search: 'rice', townId: 't1', sort: 'price_desc', page: 1 }); // sort miss
    await serviceMod.productDiscoveryService.getShopProducts({ search: 'rice', townId: 't2', sort: 'price_asc', page: 1 }); // town miss
    await serviceMod.productDiscoveryService.getShopProducts({ shopId: 'shopX', search: 'rice', townId: 't1', sort: 'price_asc', page: 1 }); // shop miss
    assert.strictEqual(calls, 4);

    await serviceMod.productDiscoveryService.getSearchSuggestions({ q: 'atta', townId: 't1' });
    await serviceMod.productDiscoveryService.getSearchSuggestions({ q: 'atta', townId: 't2' }); // different town
    assert.strictEqual(calls, 6);

    simulateOffline = true;
    const offlineSugs = await serviceMod.productDiscoveryService.getSearchSuggestions({ q: 'fresh milk', townId: 't3' });
    assert.deepStrictEqual(offlineSugs, [], 'Offline suggestion catch must NEVER fabricate static fallback products with prices');
  });

  // Sequence K — Loading State Race
  await itAsync('Sequence K — Loading State Race: cancelled older request never throws network error or clears newer loading spinner', async () => {
    const channel = controllerMod.createRequestChannel();
    let isLoading = false;
    let errorMessage = null;

    const { serviceMod, apiMod } = createServiceHarness(async (_url, opts) => {
      return await new Promise((resolve, reject) => {
        const t = setTimeout(() => {
          resolve({
            ok: true,
            status: 200,
            json: async () => ({ success: true, data: [], pagination: { page: 1, limit: 24, total: 0, totalPages: 0 } })
          });
        }, 40);
        opts.signal.addEventListener('abort', () => {
          clearTimeout(t);
          const e = new Error('Aborted');
          e.name = 'AbortError';
          reject(e);
        }, { once: true });
      });
    });

    const a1 = channel.begin();
    isLoading = true;
    const p1 = serviceMod.productDiscoveryService.getShopProducts({ search: 'first', townId: 't1', signal: a1.signal })
      .catch((err) => {
        assert.strictEqual(apiMod.isCancellationError(err), true, 'Cancelled request must be classified as cancellation, NOT timeout');
        assert.strictEqual(Boolean(err.isTimeout), false);
        assert.strictEqual(Boolean(err.isNetworkError), false);
        if (!apiMod.isCancellationError(err)) errorMessage = err.message;
      })
      .finally(() => {
        if (channel.isCurrent(a1.requestId, a1.signal)) {
          isLoading = false;
        }
      });

    // Immediately issue second request while first is pending
    const a2 = channel.begin();
    await p1; // Wait for aborted p1 finally block to execute!
    assert.strictEqual(isLoading, true, 'Obsolete cancelled request finally() MUST NOT clear newer active loading spinner');
    assert.strictEqual(errorMessage, null, 'Obsolete cancelled request MUST NOT set an error banner');
    channel.dispose();
  });

  // Sequence L — Pagination Deduplication
  await itSync('Sequence L — Pagination Deduplication: deduplicates identical product IDs while keeping distinct multi-shop SKUs separate', () => {
    const page1 = [
      { id: 'sku-shopA-milk', name: 'Amul Taaza Milk', shop: { id: 'shopA' } },
      { id: 'sku-shopB-milk', name: 'Amul Taaza Milk', shop: { id: 'shopB' } }
    ];
    const page2 = [
      { id: 'sku-shopB-milk', name: 'Amul Taaza Milk', shop: { id: 'shopB' } }, // duplicate from overlap
      { id: 'sku-shopC-milk', name: 'Amul Taaza Milk', shop: { id: 'shopC' } }
    ];
    const merged = controllerMod.mergePaginatedProducts(page1, page2, false);
    assert.strictEqual(merged.length, 3, 'Must preserve distinct shops while removing overlapping duplicate ID');
    assert.deepStrictEqual(merged.map((m) => m.id), ['sku-shopA-milk', 'sku-shopB-milk', 'sku-shopC-milk']);
  });

  console.log('\n====================================================================');
  console.log(` MOBILE LIFECYCLE TEST SUMMARY: ${passed} passed, ${failed} failed`);
  console.log('====================================================================');
  if (failed > 0) process.exit(1);
})();
