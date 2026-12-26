'use strict';

/**
 * JesFi Phase 2C.4 — Concurrency Admission, Shared Request Deadline,
 * Multi-Scale Stress & Privacy-Safe Observability Suite (Strictly Offline)
 */

const assert = require('assert');
const { performance, monitorEventLoopDelay } = require('perf_hooks');
const { createIsolatedSearchContext } = require('./fixtures/searchTestHarness');
const { TOWN_IDS, USER_IDS, buildStressCatalog } = require('./fixtures/syntheticSearchCatalog');
const {
  createRequestDeadline,
  SearchBudgetExceededError,
  SearchTemporarilyBusyError,
  SearchClientAbortedError
} = require('./src/search/retrieval/searchConfig');
const {
  createSearchAdmissionController,
  defaultSearchAdmissionController
} = require('./src/search/retrieval/searchAdmissionController');
const {
  defaultSearchTelemetry
} = require('./src/search/retrieval/searchTelemetryService');
const { executeAdvancedProductSearch } = require('./src/search/retrieval/advancedSearchService');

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

async function withFlag(val, fn) {
  const prev = process.env.ADVANCED_SEARCH_V2_ENABLED;
  process.env.ADVANCED_SEARCH_V2_ENABLED = val;
  try {
    return await fn();
  } finally {
    if (prev === undefined) delete process.env.ADVANCED_SEARCH_V2_ENABLED;
    else process.env.ADVANCED_SEARCH_V2_ENABLED = prev;
  }
}

