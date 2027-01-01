'use strict';

/**
 * JesFi Phase 3.4A — Production Network Configuration Regression Suite (rider-app)
 * Exercises real TypeScript source (networkConfig.ts & env.ts) with controlled env permutations.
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

function loadRiderNetwork(envOverrides = {}, devFlag = false) {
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
    const netSrc = fs.readFileSync(path.join(__dirname, 'src/config/networkConfig.ts'), 'utf8');
    const netOut = ts.transpileModule(netSrc, {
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

    const netMod = { exports: {} };
    new Function('exports', 'require', 'module', '__filename', '__dirname', netOut)(
      netMod.exports, customRequire, netMod, __filename, __dirname
    );

    const envSrc = fs.readFileSync(path.join(__dirname, 'src/config/env.ts'), 'utf8');
    const envOut = ts.transpileModule(envSrc, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    const envMod = { exports: {} };
    new Function('exports', 'require', 'module', '__filename', '__dirname', envOut)(
      envMod.exports, (id) => (id === './networkConfig' ? netMod.exports : customRequire(id)), envMod, __filename, __dirname
    );

    return { net: netMod.exports, config: envMod.exports.config };
  } finally {
    for (const k of ['EXPO_PUBLIC_API_URL', 'EXPO_PUBLIC_SOCKET_URL', 'NODE_ENV']) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    if (saved.__DEV__ === undefined) delete global.__DEV__;
    else global.__DEV__ = saved.__DEV__;
  }
}

console.log('=== JESFI RIDER-APP PRODUCTION NETWORK REGRESSION SUITE ===\n');

check('1. Missing EXPO_PUBLIC_API_URL in production resolves to https://api.jesfi.in/api & https://api.jesfi.in', () => {
  const { net, config } = loadRiderNetwork({ NODE_ENV: 'production' }, false);
  assert.strictEqual(net.networkConfig.getMode(), 'production');
  assert.strictEqual(config.serverRootUrl, 'https://api.jesfi.in');
  assert.strictEqual(config.apiBaseUrl, 'https://api.jesfi.in/api');
  assert.strictEqual(config.socketUrl, 'https://api.jesfi.in');
});

check('2. Valid HTTPS /api env normalizes without duplicate /api/api segments', () => {
  const { config } = loadRiderNetwork({
    EXPO_PUBLIC_API_URL: 'https://api.jesfi.in/api/',
    EXPO_PUBLIC_SOCKET_URL: 'https://api.jesfi.in/',
    NODE_ENV: 'production',
  }, false);
  assert.strictEqual(config.serverRootUrl, 'https://api.jesfi.in');
  assert.strictEqual(config.apiBaseUrl, 'https://api.jesfi.in/api');
  assert.strictEqual(config.socketUrl, 'https://api.jesfi.in');
});

check('3. Unsafe HTTP, LAN, localhost, emulator, and malformed production endpoints fall back safely to https://api.jesfi.in', () => {
  const { net } = loadRiderNetwork({ NODE_ENV: 'production' }, false);
  for (const bad of ['http://api.jesfi.in', 'http://192.168.1.41:5000', 'https://10.0.2.2:5000', 'http://localhost:5000', 'bad-url']) {
    const res = net.resolveNetworkConfigForEnv({ envApiUrl: bad, envSocketUrl: bad, nodeEnv: 'production', isDevRuntime: false });
    assert.strictEqual(res.rejectedUnsafeEnv, true, `Should reject ${bad}`);
    assert.strictEqual(res.apiBaseUrl, 'https://api.jesfi.in/api');
    assert.strictEqual(res.socketUrl, 'https://api.jesfi.in');
  }
});

check('4. Dev mode preserves ADB, Emulator, and LAN hosts', () => {
  assert.strictEqual(loadRiderNetwork({ EXPO_PUBLIC_API_URL: 'http://10.0.2.2:5000', NODE_ENV: 'development' }, true).config.apiBaseUrl, 'http://10.0.2.2:5000/api');
  assert.strictEqual(loadRiderNetwork({ EXPO_PUBLIC_API_URL: 'http://127.0.0.1:5000', NODE_ENV: 'development' }, true).config.apiBaseUrl, 'http://127.0.0.1:5000/api');
  assert.strictEqual(loadRiderNetwork({ EXPO_PUBLIC_API_URL: 'http://192.168.1.55:5000', NODE_ENV: 'development' }, true).config.apiBaseUrl, 'http://192.168.1.55:5000/api');
});

check('5. eas.json production profile sets non-secret production URLs', () => {
  const eas = JSON.parse(fs.readFileSync(path.join(__dirname, 'eas.json'), 'utf8'));
  assert.strictEqual(eas.build.production.env.EXPO_PUBLIC_API_URL, 'https://api.jesfi.in');
  assert.strictEqual(eas.build.production.env.EXPO_PUBLIC_SOCKET_URL, 'https://api.jesfi.in');
});

setImmediate(() => {
  console.log(`\nRIDER NETWORK CONFIG RESULTS: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
});
