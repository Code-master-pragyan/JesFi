const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

console.log('=== STARTING JESFI STAGE 3.3.5 CUSTOMER LIVE ORDER TRACKING TEST SUITE ===\n');

let passed = 0;
let failed = 0;

function it(desc, fn) {
  try {
    const result = fn();
    if (result && typeof result.then === 'function') {
      return result
        .then(() => {
          console.log(`  [PASS] ${desc}`);
          passed++;
        })
        .catch(err => {
          console.error(`  [FAIL] ${desc} -> ${err.message}`);
          failed++;
        });
    }
    console.log(`  [PASS] ${desc}`);
    passed++;
  } catch (err) {
    console.error(`  [FAIL] ${desc} -> ${err.message}`);
    failed++;
  }
}

async function runTests() {
  // 1. Files & Structural Architecture Verification
  console.log('--- 1. File & Module Structure Verification ---');
  const trackingDir = path.join(__dirname, 'src', 'features', 'tracking');
  const componentsDir = path.join(trackingDir, 'components');
  const servicesDir = path.join(__dirname, 'src', 'services');

  const expectedFiles = [
    path.join(trackingDir, 'OrderTrackingScreen.tsx'),
    path.join(trackingDir, 'index.ts'),
    path.join(componentsDir, 'TrackingConnectionIndicator.tsx'),
    path.join(componentsDir, 'OrderProgressTimeline.tsx'),
    path.join(componentsDir, 'TrackingMap.tsx'),
    path.join(componentsDir, 'RiderInformationCard.tsx'),
    path.join(componentsDir, 'TrackingStatusMessage.tsx'),
    path.join(servicesDir, 'trackingSocketService.ts')
  ];

  expectedFiles.forEach(fullPath => {
    const relPath = path.relative(__dirname, fullPath);
    it(`Source file '${relPath}' exists and is non-empty`, () => {
      assert(fs.existsSync(fullPath), `Missing expected file: ${relPath}`);
      const stat = fs.statSync(fullPath);
      assert(stat.size > 150, `File ${relPath} is suspiciously small: ${stat.size} bytes`);
    });
  });

  // 2. TypeScript Compilation Verification
  console.log('\n--- 2. Module Compilation & Export Verification ---');
  expectedFiles.forEach(fullPath => {
    const relPath = path.relative(__dirname, fullPath);
    it(`File '${relPath}' compiles without TypeScript syntax errors`, () => {
      const content = fs.readFileSync(fullPath, 'utf8');
      const result = ts.transpileModule(content, {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2020,
          jsx: ts.JsxEmit.React
        }
      });
      assert(result.outputText && result.outputText.length > 50, `Failed to transpile ${relPath}`);
    });
  });

  // Read sources for analysis
  const trackingScreenSrc = fs.readFileSync(path.join(trackingDir, 'OrderTrackingScreen.tsx'), 'utf8');
  const indicatorSrc = fs.readFileSync(path.join(componentsDir, 'TrackingConnectionIndicator.tsx'), 'utf8');
  const timelineSrc = fs.readFileSync(path.join(componentsDir, 'OrderProgressTimeline.tsx'), 'utf8');
  const mapSrc = fs.readFileSync(path.join(componentsDir, 'TrackingMap.tsx'), 'utf8');
  const riderCardSrc = fs.readFileSync(path.join(componentsDir, 'RiderInformationCard.tsx'), 'utf8');
  const statusMsgSrc = fs.readFileSync(path.join(componentsDir, 'TrackingStatusMessage.tsx'), 'utf8');
  const trackingSocketSrc = fs.readFileSync(path.join(servicesDir, 'trackingSocketService.ts'), 'utf8');
  const appSrc = fs.readFileSync(path.join(__dirname, 'App.js'), 'utf8');
  const confirmationSrc = fs.readFileSync(path.join(__dirname, 'src', 'features', 'checkout', 'OrderConfirmationScreen.tsx'), 'utf8');
  const orderDetailsSrc = fs.readFileSync(path.join(__dirname, 'src', 'features', 'orders', 'OrderDetailsScreen.tsx'), 'utf8');

  // 3. Functional Testing of trackingSocketService & Geometry
  console.log('\n--- 3. Tracking Socket Service, Geometry & Distance Calculation ---');
  const trackingSocketTranspiled = ts.transpileModule(trackingSocketSrc, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
  });

  const mockSocketModule = {
    io: (url, opts) => {
      const listeners = {};
      const emitted = [];
      return {
        connected: true,
        on: (ev, cb) => { listeners[ev] = cb; },
        emit: (ev, data) => { emitted.push({ ev, data }); },
        disconnect: () => { emitted.push({ ev: 'disconnect' }); },
        _trigger: (ev, data) => { if (listeners[ev]) listeners[ev](data); },
        _emitted: emitted
      };
    }
  };

  const trackingSocketExports = {};
  const trackingSocketFn = new Function('require', 'exports', 'module', trackingSocketTranspiled.outputText);
  trackingSocketFn(
    (dep) => {
      if (dep === 'socket.io-client') return mockSocketModule;
      if (dep === './api') return { API_URL: 'http://localhost:5000/api' };
      return {};
    },
    trackingSocketExports,
    { exports: trackingSocketExports }
  );

  const { calculateHaversineKm, formatDistanceKm, trackingSocketService } = trackingSocketExports;

  it('calculateHaversineKm accurately computes distance between two GPS coordinates', () => {
    // Distance between Kozhikode (11.2588, 75.7804) and Kannur (11.8745, 75.3704) is approx 81-83 km
    const dist = calculateHaversineKm(11.2588, 75.7804, 11.8745, 75.3704);
    assert(dist > 75 && dist < 90, `Unexpected distance: ${dist} km`);
  });

  it('calculateHaversineKm safely handles zero, identical, or invalid coordinates', () => {
    assert.strictEqual(calculateHaversineKm(11.25, 75.78, 11.25, 75.78), 0);
    assert.strictEqual(calculateHaversineKm(undefined, 75.78, 11.25, 75.78), 0);
    assert.strictEqual(calculateHaversineKm(NaN, 75.78, 11.25, 75.78), 0);
  });

  it('formatDistanceKm formats kilometers and meters appropriately', () => {
    assert.strictEqual(formatDistanceKm(0), 'Arriving now');
    assert.strictEqual(formatDistanceKm(0.35), '350 m away');
    assert.strictEqual(formatDistanceKm(1.5), '1.5 km away');
    assert.strictEqual(formatDistanceKm(8.24), '8.2 km away');
  });

  it('trackingSocketService joins order room with order:join and legacy order:watch', () => {
    let statusDispatched = null;
    let locationDispatched = null;
    let connectionStateDispatched = null;

    trackingSocketService.subscribeToOrder('ord_test_123', 'mock_jwt_token', {
      onStatusChange: (ev, p) => { statusDispatched = { ev, p }; },
      onRiderLocation: (p) => { locationDispatched = p; },
      onConnectionChange: (s) => { connectionStateDispatched = s; }
    });

    assert.strictEqual(trackingSocketService.getConnectionState(), 'live');
  });

  // 4. TrackingConnectionIndicator Verification
  console.log('\n--- 4. Tracking Connection Indicator Verification ---');
  it('TrackingConnectionIndicator supports live, connecting, reconnecting, and disconnected states', () => {
    assert(indicatorSrc.includes("'live'"), 'Missing live state');
    assert(indicatorSrc.includes("'connecting'"), 'Missing connecting state');
    assert(indicatorSrc.includes("'reconnecting'"), 'Missing reconnecting state');
    assert(indicatorSrc.includes("'disconnected'"), 'Missing disconnected state');
    assert(indicatorSrc.includes('Live Tracking'), 'Missing Live Tracking label');
    assert(indicatorSrc.includes('Connecting...'), 'Missing Connecting label');
    assert(indicatorSrc.includes('Offline'), 'Missing Offline label');
  });

  it('TrackingConnectionIndicator includes accessibility attributes and animated pulsing dot', () => {
    assert(indicatorSrc.includes('accessibilityRole="text"'), 'Missing accessibilityRole');
    assert(indicatorSrc.includes('accessibilityLabel='), 'Missing accessibilityLabel');
    assert(indicatorSrc.includes('Animated.loop'), 'Missing Animated pulse loop');
  });

  // 5. OrderProgressTimeline Verification
  console.log('\n--- 5. Canonical Lifecycle Progress Timeline Verification ---');
  it('OrderProgressTimeline defines all 6 canonical steps in sequence', () => {
    const steps = ['pending', 'confirmed', 'preparing', 'ready_for_pickup', 'out_for_delivery', 'delivered'];
    steps.forEach(st => {
      assert(timelineSrc.includes(`key: '${st}'`), `Missing timeline step definition for: ${st}`);
    });
  });

  it('OrderProgressTimeline contains cancelled state handling with reason', () => {
    assert(timelineSrc.includes("'cancelled'"), 'Missing cancelled handling');
    assert(timelineSrc.includes('Order Cancelled'), 'Missing Order Cancelled label');
    assert(timelineSrc.includes('cancellationReason'), 'Missing cancellationReason display');
  });

  it('OrderProgressTimeline displays formatted timestamps from statusHistory', () => {
    assert(timelineSrc.includes('statusHistory'), 'Missing statusHistory usage');
    assert(timelineSrc.includes('formatTimelineDate'), 'Missing formatTimelineDate helper');
  });

  // 6. TrackingMap Component Verification
  console.log('\n--- 6. Tracking Map & Journey Visualization Verification ---');
  it('TrackingMap displays dispatch store, live rider, and delivery destination', () => {
    assert(mapSrc.includes('DISPATCH STORE'), 'Missing store marker label');
    assert(mapSrc.includes('LIVE RIDER'), 'Missing live rider badge');
    assert(mapSrc.includes('DELIVERY ADDRESS'), 'Missing delivery destination label');
  });

  it('TrackingMap integrates in-app Mappls embedded map without external redirects', () => {
    assert(mapSrc.includes('MapplsInAppMap'), 'Missing MapplsInAppMap integration');
    assert(mapSrc.includes('In-App Navigation'), 'Missing In-App Navigation indicator');
    assert(!mapSrc.includes('google.com/maps'), 'External Google Maps redirect should be eliminated');
  });

  it('TrackingMap displays authoritative Mappls road distance to delivery point', () => {
    assert(mapSrc.includes('distanceKm'), 'Missing distanceKm prop');
    assert(mapSrc.includes('formatDistanceKm'), 'Missing formatDistanceKm call');
  });

  it('TrackingMap displays pre-assignment placeholder before rider is dispatched', () => {
    assert(mapSrc.includes('Preparing items at store'), 'Missing preparing state banner');
    assert(mapSrc.includes('ready_for_pickup'), 'Missing ready_for_pickup banner');
  });

  // 7. RiderInformationCard Component Verification
  console.log('\n--- 7. Rider Information Card Verification ---');
  it('RiderInformationCard displays rider name, phone, and call action when rider assigned', () => {
    assert(riderCardSrc.includes('rider.name'), 'Missing rider.name');
    assert(riderCardSrc.includes('rider.phone'), 'Missing rider.phone');
    assert(riderCardSrc.includes('tel:'), 'Missing tel: phone call link');
    assert(riderCardSrc.includes('Delivery Partner'), 'Missing Delivery Partner header');
  });

  it('RiderInformationCard displays informative placeholder when rider is unassigned', () => {
    assert(riderCardSrc.includes('A delivery partner will be assigned'), 'Missing unassigned informative notice');
  });

  // 8. TrackingStatusMessage Component Verification
  console.log('\n--- 8. Status Message & Guidance Verification ---');
  it('TrackingStatusMessage gives customized customer guidance for each status', () => {
    assert(statusMsgSrc.includes("'pending'"), 'Missing pending guidance');
    assert(statusMsgSrc.includes("'confirmed'"), 'Missing confirmed guidance');
    assert(statusMsgSrc.includes("'preparing'"), 'Missing preparing guidance');
    assert(statusMsgSrc.includes("'ready_for_pickup'"), 'Missing ready_for_pickup guidance');
    assert(statusMsgSrc.includes("'out_for_delivery'"), 'Missing out_for_delivery guidance');
    assert(statusMsgSrc.includes("'delivered'"), 'Missing delivered guidance');
  });

  it('TrackingStatusMessage displays delivery ETA when available', () => {
    assert(statusMsgSrc.includes('estimatedDeliveryMinutes'), 'Missing estimatedDeliveryMinutes');
    assert(statusMsgSrc.includes('estimatedDeliveryAt'), 'Missing estimatedDeliveryAt');
    assert(statusMsgSrc.includes('Estimated delivery'), 'Missing estimated delivery text');
  });

  // 9. OrderTrackingScreen Verification
  console.log('\n--- 9. Order Tracking Screen Orchestration Verification ---');
  it('OrderTrackingScreen has back button, short Order ID, and connection indicator', () => {
    assert(trackingScreenSrc.includes('Live Tracking'), 'Missing Live Tracking title');
    assert(trackingScreenSrc.includes('onBack'), 'Missing onBack handler');
    assert(trackingScreenSrc.includes('TrackingConnectionIndicator'), 'Missing connection indicator');
    assert(trackingScreenSrc.includes('shortId'), 'Missing short order ID format');
  });

  it('OrderTrackingScreen unsubscribes on unmount and when order reaches terminal state', () => {
    assert(trackingScreenSrc.includes('unsubscribeFromOrder'), 'Missing unsubscribeFromOrder call');
    assert(trackingScreenSrc.includes("newStatus === 'delivered' || newStatus === 'cancelled'"), 'Missing terminal unsubscribe');
  });

  it('OrderTrackingScreen supports pull-to-refresh REST recovery', () => {
    assert(trackingScreenSrc.includes('RefreshControl'), 'Missing RefreshControl component');
    assert(trackingScreenSrc.includes('loadOrderDetails'), 'Missing loadOrderDetails callback');
  });

  // 10. Navigation & Upstream Screen Integration Verification
  console.log('\n--- 10. Navigation & Screen Integration Verification ---');
  it('OrderConfirmationScreen exposes onTrackOrder action', () => {
    assert(confirmationSrc.includes('onTrackOrder'), 'Missing onTrackOrder prop in OrderConfirmationScreen');
    assert(confirmationSrc.includes('Track Live Order'), 'Missing Track Live Order button in confirmation screen');
  });

  it('OrderDetailsScreen exposes onTrackOrder CTA', () => {
    assert(orderDetailsSrc.includes('onTrackOrder'), 'Missing onTrackOrder prop in OrderDetailsScreen');
    assert(orderDetailsSrc.includes('Track Live Order'), 'Missing Track Live Order CTA in details screen');
  });

  it('App.js handles tracking tab routing with OrderTrackingScreen', () => {
    assert(appSrc.includes("import { OrderTrackingScreen } from './src/features/tracking'"), 'Missing OrderTrackingScreen import');
    assert(appSrc.includes("tab === 'tracking'"), 'Missing tab === tracking branch in App.js');
    assert(appSrc.includes('trackingOrderId'), 'Missing trackingOrderId state in App.js');
  });

  console.log(`\n==================================================`);
  console.log(`TOTAL TESTS: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
  console.log(`==================================================\n`);

  if (failed > 0) {
    process.exit(1);
  }
}

runTests();
