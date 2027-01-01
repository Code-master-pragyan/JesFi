'use strict';

/**
 * JesFi Phase 3.4A — Production Network Configuration Regression Suite (mobile-app)
 * Exercises real TypeScript source (networkConfig.ts & api.js) with controlled env permutations.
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

function loadNetworkModule(envOverrides = {}, devFlag = false) {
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
    const src = fs.readFileSync(path.join(__dirname, 'src/config/networkConfig.ts'), 'utf8');
    const out = ts.transpileModule(src, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;

    const customRequire = (reqId) => {
      if (reqId === 'react-native') return { Platform: { OS: 'android' } };
      if (reqId === '@react-native-async-storage/async-storage') {
        return { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} };
      }
      if (reqId === 'socket.io-client') return { io: () => ({ on: () => {}, disconnect: () => {} }) };
      return require(reqId);
    };

    const mod = { exports: {} };
    const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', out);
    fn(mod.exports, customRequire, mod, __filename, __dirname);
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

console.log('=== JESFI MOBILE-APP PRODUCTION NETWORK REGRESSION SUITE ===\n');

check('1. Missing EXPO_PUBLIC_API_URL in production resolves strictly to https://api.jesfi.in (never LAN/localhost)', () => {
  const m = loadNetworkModule({ NODE_ENV: 'production' }, false);
  const cfg = m.networkConfig.get();
  assert.strictEqual(cfg.mode, 'production');
  assert.strictEqual(cfg.serverRootUrl, 'https://api.jesfi.in');
  assert.strictEqual(cfg.apiBaseUrl, 'https://api.jesfi.in/api');
  assert.strictEqual(cfg.socketUrl, 'https://api.jesfi.in');
  assert(!/192\.168|localhost|127\.0\.0\.1|10\.0\.2\.2/.test(cfg.apiBaseUrl));
});

check('2. Empty whitespace env variables in production fall back safely to https://api.jesfi.in', () => {
  const m = loadNetworkModule({ EXPO_PUBLIC_API_URL: '   ', EXPO_PUBLIC_SOCKET_URL: '', NODE_ENV: 'production' }, false);
  assert.strictEqual(m.networkConfig.getApiBaseUrl(), 'https://api.jesfi.in/api');
  assert.strictEqual(m.networkConfig.getSocketUrl(), 'https://api.jesfi.in');
});

check('3. Valid HTTPS env with trailing /api or / never produces duplicate /api/api segments', () => {
  const m = loadNetworkModule({
    EXPO_PUBLIC_API_URL: 'https://api.jesfi.in/api/',
    EXPO_PUBLIC_SOCKET_URL: 'https://api.jesfi.in/api',
    NODE_ENV: 'production',
  }, false);
  const cfg = m.networkConfig.get();
  assert.strictEqual(cfg.serverRootUrl, 'https://api.jesfi.in');
  assert.strictEqual(cfg.apiBaseUrl, 'https://api.jesfi.in/api');
  assert.strictEqual(cfg.socketUrl, 'https://api.jesfi.in');
  assert.strictEqual(cfg.rejectedUnsafeEnv, false);
});

check('4. Unsafe HTTP, localhost, emulator, private LAN, and malformed production endpoints are rejected cleanly', () => {
  const mod = loadNetworkModule({ NODE_ENV: 'production' }, false);
  for (const unsafe of [
    'http://api.jesfi.in',
    'http://192.168.1.41:5000',
    'https://localhost:5000',
    'https://127.0.0.1:5000',
    'https://10.0.2.2:5000',
    'https://172.20.10.2:5000',
    'not-a-url',
    'https://user:pass@api.jesfi.in',
  ]) {
    const checkRes = mod.validateProductionEndpointUrl(unsafe);
    assert.strictEqual(checkRes.ok, false, `Must reject unsafe production URL: ${unsafe}`);
    const resolved = mod.resolveNetworkConfigForEnv({
      envApiUrl: unsafe,
      envSocketUrl: unsafe,
      nodeEnv: 'production',
      isDevRuntime: false,
    });
    assert.strictEqual(resolved.serverRootUrl, 'https://api.jesfi.in');
    assert.strictEqual(resolved.apiBaseUrl, 'https://api.jesfi.in/api');
    assert.strictEqual(resolved.socketUrl, 'https://api.jesfi.in');
    assert.strictEqual(resolved.rejectedUnsafeEnv, true);
  }
});

check('5. Intentional local development modes (LAN, ADB, Emulator) continue working in dev', () => {
  const mod = loadNetworkModule({ EXPO_PUBLIC_API_URL: 'http://192.168.1.41:5000', NODE_ENV: 'development' }, true);
  const lan = mod.networkConfig.get();
  assert.strictEqual(lan.mode, 'lan');
  assert.strictEqual(lan.apiBaseUrl, 'http://192.168.1.41:5000/api');

  const adbMod = loadNetworkModule({ EXPO_PUBLIC_API_URL: 'http://127.0.0.1:5000', NODE_ENV: 'development' }, true);
  assert.strictEqual(adbMod.networkConfig.get().mode, 'adb');
  assert.strictEqual(adbMod.networkConfig.getApiBaseUrl(), 'http://127.0.0.1:5000/api');

  const emuMod = loadNetworkModule({ EXPO_PUBLIC_API_URL: 'http://10.0.2.2:5000', NODE_ENV: 'development' }, true);
  assert.strictEqual(emuMod.networkConfig.get().mode, 'emulator');
  assert.strictEqual(emuMod.networkConfig.getApiBaseUrl(), 'http://10.0.2.2:5000/api');
});

check('6. Production mode blocks runtime switch to cleartext LAN/ADB via setMode', async () => {
  const m = loadNetworkModule({ NODE_ENV: 'production' }, false);
  const next = await m.networkConfig.setMode('lan');
  assert.strictEqual(next.mode, 'production');
  assert.strictEqual(next.apiBaseUrl, 'https://api.jesfi.in/api');
});

check('7. api.js prevents duplicate /api/api paths and eas.json pins public production URLs without secrets', () => {
  const apiSrc = fs.readFileSync(path.join(__dirname, 'src/services/api.js'), 'utf8');
  assert(apiSrc.includes("replace(/\\/api$/i, '')"), 'api.js must strip trailing /api before joining');
  const eas = JSON.parse(fs.readFileSync(path.join(__dirname, 'eas.json'), 'utf8'));
  assert.strictEqual(eas.build.production.env.EXPO_PUBLIC_API_URL, 'https://api.jesfi.in');
  assert.strictEqual(eas.build.production.env.EXPO_PUBLIC_SOCKET_URL, 'https://api.jesfi.in');
});

check('8. api.js request() executes cleanly with AbortSignal, null opts, and safe GET retry only', async () => {
  const netMod = loadNetworkModule({ NODE_ENV: 'production' }, false);
  const apiRaw = fs.readFileSync(path.join(__dirname, 'src/services/api.js'), 'utf8');
  const transpiledApi = ts.transpileModule(apiRaw, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, allowJs: true }
  }).outputText;

  let calls = 0;
  const mockFetch = async (url) => {
    calls++;
    if (calls === 1) return { ok: false, status: 502, json: async () => ({ message: 'Bad Gateway' }) };
    return { ok: true, status: 200, json: async () => ({ success: true, url }) };
  };

  const apiMod = { exports: {} };
  const fn = new Function('require', 'module', 'exports', 'fetch', 'AbortController', '__DEV__', transpiledApi);
  fn(
    (id) => (id.includes('networkConfig') ? netMod : require(id)),
    apiMod,
    apiMod.exports,
    mockFetch,
    AbortController,
    false
  );

  const okRes = await apiMod.exports.request('/products');
  assert.strictEqual(okRes.success, true);
  assert.strictEqual(calls, 2);

  const ac = new AbortController();
  ac.abort();
  let gotAbort = false;
  try {
    await apiMod.exports.request('/shops', { signal: ac.signal });
  } catch (e) {
    gotAbort = Boolean(e && e.isAborted);
  }
  assert.strictEqual(gotAbort, true);

  const nullRes = await apiMod.exports.request('/homepage/showcase', null);
  assert.strictEqual(nullRes.success, true);
});

setTimeout(() => {
  console.log(`\nMOBILE NETWORK CONFIG RESULTS: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}, 1500);
