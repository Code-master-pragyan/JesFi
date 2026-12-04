/**
 * JesFi Stage 6.2.7D — Mappls Native SDK Runtime & Live Tracking Test Suite
 *
 * Test Coverage:
 *  1. Supported Mappls component props and methods
 *  2. Unsupported traffic method handling (no unprovisioned calls)
 *  3. Route response parsing (route object and root field compatibility)
 *  4. Coordinate validation (lng/lat order, reject null-island (0,0))
 *  5. Zero-distance handling (no 0.0 km on route failure, minimal valid distance)
 *  6. GPS stale-state calculation (45s threshold, active out_for_delivery)
 *  7. Customer tracking updates (route fetch, Socket.IO subscriber)
 *  8. Rider location updates (sequence protection, out-of-order rejection)
 *  9. Socket.IO reconnect and REST fallback
 * 10. Mappls encoded polyline decoding into GeoJSON coordinates
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const projectRoot = __dirname;
const repoRoot = path.resolve(projectRoot, '..');

let totalTests = 0;
let passedTests = 0;

async function it(title, fn) {
  totalTests++;
  try {
    await fn();
    passedTests++;
    console.log(`  PASS: ${title}`);
  } catch (err) {
    console.error(`  FAIL: ${title}`);
    console.error(`    ${err.message}`);
  }
}

async function runTests() {
  console.log('==============================================================================');
  console.log(' JesFi V2.0 — STAGE 6.2.7D MAPPLS RUNTIME & TRACKING TEST SUITE');
  console.log('==============================================================================\n');

  // --- Section 1: Supported Mappls Props & Native Method Guards ---
  console.log('--- Section 1: Supported Mappls Props & Native Method Guards ---');

  await it('01. MapplsInAppMap uses only supported props and preserves official logo', () => {
    const mapSrc = fs.readFileSync(path.join(projectRoot, 'src/components/MapplsInAppMap.tsx'), 'utf8');
    assert.ok(mapSrc.includes('logoEnabled={true}'), 'Must keep logoEnabled=true to preserve branding');
    assert.ok(mapSrc.includes('compassEnabled={true}'), 'Must support compassEnabled');
    assert.ok(!mapSrc.includes('scaleBarEnabled'), 'Must NOT pass unsupported scaleBarEnabled prop');
    assert.ok(!mapSrc.includes('attributionPosition'), 'Must NOT pass attributionPosition that alters branding');
    assert.ok(!mapSrc.includes('logoPosition'), 'Must NOT pass logoPosition that alters branding');
  });

  await it('02. MapView.tsx defaults traffic props to false to prevent unprovisioned calls', () => {
    const tsxPath = path.join(projectRoot, 'node_modules/mappls-map-react-native/src/components/MapView.tsx');
    assert.ok(fs.existsSync(tsxPath), 'MapView.tsx must exist');
    const tsxSrc = fs.readFileSync(tsxPath, 'utf8');
    assert.ok(tsxSrc.includes('enableTraffic = false'), 'enableTraffic must default to false');
    assert.ok(tsxSrc.includes('enableTrafficClosure = false'), 'enableTrafficClosure must default to false');
    assert.ok(tsxSrc.includes('enableTrafficFreeFlow = false'), 'enableTrafficFreeFlow must default to false');
    assert.ok(tsxSrc.includes('enableTrafficNonFreeFlow = false'), 'enableTrafficNonFreeFlow must default to false');
    assert.ok(tsxSrc.includes('enableTrafficStopIcon = false'), 'enableTrafficStopIcon must default to false');
  });

  await it('03. RCTMGLMapView.java guards all traffic native methods against unprovisioned calls', () => {
    const javaPath = path.join(
      projectRoot,
      'node_modules/mappls-map-react-native/android/src/main/java/com/mappls/sdk/maps/rctmgl/components/mapview/RCTMGLMapView.java'
    );
    assert.ok(fs.existsSync(javaPath), 'RCTMGLMapView.java must exist');
    const javaSrc = fs.readFileSync(javaPath, 'utf8');
    assert.ok(javaSrc.includes('if (isEnableTraffic)'), 'Must guard traffic invocations in onDidFinishLoadingStyle');
    assert.ok(javaSrc.includes('if(mMap != null && enableTraffic)'), 'Must guard setReactEnableTraffic');
    assert.ok(javaSrc.includes('if(mMap != null && isEnableTraffic && enableTrafficClosure)'), 'Must guard setReactEnableTrafficClosure');
    assert.ok(javaSrc.includes('if(mMap != null && isEnableTraffic && enableTrafficFreeFlow)'), 'Must guard setReactEnableTrafficFreeFlow');
    assert.ok(javaSrc.includes('if(mMap != null && isEnableTraffic && enableTrafficNonFreeFlow)'), 'Must guard setReactEnableTrafficNonFreeFlow');
    assert.ok(javaSrc.includes('if(mMap != null && isEnableTraffic && trafficStopIcon)'), 'Must guard setReactTrafficStopIcon');
  });

  await it('04. RCTMGLMapView.java guards setLogoGravity against unprovisioned calls', () => {
    const javaPath = path.join(
      projectRoot,
      'node_modules/mappls-map-react-native/android/src/main/java/com/mappls/sdk/maps/rctmgl/components/mapview/RCTMGLMapView.java'
    );
    const javaSrc = fs.readFileSync(javaPath, 'utf8');
    assert.ok(javaSrc.includes('mLogoGravity = null;'), 'Must clear mLogoGravity on reset instead of querying default');
    assert.ok(
      javaSrc.includes('setLogoGravity not provisioned') || javaSrc.includes('never call setLogoGravity'),
      'Must eliminate or guard unprovisioned setLogoGravity'
    );
  });

  // --- Section 2: Route Response Parsing & Backend Compatibility ---
  console.log('\n--- Section 2: Route Response Parsing & Backend Compatibility ---');

  await it('05. Backend GET /api/orders/:orderId/route returns route object and root fields', () => {
    const ordersRoutePath = path.join(repoRoot, 'backend/src/routes/orders.js');
    const ordersSrc = fs.readFileSync(ordersRoutePath, 'utf8');
    assert.ok(ordersSrc.includes('route: {'), 'Backend must provide data.route object');
    assert.ok(ordersSrc.includes('distanceKm: routeData.distanceKm'), 'Backend must provide distanceKm');
    assert.ok(ordersSrc.includes('durationMinutes: routeData.durationMinutes'), 'Backend must provide durationMinutes');
    assert.ok(ordersSrc.includes('origin: originCoords'), 'Backend must provide origin');
    assert.ok(ordersSrc.includes('destination: destCoords'), 'Backend must provide destination');
  });

  await it('06. RiderOrderService parses both data.route and root data properties safely', () => {
    const riderServicePath = path.join(repoRoot, 'rider-app/src/services/riderOrderService.ts');
    const riderServiceSrc = fs.readFileSync(riderServicePath, 'utf8');
    assert.ok(riderServiceSrc.includes('const routeObj = resData.route || {'), 'Must handle data.route and root fields');
    assert.ok(riderServiceSrc.includes('distanceKm: routeObj.distanceKm'), 'Must map distanceKm');
    assert.ok(riderServiceSrc.includes('durationMinutes: routeObj.durationMinutes'), 'Must map durationMinutes');
  });

  await it('07. Customer orderService includes fetchOrderRoute hitting /orders/:orderId/route', () => {
    const orderServicePath = path.join(projectRoot, 'src/services/orderService.ts');
    const orderServiceSrc = fs.readFileSync(orderServicePath, 'utf8');
    assert.ok(orderServiceSrc.includes('fetchOrderRoute('), 'Must define fetchOrderRoute');
    assert.ok(orderServiceSrc.includes('/orders/${orderId}/route'), 'Must target route endpoint');
  });

  // --- Section 3: Coordinate Validation & Zero-Distance Handling ---
  console.log('\n--- Section 3: Coordinate Validation & Zero-Distance Handling ---');

  await it('08. Coordinate validation rejects null-island (0,0) and invalid ranges', () => {
    const { isValidCoordinate } = require(path.join(repoRoot, 'backend/src/utils/geo'));
    assert.strictEqual(isValidCoordinate(11.2588, 75.7804), true, 'Valid Kozhikode coords pass');
    assert.strictEqual(isValidCoordinate(0, 0), true, 'Pure math valid');
    // Service-level check rejects (0,0)
    const { extractCoordinates } = require(path.join(repoRoot, 'backend/src/services/deliveryPricingService'));
    assert.strictEqual(extractCoordinates({ lat: 0, lng: 0 }), null, 'Null-island (0,0) must be rejected');
    assert.strictEqual(extractCoordinates({ coordinates: [0, 0] }), null, 'GeoJSON [0,0] must be rejected');
    assert.strictEqual(extractCoordinates(null), null, 'Null point must be rejected');
    assert.strictEqual(extractCoordinates({ lat: 95, lng: 75 }), null, 'Out-of-bounds latitude rejected');
    assert.strictEqual(extractCoordinates({ lat: 11.25, lng: 185 }), null, 'Out-of-bounds longitude rejected');
  });

  await it('09. Route calculation does not display 0.0 km as a valid route', () => {
    const riderMapSrc = fs.readFileSync(path.join(repoRoot, 'rider-app/src/components/MapplsInAppMap.tsx'), 'utf8');
    assert.ok(
      riderMapSrc.includes("routeDistanceKm > 0"),
      'Must check routeDistanceKm > 0 before rendering distance'
    );
    assert.ok(
      riderMapSrc.includes("'Route unavailable'"),
      'Must render Route unavailable when distance is not > 0'
    );
    assert.ok(
      riderMapSrc.includes("'Unavailable'"),
      'Must render Unavailable when duration is not > 0'
    );
  });

  await it('10. Customer MapplsInAppMap displays explicit states (Loading, Unavailable, Waiting, Stale, Live)', () => {
    const customerMapSrc = fs.readFileSync(path.join(projectRoot, 'src/components/MapplsInAppMap.tsx'), 'utf8');
    assert.ok(customerMapSrc.includes("'Loading route...'"), 'Must have Loading route state');
    assert.ok(customerMapSrc.includes("'Route unavailable'"), 'Must have Route unavailable state');
    assert.ok(customerMapSrc.includes("'Waiting for rider GPS'"), 'Must have Waiting for rider GPS state');
    assert.ok(customerMapSrc.includes('GPS Stale'), 'Must have GPS Stale state');
    assert.ok(customerMapSrc.includes('Live GPS'), 'Must have Live GPS state');
    assert.ok(!customerMapSrc.includes('120 mins'), 'Hardcoded 120 mins must be eliminated from live ETA display');
  });

  // --- Section 4: Polyline Decoding & Road Geometry ---
  console.log('\n--- Section 4: Polyline Decoding & Road Geometry ---');

  await it('11. decodePolyline correctly unpacks Mappls road route encoded polyline into GeoJSON [lng, lat]', () => {
    const { decodePolyline } = require(path.join(projectRoot, 'src/utils/geo'));
    // Encoded polyline representing sample points
    const sampleEncoded = '_p~iF~ps|U_ulLnnqC_mqNvxq`@';
    const coords = decodePolyline(sampleEncoded);
    assert.ok(Array.isArray(coords), 'Decoded result must be an array');
    assert.ok(coords.length >= 2, 'Decoded result must have at least 2 points');
    coords.forEach(pt => {
      assert.strictEqual(pt.length, 2, 'Each point must have [lng, lat]');
      // Point 0 is lng, Point 1 is lat
      assert.ok(typeof pt[0] === 'number' && typeof pt[1] === 'number');
      assert.ok(pt[0] >= -180 && pt[0] <= 180, 'Longitude in bounds');
      assert.ok(pt[1] >= -90 && pt[1] <= 90, 'Latitude in bounds');
    });
  });

  await it('12. decodePolyline safely handles null, empty, or invalid input', () => {
    const { decodePolyline } = require(path.join(projectRoot, 'src/utils/geo'));
    assert.deepStrictEqual(decodePolyline(null), [], 'Null input returns empty array');
    assert.deepStrictEqual(decodePolyline(''), [], 'Empty string returns empty array');
    assert.deepStrictEqual(decodePolyline(undefined), [], 'Undefined input returns empty array');
  });

  // --- Section 5: GPS Stale Calculation & Sequence Protection ---
  console.log('\n--- Section 5: GPS Stale Calculation & Sequence Protection ---');

  await it('13. OrderTrackingScreen calculates stale state with 45-second threshold strictly during out_for_delivery', () => {
    const trackingScreenSrc = fs.readFileSync(path.join(projectRoot, 'src/features/tracking/OrderTrackingScreen.tsx'), 'utf8');
    assert.ok(
      trackingScreenSrc.includes('staleSeconds >= 45'),
      'Must use 45-second threshold for GPS stale calculation'
    );
    assert.ok(
      trackingScreenSrc.includes('isOutForDelivery && staleSeconds >= 45'),
      'Stale calculation applies strictly during out_for_delivery'
    );
  });

  await it('14. Backend updateRiderLocation rejects out-of-order updates (timestamp sequence protection)', () => {
    const locationServiceSrc = fs.readFileSync(path.join(repoRoot, 'backend/src/services/location.js'), 'utf8');
    assert.ok(
      locationServiceSrc.includes('updateTime.getTime() <= new Date(order.riderLocation.updatedAt).getTime()'),
      'Must discard updates where timestamp is <= existing recorded location timestamp'
    );
    assert.ok(
      locationServiceSrc.includes('Out-of-order location update discarded.'),
      'Must report discarded status for stale timestamps'
    );
  });

  await it('15. Dual transport in riderLocationService provides Socket.IO primary and REST fallback', () => {
    const riderLocSrc = fs.readFileSync(path.join(repoRoot, 'rider-app/src/services/riderLocationService.ts'), 'utf8');
    assert.ok(riderLocSrc.includes('riderSocketService.isConnected()'), 'Must check socket connectivity');
    assert.ok(riderLocSrc.includes('riderSocketService.emitLocationUpdate'), 'Must use socket as primary transport');
    assert.ok(riderLocSrc.includes('riderOrderService.updateLocation'), 'Must use REST API as automatic fallback');
    assert.ok(riderLocSrc.includes('pendingCoord'), 'Must queue only latest coordinate during disconnections');
  });

  console.log('\n==============================================================================');
  console.log(` RESULTS: ${passedTests} PASSED, ${totalTests - passedTests} FAILED (Total Tests: ${totalTests})`);
  console.log('==============================================================================\n');

  if (passedTests !== totalTests) {
    process.exit(1);
  }
}

runTests();
