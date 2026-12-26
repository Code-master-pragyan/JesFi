const assert = require('assert');
const http = require('http');
const express = require('express');
const cors = require('cors');
const { parseAllowedOrigins, createCorsOriginValidator } = require('./src/utils/corsConfig');

function checkOrigin(validator, origin) {
  return new Promise((resolve) => {
    validator(origin, (err, allowed) => {
      resolve({ err, allowed: Boolean(allowed) });
    });
  });
}

async function runTests() {
  let passed = 0;
  let failed = 0;

  async function test(name, fn) {
    try {
      await fn();
      console.log(`  [PASS] ${name}`);
      passed++;
    } catch (err) {
      console.error(`  [FAIL] ${name}: ${err.message}`);
      failed++;
    }
  }

  console.log('=== JesFi Backend CORS Policy Tests ===');

  const prodOrigins = parseAllowedOrigins('https://admin.jesfi.in,https://manager.jesfi.in', 'production');
  const prodValidator = createCorsOriginValidator(prodOrigins, 'production');

  await test('1. Allowed Super Admin origin in production', async () => {
    const res = await checkOrigin(prodValidator, 'https://admin.jesfi.in');
    assert.strictEqual(res.err, null);
    assert.strictEqual(res.allowed, true);
  });

  await test('2. Allowed Manager origin in production', async () => {
    const res = await checkOrigin(prodValidator, 'https://manager.jesfi.in');
    assert.strictEqual(res.err, null);
    assert.strictEqual(res.allowed, true);
  });

  await test('3. Unrecognized browser origin is rejected in production', async () => {
    const res = await checkOrigin(prodValidator, 'https://evil.example.com');
    assert.ok(res.err instanceof Error);
    assert.strictEqual(res.allowed, false);
  });

  await test('4. Request without Origin header (mobile apps / curl) is allowed in production', async () => {
    const res = await checkOrigin(prodValidator, undefined);
    assert.strictEqual(res.err, null);
    assert.strictEqual(res.allowed, true);
  });

  await test('5. Local development origin is allowed when NODE_ENV=development', async () => {
    const devOrigins = parseAllowedOrigins('https://admin.jesfi.in', 'development');
    const devValidator = createCorsOriginValidator(devOrigins, 'development');
    const res = await checkOrigin(devValidator, 'http://localhost:5173');
    assert.strictEqual(res.err, null);
    assert.strictEqual(res.allowed, true);
  });

  await test('6. Unconfigured CLIENT_ORIGIN in production keeps portal allowlist and never falls back to wildcard', async () => {
    const emptyProd = parseAllowedOrigins(undefined, 'production');
    const emptyValidator = createCorsOriginValidator(emptyProd, 'production');
    assert.notStrictEqual(emptyProd, '*', 'Unconfigured CLIENT_ORIGIN must NEVER fall back to wildcard');
    assert.ok(Array.isArray(emptyProd) && emptyProd.includes('https://admin.jesfi.in'));

    const portalRes = await checkOrigin(emptyValidator, 'https://admin.jesfi.in');
    const unknownRes = await checkOrigin(emptyValidator, 'https://untrusted.example.com');
    const mobileRes = await checkOrigin(emptyValidator, undefined);
    assert.strictEqual(portalRes.err, null);
    assert.strictEqual(portalRes.allowed, true);
    assert.ok(unknownRes.err instanceof Error, 'Unrecognized browser origins remain blocked');
    assert.strictEqual(unknownRes.allowed, false);
    assert.strictEqual(mobileRes.err, null);
    assert.strictEqual(mobileRes.allowed, true);
  });

  await test('7. Express CORS middleware sets Access-Control-Allow-Origin for allowed origin and blocks disallowed', async () => {
    const middleware = cors({ origin: prodValidator, credentials: true });

    const runMiddleware = (originHeader) =>
      new Promise((resolve) => {
        const headers = {};
        const req = {
          method: 'GET',
          headers: originHeader ? { origin: originHeader } : {},
        };
        const res = {
          setHeader: (k, v) => {
            headers[k.toLowerCase()] = v;
          },
          getHeader: (k) => headers[k.toLowerCase()],
        };
        middleware(req, res, (err) => {
          resolve({ err: err || null, headers });
        });
      });

    const okRes = await runMiddleware('https://admin.jesfi.in');
    assert.strictEqual(okRes.err, null);
    assert.strictEqual(okRes.headers['access-control-allow-origin'], 'https://admin.jesfi.in');

    const badRes = await runMiddleware('https://evil.example.com');
    assert.ok(badRes.err instanceof Error);
    assert.strictEqual(badRes.headers['access-control-allow-origin'], undefined);

    const mobileRes = await runMiddleware(undefined);
    assert.strictEqual(mobileRes.err, null);

    // Preflight OPTIONS carrying X-JesFi-Search-Contract reflects allowed headers & exposes Retry-After
    const preflightRes = await new Promise((resolve) => {
      const preHeaders = {};
      const preReq = {
        method: 'OPTIONS',
        headers: {
          origin: 'https://admin.jesfi.in',
          'access-control-request-method': 'GET',
          'access-control-request-headers': 'authorization,content-type,x-jesfi-search-contract'
        }
      };
      const preResObj = {
        statusCode: 204,
        setHeader: (k, v) => { preHeaders[k.toLowerCase()] = v; },
        getHeader: (k) => preHeaders[k.toLowerCase()],
        end: () => resolve({ headers: preHeaders })
      };
      const preMiddleware = cors({
        origin: prodValidator,
        credentials: true,
        exposedHeaders: ['Retry-After']
      });
      preMiddleware(preReq, preResObj, () => resolve({ headers: preHeaders }));
    });
    assert.strictEqual(preflightRes.headers['access-control-allow-origin'], 'https://admin.jesfi.in');
    assert.ok(
      String(preflightRes.headers['access-control-allow-headers'] || '').toLowerCase().includes('x-jesfi-search-contract'),
      'Preflight must permit X-JesFi-Search-Contract capability header'
    );
    assert.ok(
      String(preflightRes.headers['access-control-expose-headers'] || '').toLowerCase().includes('retry-after'),
      'CORS must expose Retry-After header for 503 overload recovery'
    );
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

runTests();
