'use strict';

/**
 * JesFi Phase 3.4A — Shopkeeper App Executable Contract & Integration Regression Suite
 *
 * Covers:
 * - Production & dev API/Socket URL resolution + unsafe HTTP/LAN rejection
 * - Auth (login, getProfile, deleteAccount, 401 unauthorized handler callback)
 * - Order retrieval (range/date/status/pagination query params & summary normalization)
 * - Order actions (acceptOrder, declineOrder default/custom reason)
 * - Shop status updates (updateShopStatus -> PATCH /shopkeeper/shop/status)
 * - Error propagation (HTTP status, Abort/Timeout handling)
 * - Backend authorization & tenancy boundary invariants (routes/shopkeeper.js)
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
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

function loadTsModule(relPath, customRequire, envOverrides = {}, devFlag = true) {
  const saved = {
    EXPO_PUBLIC_API_URL: process.env.EXPO_PUBLIC_API_URL,
    EXPO_PUBLIC_SOCKET_URL: process.env.EXPO_PUBLIC_SOCKET_URL,
    NODE_ENV: process.env.NODE_ENV,
    __DEV__: global.__DEV__,
  };

  for (const k of ['EXPO_PUBLIC_API_URL', 'EXPO_PUBLIC_SOCKET_URL', 'NODE_ENV']) {
    if (envOverrides[k] === undefined) delete process.env[k];
    else process.env[k] = envOverrides[k];
  }
  global.__DEV__ = devFlag;

  try {
    const fullPath = path.join(__dirname, relPath);
    const src = fs.readFileSync(fullPath, 'utf8');
    const out = ts.transpileModule(src, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        esModuleInterop: true,
      },
    }).outputText;

    const mod = { exports: {} };
    const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', out);
    fn(mod.exports, customRequire || require, mod, fullPath, path.dirname(fullPath));
    return mod.exports;
  } finally {
    for (const k of ['EXPO_PUBLIC_API_URL', 'EXPO_PUBLIC_SOCKET_URL', 'NODE_ENV']) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    if (saved.__DEV__ === undefined) delete global.__DEV__;
    else global.__DEV__ = saved.__DEV__;
  }
}

async function run() {
  console.log('=== JESFI SHOPKEEPER-APP CONTRACT & SECURITY SUITE ===\n');

  // 1. Production & Dev API/Socket URL resolution
  const apiMod = loadTsModule('src/services/api.ts');

  check('1. Missing env falls back to https://api.jesfi.in/api & https://api.jesfi.in', () => {
    const cfg = apiMod.resolveShopkeeperNetworkConfig({ nodeEnv: 'production', isDevRuntime: false });
    assert.strictEqual(cfg.apiBaseUrl, 'https://api.jesfi.in/api');
    assert.strictEqual(cfg.socketBaseUrl, 'https://api.jesfi.in');
    assert.strictEqual(cfg.rejectedUnsafeEnv, false);
  });

  check('2. Valid https://api.jesfi.in/api normalizes without double /api/api segments', () => {
    const cfg = apiMod.resolveShopkeeperNetworkConfig({
      envApiUrl: 'https://api.jesfi.in/api/',
      envSocketUrl: 'https://api.jesfi.in/api',
      nodeEnv: 'production',
      isDevRuntime: false,
    });
    assert.strictEqual(cfg.apiBaseUrl, 'https://api.jesfi.in/api');
    assert.strictEqual(cfg.socketBaseUrl, 'https://api.jesfi.in');
    assert.strictEqual(cfg.rejectedUnsafeEnv, false);
  });

  check('3. Unsafe HTTP, LAN, localhost, or malformed URLs in production are rejected cleanly', () => {
    for (const bad of ['http://api.jesfi.in', 'http://192.168.1.41:5000', 'https://localhost:5000', 'not-valid']) {
      const cfg = apiMod.resolveShopkeeperNetworkConfig({
        envApiUrl: bad,
        envSocketUrl: bad,
        nodeEnv: 'production',
        isDevRuntime: false,
      });
      assert.strictEqual(cfg.rejectedUnsafeEnv, true, `Must reject ${bad}`);
      assert.strictEqual(cfg.apiBaseUrl, 'https://api.jesfi.in/api');
      assert.strictEqual(cfg.socketBaseUrl, 'https://api.jesfi.in');
    }
  });

  check('4. Local dev preserves LAN URL without double /api', () => {
    const cfg = apiMod.resolveShopkeeperNetworkConfig({
      envApiUrl: 'http://192.168.1.41:5000/api',
      nodeEnv: 'development',
      isDevRuntime: true,
    });
    assert.strictEqual(cfg.apiBaseUrl, 'http://192.168.1.41:5000/api');
    assert.strictEqual(cfg.socketBaseUrl, 'http://192.168.1.41:5000');
  });

  // 2. Executable Service Contracts (mocked fetch)
  let fetchCalls = [];
  let nextResponse = { status: 200, ok: true, json: {} };
  const origFetch = global.fetch;

  try {
    global.fetch = async (url, init = {}) => {
      fetchCalls.push({ url, init });
      if (typeof nextResponse === 'function') {
        return nextResponse(url, init);
      }
      return {
        ok: nextResponse.ok,
        status: nextResponse.status,
        async text() {
          return typeof nextResponse.text === 'string'
            ? nextResponse.text
            : JSON.stringify(nextResponse.json);
        },
      };
    };

    const prodApi = loadTsModule(
      'src/services/api.ts',
      undefined,
      { EXPO_PUBLIC_API_URL: 'https://api.jesfi.in', NODE_ENV: 'production' },
      false
    );
    const { shopkeeperService } = loadTsModule('src/services/shopkeeperService.ts', (id) => {
      if (id === './api') return prodApi;
      return require(id);
    });

    await checkAsync('5. login() posts phone + optional email to /api/shopkeeper/auth/login', async () => {
      fetchCalls = [];
      nextResponse = {
        ok: true,
        status: 200,
        json: { token: 'jwt_tok', user: { id: 'u1', role: 'shopkeeper' }, shop: { id: 's1', name: 'Kirana' } },
      };
      const res = await shopkeeperService.login(' 9876543210 ', ' owner@shop.in ');
      assert.strictEqual(res.token, 'jwt_tok');
      assert.strictEqual(res.shop.id, 's1');
      assert.strictEqual(fetchCalls[0].url, 'https://api.jesfi.in/api/shopkeeper/auth/login');
      assert.strictEqual(fetchCalls[0].init.method, 'POST');
      assert.deepStrictEqual(JSON.parse(fetchCalls[0].init.body), { phone: '9876543210', email: 'owner@shop.in' });
    });

    await checkAsync('6. getProfile() & 401 handler trigger properly on expired token', async () => {
      fetchCalls = [];
      let unauthorizedTriggered = false;
      prodApi.registerUnauthorizedHandler(() => { unauthorizedTriggered = true; });
      nextResponse = { ok: false, status: 401, json: { message: 'Session expired' } };
      await assert.rejects(() => shopkeeperService.getProfile('expired_jwt'), (err) => err.status === 401);
      assert.strictEqual(unauthorizedTriggered, true);
      assert.strictEqual(fetchCalls[0].init.headers.Authorization, 'Bearer expired_jwt');
      prodApi.registerUnauthorizedHandler(null);
    });

    await checkAsync('7. getOrders() serializes range/date/status/pagination and normalizes summary', async () => {
      fetchCalls = [];
      nextResponse = {
        ok: true,
        status: 200,
        json: {
          data: [{ id: 'o1', orderNumber: 'ORD-1', status: 'pending' }],
          summary: { todayCount: 3, todayRevenue: 540, pendingCount: 1, previousCount: 2 },
          pagination: { page: 2, limit: 15, total: 16, totalPages: 2 },
        },
      };
      const res = await shopkeeperService.getOrders({ range: 'today', status: 'pending', page: 2, limit: 15 }, 'tok_1');
      assert.strictEqual(res.orders.length, 1);
      assert.strictEqual(res.summary.todayCount, 3);
      assert.strictEqual(fetchCalls[0].url, 'https://api.jesfi.in/api/shopkeeper/orders?range=today&status=pending&page=2&limit=15');
    });

    await checkAsync('8. acceptOrder() & declineOrder() send authorized PATCH actions', async () => {
      fetchCalls = [];
      nextResponse = { ok: true, status: 200, json: { data: { id: 'o1', status: 'confirmed' } } };
      const accepted = await shopkeeperService.acceptOrder('o1', 'tok_1');
      assert.strictEqual(accepted.status, 'confirmed');
      assert.strictEqual(fetchCalls[0].url, 'https://api.jesfi.in/api/shopkeeper/orders/o1/accept');
      assert.strictEqual(fetchCalls[0].init.method, 'PATCH');

      nextResponse = { ok: true, status: 200, json: { data: { id: 'o1', status: 'cancelled' } } };
      const declined = await shopkeeperService.declineOrder('o1', '', 'tok_1');
      assert.strictEqual(declined.status, 'cancelled');
      assert.strictEqual(fetchCalls[1].url, 'https://api.jesfi.in/api/shopkeeper/orders/o1/decline');
      assert.deepStrictEqual(JSON.parse(fetchCalls[1].init.body), { reason: 'Declined by shopkeeper' });
    });

    await checkAsync('9. updateShopStatus() sends boolean isAcceptingOrders to /shopkeeper/shop/status', async () => {
      fetchCalls = [];
      nextResponse = { ok: true, status: 200, json: { data: { shopId: 's1', isAcceptingOrders: false, isActive: true } } };
      const st = await shopkeeperService.updateShopStatus(false, 'tok_1');
      assert.strictEqual(st.isAcceptingOrders, false);
      assert.strictEqual(fetchCalls[0].url, 'https://api.jesfi.in/api/shopkeeper/shop/status');
      assert.deepStrictEqual(JSON.parse(fetchCalls[0].init.body), { isAcceptingOrders: false });
    });

    await checkAsync('10. Network abort & error responses propagate cleanly without silent mock data', async () => {
      nextResponse = () => {
        const err = new Error('Aborted');
        err.name = 'AbortError';
        throw err;
      };
      await assert.rejects(() => shopkeeperService.getProfile('tok_1'), /timed out/i);
    });
  } finally {
    global.fetch = origFetch;
  }

  // 3. Backend Route & Tenancy Boundary Checks
  check('11. Backend /api/shopkeeper routes enforce role allow-list, shop ownership & product boundary', () => {
    const serverSrc = fs.readFileSync(path.join(__dirname, '../backend/src/server.js'), 'utf8');
    const routeSrc = fs.readFileSync(path.join(__dirname, '../backend/src/routes/shopkeeper.js'), 'utf8');
    assert(serverSrc.includes("app.use('/api/shopkeeper', require('./routes/shopkeeper'))"));
    assert(routeSrc.includes("allow('shopkeeper', 'shop_manager', 'super_admin')"));
    assert(routeSrc.includes("order.status !== 'pending'") || routeSrc.includes("status !== 'pending'"));
    assert(!routeSrc.includes("router.post('/products"), 'Product inventory CRUD stays isolated to manager/admin');
  });

  // 4. Release config & assets check
  check('12. app.json, eas.json, and branding assets exist cleanly', () => {
    const appJson = JSON.parse(fs.readFileSync(path.join(__dirname, 'app.json'), 'utf8'));
    assert.strictEqual(appJson.expo.android.package, 'com.jesfi.shopkeeper');
    assert(fs.existsSync(path.join(__dirname, 'assets/branding/icon.png')));
    const eas = JSON.parse(fs.readFileSync(path.join(__dirname, 'eas.json'), 'utf8'));
    assert.strictEqual(eas.build.production.env.EXPO_PUBLIC_API_URL, 'https://api.jesfi.in');
  });

  console.log(`\nSHOPKEEPER CONTRACT RESULTS: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error('[FATAL]', err);
  process.exit(1);
});
