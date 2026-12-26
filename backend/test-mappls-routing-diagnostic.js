'use strict';

/**
 * JesFi Version 2.0 — Google Routes & Delivery Pricing Diagnostic Verification Suite
 * (Reconciled after migration from legacy Mappls routing to Google Routes API v2 + Haversine fallback)
 */

const assert = require('assert');
const path = require('path');
const fs = require('fs');

const deliveryPricingService = require('./src/services/deliveryPricingService');
const googleRoutesService = require('./src/services/googleRoutesService');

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
  console.log(' JesFi V2.0 — GOOGLE ROUTES & PRICING DIAGNOSTIC TEST SUITE');
  console.log('==============================================================================\n');

  const pricingSrc = fs.readFileSync(path.resolve(__dirname, 'src/services/deliveryPricingService.js'), 'utf8');
  const googleSrc = fs.readFileSync(path.resolve(__dirname, 'src/services/googleRoutesService.js'), 'utf8');

  await it('01. deliveryPricingService delegates road distance & tracking routes to googleRoutesService', () => {
    assert.ok(pricingSrc.includes('getRoadDistanceAndDuration'));
    assert.ok(pricingSrc.includes('getGoogleTrackingRoute'));
  });

  await it('02. googleRoutesService targets official Google Directions v2 computeRoutes with TRAFFIC_UNAWARE', () => {
    assert.ok(googleSrc.includes('https://routes.googleapis.com/directions/v2:computeRoutes'));
    assert.ok(googleSrc.includes('TRAFFIC_UNAWARE'));
    assert.ok(googleSrc.includes("'X-Goog-Api-Key'"));
    assert.ok(googleSrc.includes('routes.polyline.encodedPolyline'));
  });

  await it('03. Daily quota cap & cache guard protect Google Routes API billing', () => {
    assert.ok(googleSrc.includes('checkAndIncrementDailyQuota'));
    assert.ok(googleSrc.includes('ROUTE_CACHE_TTL_MS'));
    assert.ok(googleSrc.includes('DISTANCE_CACHE_TTL_MS'));
  });

  await it('04. Coordinate extraction parses GeoJSON [lng, lat] and { lat, lng } and rejects Null Island', () => {
    assert.deepStrictEqual(
      deliveryPricingService.extractCoordinates({ type: 'Point', coordinates: [91.775, 26.155] }),
      { lat: 26.155, lng: 91.775 }
    );
    assert.deepStrictEqual(
      deliveryPricingService.extractCoordinates({ lat: 26.185, lng: 91.745 }),
      { lat: 26.185, lng: 91.745 }
    );
    assert.strictEqual(deliveryPricingService.extractCoordinates({ lat: 0, lng: 0 }), null);
  });

  await it('05. Mocked Google Routes computeRoutes response parses distanceKm, durationMinutes & polyline cleanly', async () => {
    const origFetch = global.fetch;
    const prevKey = process.env.GOOGLE_ROUTES_API_KEY;
    process.env.GOOGLE_ROUTES_API_KEY = 'mock_google_routes_key_for_offline_test';
    global.fetch = async (url, init) => {
      assert.strictEqual(url, 'https://routes.googleapis.com/directions/v2:computeRoutes');
      assert.strictEqual(init.headers['X-Goog-Api-Key'], 'mock_google_routes_key_for_offline_test');
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            routes: [{
              distanceMeters: 4200,
              duration: '540s',
              polyline: { encodedPolyline: 'mock_poly_4200' }
            }]
          };
        }
      };
    };

    try {
      const route = await googleRoutesService.getGoogleTrackingRoute(
        { lat: 26.1851, lng: 91.7451 },
        { lat: 26.1551, lng: 91.7751 }
      );
      assert.strictEqual(route.distanceMeters, 4200);
      assert.strictEqual(route.distanceKm, 4.2);
      assert.strictEqual(route.durationMinutes, 9);
      assert.strictEqual(route.encodedPolyline, 'mock_poly_4200');
      assert.strictEqual(route.provider, 'google_routes');
    } finally {
      global.fetch = origFetch;
      if (prevKey === undefined) delete process.env.GOOGLE_ROUTES_API_KEY;
      else process.env.GOOGLE_ROUTES_API_KEY = prevKey;
    }
  });

  await it('06. Unconfigured GOOGLE_ROUTES_API_KEY falls back offline to Haversine road estimate & exact ₹8/km rate', async () => {
    const AppConfig = require('./src/models/AppConfig');
    const origGetSetting = AppConfig.getSetting;
    const prevKey = process.env.GOOGLE_ROUTES_API_KEY;
    AppConfig.getSetting = async () => 8;
    delete process.env.GOOGLE_ROUTES_API_KEY;
    try {
      const feeResult = await deliveryPricingService.calculateDeliveryFee(
        { lat: 26.185, lng: 91.745 },
        { lat: 26.155, lng: 91.775 }
      );
      assert.ok(feeResult.distanceKm > 0);
      assert.strictEqual(feeResult.ratePerKm, 8);
      assert.strictEqual(feeResult.deliveryFee, Math.round(feeResult.distanceKm * 8));
    } finally {
      AppConfig.getSetting = origGetSetting;
      if (prevKey !== undefined) process.env.GOOGLE_ROUTES_API_KEY = prevKey;
    }
  });

  console.log('\n==============================================================================');
  console.log(` RESULTS: ${passed} PASSED, ${failed} FAILED (Total Tests: ${passed + failed})`);
  console.log('==============================================================================');

  process.exit(failed === 0 ? 0 : 1);
}

runTests().catch((err) => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});
