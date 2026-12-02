/**
 * JesFi Version 2.0 — Mappls Routing API Diagnostic Verification Test Suite
 */

const assert = require('assert');
const path = require('path');
const fs = require('fs');

require(path.resolve(__dirname, 'node_modules/dotenv')).config({ path: path.resolve(__dirname, '.env') });

const deliveryPricingService = require('./src/services/deliveryPricingService');

let passed = 0;
let failed = 0;

async function it(title, fn) {
  try {
    await fn();
    console.log(`  PASS: ${title}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL: ${title}`);
    console.error(`    Error: ${err.message}`);
    failed++;
  }
}

async function runTests() {
  console.log('==============================================================================');
  console.log(' JesFi V2.0 — MAPPLS ROUTING API DIAGNOSTIC AUDIT TEST SUITE');
  console.log('==============================================================================\n');

  console.log('--- Section 1: Environment Configuration & Credential Precedence ---');
  await it('01. MAPPLS_REST_API_KEY is configured in backend/.env', () => {
    const key = process.env.MAPPLS_REST_API_KEY;
    assert.ok(key, 'MAPPLS_REST_API_KEY must be present');
    assert.strictEqual(key.length, 36, 'Static Key length must be 36 characters');
  });

  await it('02. isMapplsConfigured() returns true with MAPPLS_REST_API_KEY', () => {
    assert.strictEqual(deliveryPricingService.isMapplsConfigured(), true);
  });

  console.log('\n--- Section 2: Endpoint Structure & Query Parameter Verification ---');
  await it('03. deliveryPricingService targets official route.mappls.com endpoint', () => {
    const code = fs.readFileSync(path.resolve(__dirname, 'src/services/deliveryPricingService.js'), 'utf8');
    assert.ok(
      code.includes('https://route.mappls.com/route/direction/route_adv/driving/'),
      'Must target https://route.mappls.com/route/direction/route_adv/driving/'
    );
  });

  await it('04. Static Key is passed as access_token query parameter, not embedded in path', () => {
    const code = fs.readFileSync(path.resolve(__dirname, 'src/services/deliveryPricingService.js'), 'utf8');
    assert.ok(
      code.includes('access_token=${encodeURIComponent(restKey)}'),
      'Static Key must be passed via access_token query parameter'
    );
    assert.ok(
      !code.includes('advancedmaps/v1/${restKey}'),
      'Must NOT embed Static Key in legacy advancedmaps/v1 path'
    );
  });

  await it('05. Coordinates are formatted in lng,lat;lng,lat order', () => {
    const code = fs.readFileSync(path.resolve(__dirname, 'src/services/deliveryPricingService.js'), 'utf8');
    assert.ok(
      code.includes('${originCoords.lng},${originCoords.lat};${destCoords.lng},${destCoords.lat}'),
      'Coordinate ordering must strictly be lng,lat;lng,lat'
    );
  });

  await it('06. Request specifies rtype=1 for shortest road route and polyline geometry', () => {
    const code = fs.readFileSync(path.resolve(__dirname, 'src/services/deliveryPricingService.js'), 'utf8');
    assert.ok(code.includes('rtype=1'), 'Query must contain rtype=1');
    assert.ok(code.includes('geometries=polyline'), 'Query must contain geometries=polyline');
    assert.ok(code.includes('overview=full'), 'Query must contain overview=full');
  });

  console.log('\n--- Section 3: Diagnostic Logging & Credential Protection ---');
  await it('07. Diagnostic logging never logs the secret key value or full URL', () => {
    const code = fs.readFileSync(path.resolve(__dirname, 'src/services/deliveryPricingService.js'), 'utf8');
    assert.ok(code.includes('[Mappls-Diagnostic]'), 'Must include [Mappls-Diagnostic] logging');
    assert.ok(code.includes('<REDACTED_LEN_'), 'Must redact access_token in diagnostic logs');
    assert.ok(code.includes('keyLength:'), 'Must log key length, not its value');
  });

  await it('08. Error handling safely captures sanitized error response body', () => {
    const code = fs.readFileSync(path.resolve(__dirname, 'src/services/deliveryPricingService.js'), 'utf8');
    assert.ok(code.includes('sanitizedErrorBody'), 'Must safely read and capture response text on error');
  });

  console.log('\n--- Section 4: Live Mappls Route Calculation ---');
  await it('09. Live queryMapplsRoute successfully returns road distance without 401 Unauthorized', async () => {
    const origin = { lat: 26.1850, lng: 91.7450 };
    const dest = { lat: 26.1550, lng: 91.7750 };
    const route = await deliveryPricingService.queryMapplsRoute(origin, dest);
    assert.ok(route, 'Must receive route object');
    assert.ok(typeof route.distanceMeters === 'number' && route.distanceMeters > 0, 'Must have positive distanceMeters');
    assert.ok(typeof route.durationSeconds === 'number' && route.durationSeconds > 0, 'Must have positive durationSeconds');
    assert.ok(typeof route.geometry === 'string' && route.geometry.length > 0, 'Must have geometry polyline string');
  });

  await it('10. Live calculateDeliveryFee applies exact ₹8/km policy without fallbacks', async () => {
    const origin = { lat: 26.1850, lng: 91.7450 };
    const dest = { lat: 26.1550, lng: 91.7750 };
    const feeResult = await deliveryPricingService.calculateDeliveryFee(origin, dest);
    assert.ok(feeResult.distanceKm > 0, 'Distance must be > 0');
    assert.strictEqual(feeResult.ratePerKm, 8, 'Rate per km must strictly be ₹8');
    const expectedFee = Math.round(feeResult.distanceKm * 8 * 100) / 100;
    assert.strictEqual(feeResult.deliveryFee, expectedFee, `Delivery fee must equal distanceKm * 8 (${expectedFee})`);
    assert.strictEqual(feeResult.provider, 'mappls_shortest_route');
  });

  console.log('\n==============================================================================');
  console.log(` RESULTS: ${passed} PASSED, ${failed} FAILED (Total Tests: ${passed + failed})`);
  console.log('==============================================================================');

  process.exit(failed === 0 ? 0 : 1);
}

runTests().catch(err => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});
