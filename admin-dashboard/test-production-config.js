import assert from 'node:assert/strict';
import { resolveDashboardEndpoints } from './src/api/client.js';

let passed = 0;
let failed = 0;

function check(label, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  [PASS] ${label}`);
  } catch (err) {
    failed += 1;
    console.error(`  [FAIL] ${label}: ${err.message}`);
  }
}

console.log('=== JESFI ADMIN-DASHBOARD PRODUCTION CONFIG REGRESSION SUITE ===\n');

check('1. Production portal hosts (admin/manager/authentication.jesfi.in) reject localhost env and resolve to https://api.jesfi.in', () => {
  for (const host of ['admin.jesfi.in', 'manager.jesfi.in', 'authentication.jesfi.in']) {
    const res = resolveDashboardEndpoints({
      viteApiUrl: 'http://localhost:5000/api',
      viteSocketUrl: 'http://localhost:5000',
      hostname: host,
      protocol: 'https:',
      isProdBuild: true,
    });
    assert.equal(res.apiOrigin, 'https://api.jesfi.in');
    assert.equal(res.apiBase, 'https://api.jesfi.in/api');
    assert.equal(res.socketUrl, 'https://api.jesfi.in');
    assert.equal(res.mode, 'production');
  }
});

check('2. Missing or malformed VITE_* env in production still resolves to https://api.jesfi.in/api', () => {
  const res = resolveDashboardEndpoints({
    viteApiUrl: 'http://192.168.1.41:5000/api',
    viteSocketUrl: 'not-valid',
    hostname: 'admin.jesfi.in',
    protocol: 'https:',
    isProdBuild: true,
  });
  assert.equal(res.apiBase, 'https://api.jesfi.in/api');
  assert.equal(res.socketUrl, 'https://api.jesfi.in');
});

check('3. Valid HTTPS Vercel env with or without trailing /api normalizes without duplication', () => {
  const res = resolveDashboardEndpoints({
    viteApiUrl: 'https://api.jesfi.in/api/',
    viteSocketUrl: 'https://api.jesfi.in/api',
    hostname: 'manager.jesfi.in',
    protocol: 'https:',
    isProdBuild: true,
  });
  assert.equal(res.apiBase, 'https://api.jesfi.in/api');
  assert.equal(res.socketUrl, 'https://api.jesfi.in');
});

check('4. Local development on localhost preserves http://localhost:5000/api', () => {
  const res = resolveDashboardEndpoints({
    viteApiUrl: 'http://localhost:5000/api',
    viteSocketUrl: 'http://localhost:5000',
    hostname: 'localhost',
    protocol: 'http:',
    isProdBuild: false,
  });
  assert.equal(res.apiBase, 'http://localhost:5000/api');
  assert.equal(res.socketUrl, 'http://localhost:5000');
  assert.equal(res.mode, 'development');
});

check('5. LAN development host without explicit VITE_API_URL resolves dynamically to host:5000', () => {
  const res = resolveDashboardEndpoints({
    viteApiUrl: '',
    viteSocketUrl: '',
    hostname: '192.168.1.50',
    protocol: 'http:',
    isProdBuild: false,
  });
  assert.equal(res.apiBase, 'http://192.168.1.50:5000/api');
  assert.equal(res.socketUrl, 'http://192.168.1.50:5000');
});

console.log(`\nADMIN CONFIG RESULTS: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