async function main() {
  console.log('========================================================================');
  console.log(' JESFI PHASE 2C.4 — RESOURCE PROTECTION, STRESS & TELEMETRY SUITE');
  console.log('========================================================================\n');

  // ------------------------------------------------------------------------
  // 1. Shared End-to-End Request Deadline
  // ------------------------------------------------------------------------
  console.log('--- 1. Shared End-to-End Request Deadline ---');

  await runAsync('1.1 createRequestDeadline enforces strictly positive remainingMongoMs and throws after expiry', async () => {
    const dl = createRequestDeadline(50);
    assert(dl.remainingMongoMs() > 0 && dl.remainingMongoMs() <= 50);
    dl.assertWithinBudget('initial');
    await new Promise((r) => setTimeout(r, 65));
    assert.strictEqual(dl.isExpired(), true);
    assert.strictEqual(dl.remainingMongoMs(25), 25, 'Mongo floor stays >= 25ms when assertWithinBudget handles expiry');
    assert.throws(() => dl.assertWithinBudget('late_stage'), (err) => {
      return err instanceof SearchBudgetExceededError && err.code === 'SEARCH_RESOURCE_BUDGET_EXCEEDED' && err.status === 503;
    });
  });

  await runAsync('1.2 Route & service close cursors and release permits cleanly when request deadline expires mid-scan', async () => {
    const stress100 = buildStressCatalog(120);
    const ctx = createIsolatedSearchContext(stress100);
    defaultSearchAdmissionController.resetForTests();

    const expiredDeadline = createRequestDeadline(50);
    await new Promise((r) => setTimeout(r, 60));

    let caught = null;
    try {
      await defaultSearchAdmissionController.withAdmission('search', {}, async () => {
        return await executeAdvancedProductSearch({
          ProductModel: ctx.mocks.ProductMock,
          ShopModel: ctx.mocks.ShopMock,
          TownModel: ctx.mocks.TownMock,
          applyPublicCatalogFilter: (f) => f,
          attachShopAndTownRefs: (d, sm, tm) => ({ ...d, shop: sm[String(d.shop)] || d.shop, town: tm[String(d.town)] || d.town }),
          sanitizeProduct: (d) => d,
          hydrationSelect: 'name retailPrice price stock isAvailable shop town',
          activeShopIds: stress100.shops.filter((s) => s.isActive).map((s) => s._id),
          activeTownIds: stress100.towns.filter((t) => t.isActive).map((t) => t._id),
          shopMap: Object.fromEntries(stress100.shops.map((s) => [s._id.toString(), s])),
          townMap: Object.fromEntries(stress100.towns.map((t) => [t._id.toString(), t])),
          shopDistanceMap: {},
          productFilter: { town: TOWN_IDS.MANGALDAI, isAvailable: true, stock: { $gt: 0 } },
          rawSearch: 'milk',
          cleanSort: 'distance_asc',
          parsedPage: 1,
          parsedLimit: 20,
          deadline: expiredDeadline
        });
      });
    } catch (e) {
      caught = e;
    }

    assert(caught instanceof SearchBudgetExceededError);
    assert.strictEqual(caught.status, 503);
    assert.strictEqual(caught.code, 'SEARCH_RESOURCE_BUDGET_EXCEEDED');
    assert.strictEqual(defaultSearchAdmissionController.getStats().search.active, 0, 'Active permit must release on deadline error');
    assert.strictEqual(ctx.telemetry.activeOpenCursors, 0, 'Cursors must close cleanly on deadline error');
  });

  // ------------------------------------------------------------------------
  // 2. Concurrent Admission Controller & Overload HTTP 503
  // ------------------------------------------------------------------------
  console.log('\n--- 2. Admission Controller, Queue Bounds & Cancellation ---');

  await runAsync('2.1 Bounded semaphore admits active, queues bounded waiters, rejects queue overflow with SearchTemporarilyBusyError, and never leaks permits on abort', async () => {
    const ctrl = createSearchAdmissionController();

    const p1 = await ctrl.acquire('search', { maxConcurrent: 2, maxQueue: 1, queueWaitMs: 300 });
    const p2 = await ctrl.acquire('search', { maxConcurrent: 2, maxQueue: 1, queueWaitMs: 300 });
    assert.strictEqual(ctrl.getStats().search.active, 2);

    // Enqueue 1 waiter and capture its rejection safely on the same tick
    const ac = new AbortController();
    const p3ResultPromise = ctrl.acquire('search', { maxConcurrent: 2, maxQueue: 1, queueWaitMs: 300, signal: ac.signal })
      .then((p) => ({ ok: true, permit: p }), (e) => ({ ok: false, error: e }));
    assert.strictEqual(ctrl.getStats().search.queued, 1);

    // 4th exceeds queue (maxQueue=1) -> immediate SEARCH_TEMPORARILY_BUSY
    let fullErr = null;
    try {
      await ctrl.acquire('search', { maxConcurrent: 2, maxQueue: 1, queueWaitMs: 300 });
    } catch (e) {
      fullErr = e;
    }
    assert(fullErr instanceof SearchTemporarilyBusyError);
    assert.strictEqual(fullErr.code, 'SEARCH_TEMPORARILY_BUSY');
    assert.strictEqual(fullErr.status, 503);

    // Cancel queued p3 before slot opens
    ac.abort();
    const p3Outcome = await p3ResultPromise;
    assert.strictEqual(p3Outcome.ok, false);
    assert(p3Outcome.error instanceof SearchClientAbortedError);
    assert.strictEqual(ctrl.getStats().search.queued, 0);
    assert.strictEqual(ctrl.getStats().search.cancelledWhileQueued, 1);

    // Enqueue timeout test (queueWaitMs=25)
    let timeoutErr = null;
    try {
      await ctrl.acquire('search', { maxConcurrent: 2, maxQueue: 2, queueWaitMs: 25 });
    } catch (e) {
      timeoutErr = e;
    }
    assert(timeoutErr instanceof SearchTemporarilyBusyError);

    // Separate suggestions lane stays unblocked even while search lane is saturated
    const sugPermit = await ctrl.acquire('suggestions', { maxConcurrent: 4, maxQueue: 2, queueWaitMs: 100 });
    assert.strictEqual(ctrl.getStats().suggestions.active, 1);
    sugPermit.release();

    // Release double-call is idempotent
    p1.release();
    p1.release();
    p2.release();
    const stats = ctrl.getStats();
    assert.strictEqual(stats.search.active, 0);
    assert.strictEqual(stats.search.queued, 0);
    assert.strictEqual(stats.suggestions.active, 0);
  });

  // ------------------------------------------------------------------------
  // 3. Multi-Scale Concurrency Stress Matrix (100 / 1,000 / 3,000 SKUs)
  // ------------------------------------------------------------------------
  console.log('\n--- 3. Offline Multi-Scale Concurrency & Event Loop Stress Matrix ---');

  const matrixReport = [];
  await withFlag('true', async () => {
    const scales = [
      { label: '100_skus', fillerCount: 0 },
      { label: '1000_skus', fillerCount: 860 },
      { label: '3000_skus', fillerCount: 2860 }
    ];
    const concurrencies = [1, 5, 10, 25, 50];
    const queries = ['skin care', 'Nivia face wash', 'milk 1L under 80', 'personal care', 'aloo pyaz', 'biskut'];

    for (const sc of scales) {
      const catalog = buildStressCatalog(sc.fillerCount);
      const ctx = createIsolatedSearchContext(catalog);
      const tId = TOWN_IDS.MANGALDAI.toString();

      for (const conc of concurrencies) {
        defaultSearchAdmissionController.resetForTests();
        defaultSearchTelemetry.reset();

        const eld = monitorEventLoopDelay({ resolution: 10 });
        eld.enable();
        const mem0 = process.memoryUsage().heapUsed;
        const lats = [];
        let okCount = 0;
        let busy503Count = 0;
        let unexpectedErrCount = 0;

        await Promise.all(
          Array.from({ length: conc }, async (_, idx) => {
            const q = queries[idx % queries.length];
            const t0 = performance.now();
            const res = await ctx.dispatch('GET', `/api/products?townId=${tId}&search=${encodeURIComponent(q)}&limit=20`, {
              'x-jesfi-search-contract': '2c3'
            });
            lats.push(performance.now() - t0);
            if (res.status === 200) okCount += 1;
            else if (res.status === 503 && res.body?.code === 'SEARCH_TEMPORARILY_BUSY') {
              assert.ok(res.headers['retry-after'], '503 overload must carry Retry-After header');
              busy503Count += 1;
            } else {
              unexpectedErrCount += 1;
            }
          })
        );

        eld.disable();
        const mem1 = process.memoryUsage().heapUsed;
        lats.sort((a, b) => a - b);
        const admStats = defaultSearchAdmissionController.getStats();

        assert.strictEqual(unexpectedErrCount, 0, `Unexpected non-200/non-busy responses at ${sc.label} c=${conc}`);
        assert.strictEqual(admStats.search.active, 0, `Leaked active permits at ${sc.label} c=${conc}`);
        assert.strictEqual(admStats.search.queued, 0, `Dangling queued requests at ${sc.label} c=${conc}`);
        assert.strictEqual(ctx.telemetry.activeOpenCursors, 0, `Unclosed cursors at ${sc.label} c=${conc}`);
        assert.ok(admStats.search.peakActive <= 6, `Admission cap exceeded: ${admStats.search.peakActive}`);
        assert.ok(admStats.search.peakQueued <= 12, `Queue cap exceeded: ${admStats.search.peakQueued}`);

        matrixReport.push({
          scale: sc.label,
          docs: catalog.products.length,
          concurrency: conc,
          completed200: okCount,
          rejected503Busy: busy503Count,
          peakActive: admStats.search.peakActive,
          peakQueued: admStats.search.peakQueued,
          p50Ms: +lats[Math.floor(lats.length * 0.5)].toFixed(2),
          p95Ms: +lats[Math.min(lats.length - 1, Math.floor(lats.length * 0.95))].toFixed(2),
          p99Ms: +lats[Math.min(lats.length - 1, Math.floor(lats.length * 0.99))].toFixed(2),
          eventLoopP95Ms: +(eld.percentile(95) / 1e6).toFixed(2),
          heapDeltaMB: +((mem1 - mem0) / (1024 * 1024)).toFixed(2)
        });
      }
    }
  });

  await runAsync('3.1 Stress matrix completed across 100/1000/3000 SKUs x [1,5,10,25,50] concurrency with zero leaks', async () => {
    assert.strictEqual(matrixReport.length, 15);
    const storm50 = matrixReport.filter((r) => r.concurrency === 50);
    assert.ok(storm50.every((r) => r.completed200 >= 6 && r.rejected503Busy > 0 && r.peakActive <= 6 && r.peakQueued <= 12));
    console.log('  STRESS_MATRIX_SAMPLE_c25_c50:', JSON.stringify(matrixReport.filter((r) => r.concurrency >= 25)));
  });

  // ------------------------------------------------------------------------
  // 4. Privacy-Safe Search Telemetry & Super-Admin RBAC Snapshot
  // ------------------------------------------------------------------------
  console.log('\n--- 4. Privacy-Safe Observability & Access Control ---');

  await runAsync('4.1 Telemetry records aggregate counts & latency quantiles with ZERO raw query/PII leaks and super_admin-only endpoint', async () => {
    const cat = buildStressCatalog(20);
    const ctx = createIsolatedSearchContext(cat);
    const tId = TOWN_IDS.MANGALDAI.toString();

    defaultSearchTelemetry.reset();
    defaultSearchAdmissionController.resetForTests();

    const canaryQuery = 'CANARY_SECRET_QUERY_991827_Nivia';
    await withFlag('true', async () => {
      await ctx.dispatch('GET', `/api/products?townId=${tId}&search=${encodeURIComponent(canaryQuery)}&lat=26.44&lng=92.03`, {
        'x-jesfi-search-contract': '2c3'
      });
      await ctx.dispatch('GET', `/api/products/suggestions?townId=${tId}&q=${encodeURIComponent('biskut')}`, {
        'x-jesfi-search-contract': '2c3'
      });
      await ctx.dispatch('GET', `/api/products?townId=${tId}&search=${encodeURIComponent('milk')}`);
    });

    const snap = defaultSearchTelemetry.getSnapshot(defaultSearchAdmissionController);
    const serialized = JSON.stringify(snap);
    assert(!serialized.includes('CANARY_SECRET_QUERY_991827'), 'Raw query string leaked into telemetry snapshot');
    assert(!serialized.includes('biskut'), 'Suggestion query string leaked into telemetry snapshot');
    assert(!serialized.includes('26.44') && !serialized.includes('92.03'), 'Coordinates leaked into telemetry snapshot');
    assert(!serialized.includes(tId), 'Town ID leaked into telemetry snapshot');
    assert.strictEqual(snap.surfaces.search_v2, 1);
    assert.strictEqual(snap.surfaces.suggestions_v2, 1);
    assert.strictEqual(snap.surfaces.search_legacy, 1);
    assert.strictEqual(snap.capabilityContracts.contract2c3, 2);
    assert.strictEqual(snap.capabilityContracts.legacyCompat, 1);
    assert(snap.latencyMs.approxP95Ms >= 10, 'Histogram quantiles populated');

    // Public unauthenticated, customer & shop_manager requests MUST NOT access /api/products/search-telemetry
    const unauth = await ctx.dispatch('GET', '/api/products/search-telemetry');
    assert(unauth.status === 401 || unauth.status === 403, `Expected 401/403 for unauthenticated telemetry request, got ${unauth.status}`);

    const cust = await ctx.dispatch('GET', '/api/products/search-telemetry', ctx.makeAuthHeader(USER_IDS.CUSTOMER_1));
    assert(cust.status === 403, `Expected 403 for customer telemetry request, got ${cust.status}`);

    const manager = await ctx.dispatch('GET', '/api/products/search-telemetry', ctx.makeAuthHeader(USER_IDS.MANAGER_MANGALDAI));
    assert(manager.status === 403, `Expected 403 for shop_manager telemetry request, got ${manager.status}`);

    const admin = await ctx.dispatch('GET', '/api/products/search-telemetry', ctx.makeAuthHeader(USER_IDS.SUPER_ADMIN));
    assert.strictEqual(admin.status, 200);
    assert.strictEqual(admin.body.success, true);
    assert.strictEqual(admin.body.data.totalRequests, 3);
  });

  // ------------------------------------------------------------------------
  // 5. Task 5 — Legacy Search & Legacy Suggestions Admission + Cursor Safety
  // ------------------------------------------------------------------------
  console.log('\n--- 5. Legacy Search & Suggestions Admission Control + Telemetry ---');

  await runAsync('5.1 Legacy search and legacy suggestions share admission concurrency bounds, close cursors, release permits, and record legacy telemetry', async () => {
    const stressLegacy = buildStressCatalog(1006);
    const lCtx = createIsolatedSearchContext(stressLegacy);
    const tId = TOWN_IDS.MANGALDAI.toString();

    await withFlag('false', async () => {
      defaultSearchAdmissionController.resetForTests();
      defaultSearchTelemetry.reset();

      const results = await Promise.all(
        Array.from({ length: 30 }, (_, i) =>
          i % 2 === 0
            ? lCtx.dispatch('GET', `/api/products?townId=${tId}&search=${encodeURIComponent('milk')}&limit=20`)
            : lCtx.dispatch('GET', `/api/products/suggestions?townId=${tId}&q=${encodeURIComponent('milk')}&limit=8`)
        )
      );

      assert(results.some((r) => r.status === 200), 'Legacy requests succeed within capacity');
      assert(
        results.every((r) => r.status === 200 || (r.status === 503 && r.body?.code === 'SEARCH_TEMPORARILY_BUSY')),
        'Legacy storms only return 200 or controlled 503 SEARCH_TEMPORARILY_BUSY'
      );
      const adm = defaultSearchAdmissionController.getStats();
      assert.strictEqual(adm.search.active, 0);
      assert.strictEqual(adm.search.queued, 0);
      assert.strictEqual(adm.suggestions.active, 0);
      assert.strictEqual(adm.suggestions.queued, 0);
      assert.strictEqual(lCtx.telemetry.activeOpenCursors, 0);

      const snap = defaultSearchTelemetry.getSnapshot(defaultSearchAdmissionController);
      assert.strictEqual(snap.totalRequests, 30);
      assert.strictEqual(snap.surfaces.search_legacy, 15);
      assert.strictEqual(snap.surfaces.suggestions_legacy, 15);
    });
  });

  console.log('\n========================================================================');
  console.log(` PHASE 2C.4 RESOURCE & TELEMETRY SUMMARY: ${passed} passed, ${failed} failed`);
  console.log('========================================================================');

  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
