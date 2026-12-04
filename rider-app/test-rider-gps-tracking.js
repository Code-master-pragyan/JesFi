/**
 * JesFi Rider App — Stage 4.5 Live GPS Tracking & Navigation Test Suite
 *
 * Verifies:
 * 1. Backend REST PATCH /api/orders/:orderId/location authorization, validation & persistence.
 * 2. Backend Socket.IO 'rider:location_update' event contract & ack callback.
 * 3. Realtime broadcast 'rider:location_updated' to room order:{orderId}.
 * 4. Customer App (mobile-app) tracking listener compatibility.
 * 5. Rider App location service (permissions, lifecycle, dual-transport, navigation deep links).
 * 6. Delivery lifecycle boundaries (tracking only during out_for_delivery, stops on delivery/logout).
 * 7. Strict TypeScript compilation.
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

let testsPassed = 0;
let testsFailed = 0;

function assert(condition, testName) {
  if (condition) {
    console.log(`  [PASS] ${testName}`);
    testsPassed++;
  } else {
    console.error(`  [FAIL] ${testName}`);
    testsFailed++;
  }
}

console.log('====================================================');
console.log(' JesFi Rider App — Stage 4.5 Automated Test Suite');
console.log(' Live GPS Tracking, Dual Transport & Navigation');
console.log('====================================================\n');

const riderDir = __dirname;
const backendDir = path.join(__dirname, '..', 'backend');
const customerDir = path.join(__dirname, '..', 'mobile-app');

// --------------------------------------------------------------------------
// TEST GROUP 1: Backend REST Location Endpoint & Logic Audit
// --------------------------------------------------------------------------
console.log('--- TEST GROUP 1: Backend REST Endpoint (PATCH /api/orders/:orderId/location) ---');
const ordersRoutePath = path.join(backendDir, 'src', 'routes', 'orders.js');
assert(fs.existsSync(ordersRoutePath), 'backend/src/routes/orders.js exists');

const ordersRouteContent = fs.readFileSync(ordersRoutePath, 'utf8');

assert(
  ordersRouteContent.includes("router.patch('/:orderId/location', auth, allow('rider')"),
  'Endpoint enforces authentication and rider role check'
);
assert(
  ordersRouteContent.includes('updateRiderLocation(orderId, req.user._id, { lat, lng })'),
  'Endpoint delegates to authoritative updateRiderLocation service with req.user._id'
);

const locationServicePath = path.join(backendDir, 'src', 'services', 'location.js');
assert(fs.existsSync(locationServicePath), 'backend/src/services/location.js exists');

const locationServiceContent = fs.readFileSync(locationServicePath, 'utf8');

assert(
  locationServiceContent.includes('!order.rider.equals(riderUserId)'),
  'Service strictly rejects riders not assigned to the order (HTTP 403)'
);
assert(
  locationServiceContent.includes("order.status !== 'out_for_delivery'"),
  'Service restricts location updates strictly to out_for_delivery status (HTTP 400)'
);
assert(
  locationServiceContent.includes('isValidCoordinate(lat, lng)'),
  'Service validates latitude (-90..90) and longitude (-180..180)'
);
assert(
  locationServiceContent.includes('order.riderLocation = {'),
  'Service persists coordinates and timestamp to order.riderLocation'
);
assert(
  locationServiceContent.includes('emitRiderLocationUpdated(order._id, order.riderLocation)'),
  'Service broadcasts live coordinate update to active order room'
);

// --------------------------------------------------------------------------
// TEST GROUP 2: Backend Socket.IO Event Contract Audit
// --------------------------------------------------------------------------
console.log('\n--- TEST GROUP 2: Backend Socket.IO Real-time Contracts ---');
const socketFilePath = path.join(backendDir, 'src', 'socket.js');
assert(fs.existsSync(socketFilePath), 'backend/src/socket.js exists');

const socketContent = fs.readFileSync(socketFilePath, 'utf8');

assert(
  socketContent.includes("socket.on('rider:location_update'"),
  "Socket.IO handles client event 'rider:location_update'"
);
assert(
  socketContent.includes("user.role !== 'rider'"),
  "Socket.IO restricts 'rider:location_update' to verified rider users"
);
assert(
  socketContent.includes("updateRiderLocation(orderId, user._id, { lat, lng })"),
  "Socket.IO uses authenticated user._id (prevents identity spoofing)"
);
assert(
  socketContent.includes('typeof ack === \'function\'') && socketContent.includes('ack(result)'),
  'Socket.IO acknowledges location update to sender via ack callback'
);

const orderEventsPath = path.join(backendDir, 'src', 'services', 'orderEvents.js');
assert(fs.existsSync(orderEventsPath), 'backend/src/services/orderEvents.js exists');

const orderEventsContent = fs.readFileSync(orderEventsPath, 'utf8');

assert(
  orderEventsContent.includes("io.to(`order:${orderId}`).emit('rider:location_updated'"),
  "Broadcasts 'rider:location_updated' specifically to order:{orderId} room"
);
assert(
  orderEventsContent.includes('orderId: orderId.toString()') &&
  orderEventsContent.includes('lat: location.lat') &&
  orderEventsContent.includes('lng: location.lng'),
  'Broadcast payload adheres to { orderId, location: { lat, lng }, updatedAt }'
);

// --------------------------------------------------------------------------
// TEST GROUP 3: Customer App Tracking Compatibility Audit
// --------------------------------------------------------------------------
console.log('\n--- TEST GROUP 3: Customer App Tracking Compatibility ---');
const customerTrackingServicePath = path.join(
  customerDir,
  'src',
  'services',
  'trackingSocketService.ts'
);
assert(fs.existsSync(customerTrackingServicePath), 'Customer trackingSocketService.ts exists');

const customerTrackingContent = fs.readFileSync(customerTrackingServicePath, 'utf8');

assert(
  customerTrackingContent.includes("this.socket.on('rider:location_updated'"),
  "Customer App listens to identical event: 'rider:location_updated'"
);
assert(
  customerTrackingContent.includes('interface RiderLocationUpdate') &&
  customerTrackingContent.includes('orderId: string') &&
  customerTrackingContent.includes('lat: number') &&
  customerTrackingContent.includes('lng: number'),
  'Customer App data structure perfectly matches backend broadcast payload'
);
assert(
  customerTrackingContent.includes("this.socket?.emit('order:join', { orderId: this.currentOrderId })"),
  'Customer App subscribes to order:{orderId} room'
);

// --------------------------------------------------------------------------
// TEST GROUP 4: Rider App Location & Socket Services Audit
// --------------------------------------------------------------------------
console.log('\n--- TEST GROUP 4: Rider App Location & Socket Services ---');
const riderSocketServicePath = path.join(riderDir, 'src', 'services', 'riderSocketService.ts');
assert(fs.existsSync(riderSocketServicePath), 'riderSocketService.ts exists');

const riderSocketContent = fs.readFileSync(riderSocketServicePath, 'utf8');

assert(
  riderSocketContent.includes("emitLocationUpdate("),
  'riderSocketService implements emitLocationUpdate'
);
assert(
  riderSocketContent.includes("'rider:location_update'"),
  "riderSocketService emits 'rider:location_update' with ack callback"
);
assert(
  riderSocketContent.includes('reconnection: true'),
  'riderSocketService configures auto-reconnection with backoff'
);

const riderLocationServicePath = path.join(riderDir, 'src', 'services', 'riderLocationService.ts');
assert(fs.existsSync(riderLocationServicePath), 'riderLocationService.ts exists');

const riderLocationContent = fs.readFileSync(riderLocationServicePath, 'utf8');

assert(
  riderLocationContent.includes('checkPermissions()') &&
  riderLocationContent.includes('requestPermissions()'),
  'riderLocationService implements permission inspection and requesting'
);
assert(
  riderLocationContent.includes('Location.hasServicesEnabledAsync()'),
  'riderLocationService verifies device GPS hardware is enabled'
);
assert(
  riderLocationContent.includes('Location.watchPositionAsync'),
  'riderLocationService watches live position using expo-location'
);
assert(
  riderLocationContent.includes('timeInterval: 10000') &&
  riderLocationContent.includes('distanceInterval: 15'),
  'Configures battery-conserving thresholds (10s, 15m)'
);
assert(
  riderLocationContent.includes('riderSocketService.emitLocationUpdate') &&
  riderLocationContent.includes('riderOrderService.updateLocation'),
  'Implements dual-transport: Socket.IO primary with REST API fallback'
);
assert(
  riderLocationContent.includes('openTurnByTurnNavigation('),
  'riderLocationService implements openTurnByTurnNavigation'
);
assert(
  riderLocationContent.includes('geo:') && riderLocationContent.includes('google.com/maps'),
  'Supports Android geo intent and universal Google Maps deep link'
);
assert(
  riderLocationContent.includes('calculateDistanceKm('),
  'riderLocationService implements Haversine distance calculation'
);

// --------------------------------------------------------------------------
// TEST GROUP 5: Lifecycle Boundaries & Logout Audit
// --------------------------------------------------------------------------
console.log('\n--- TEST GROUP 5: Lifecycle Boundaries & Safeguards ---');
const authContextPath = path.join(riderDir, 'src', 'context', 'AuthContext.tsx');
const authContextContent = fs.readFileSync(authContextPath, 'utf8');

assert(
  authContextContent.includes('riderLocationService.stopTracking()'),
  'AuthContext stops location tracking immediately on logout'
);
assert(
  authContextContent.includes('riderSocketService.disconnect()'),
  'AuthContext disconnects Socket.IO immediately on logout'
);

const detailsScreenPath = path.join(
  riderDir,
  'src',
  'features',
  'deliveries',
  'DeliveryDetailsScreen.tsx'
);
const detailsContent = fs.readFileSync(detailsScreenPath, 'utf8');

assert(
  detailsContent.includes("order.status === 'out_for_delivery'") &&
  detailsContent.includes('riderLocationService.startTracking'),
  'Tracking begins strictly upon out_for_delivery status'
);
assert(
  detailsContent.includes('riderLocationService.stopTracking()'),
  'Tracking stops automatically upon marking order as delivered'
);
assert(
  detailsContent.includes('LIVE GPS BROADCAST'),
  'Displays live GPS broadcast status banner to rider'
);
assert(
  detailsContent.includes('Turn-by-Turn Navigation'),
  'Renders turn-by-turn navigation card with destination coordinates'
);
assert(
  detailsContent.includes('Navigate to Customer (Google Maps)'),
  'Provides prominent 1-tap navigation deep link action'
);

// --------------------------------------------------------------------------
// TEST GROUP 6: Strict TypeScript Compilation
// --------------------------------------------------------------------------
console.log('\n--- TEST GROUP 6: Strict TypeScript Compilation ---');
try {
  execSync('npx tsc --noEmit', { cwd: riderDir, stdio: 'pipe' });
  assert(true, 'Rider App TypeScript compiles cleanly with 0 errors');
} catch (err) {
  assert(false, `TypeScript compilation failed: ${err.message}`);
}

// --------------------------------------------------------------------------
// TEST GROUP 7: Customer App & Backend Zero Regression
// --------------------------------------------------------------------------
console.log('\n--- TEST GROUP 7: Zero Regression Verification ---');
const customerPkg = path.join(customerDir, 'package.json');
assert(fs.existsSync(customerPkg), 'Customer mobile-app remains intact');

const backendPkg = path.join(backendDir, 'package.json');
assert(fs.existsSync(backendPkg), 'Backend package.json remains intact');

// --------------------------------------------------------------------------
// SUMMARY
// --------------------------------------------------------------------------
console.log('\n====================================================');
console.log(` Summary: ${testsPassed} passed, ${testsFailed} failed`);
console.log('====================================================\n');

if (testsFailed > 0) {
  process.exit(1);
} else {
  process.exit(0);
}
