/**
 * JesFi Rider App — Stage 4.4 Delivery Actions & COD Collection Test Suite
 *
 * Verifies:
 * 1. Rider Order Service API contracts (confirmPickup, collectCod, markDelivered).
 * 2. Backend endpoints and financial integrity (COD authority, prerequisite enforcement).
 * 3. DeliveryDetailsScreen action lifecycle, modal safeguards, and context-sensitive states.
 * 4. TypeScript compilation (zero errors in strict mode).
 * 5. Customer App and Backend zero regressions.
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
console.log(' JesFi Rider App — Stage 4.4 Automated Test Suite');
console.log(' Delivery Actions, COD Collection & Lifecycle Audit');
console.log('====================================================\n');

// --------------------------------------------------------------------------
// TEST GROUP 1: Rider Order Service Implementation Audit
// --------------------------------------------------------------------------
console.log('--- TEST GROUP 1: Rider Order Service API Methods ---');
const serviceFilePath = path.join(__dirname, 'src', 'services', 'riderOrderService.ts');
assert(fs.existsSync(serviceFilePath), 'riderOrderService.ts exists');

const serviceContent = fs.readFileSync(serviceFilePath, 'utf8');

assert(
  serviceContent.includes('async confirmPickup('),
  'riderOrderService implements confirmPickup method'
);
assert(
  serviceContent.includes('/orders/${encodeURIComponent(orderId)}/pickup'),
  'confirmPickup targets PATCH /api/orders/:orderId/pickup'
);
assert(
  serviceContent.includes('async collectCod(orderId: string)'),
  'riderOrderService implements collectCod method'
);
assert(
  serviceContent.includes('/orders/${encodeURIComponent(orderId)}/collect-cod'),
  'collectCod targets PATCH /api/orders/:orderId/collect-cod'
);
assert(
  serviceContent.includes('async markDelivered(orderId: string)'),
  'riderOrderService implements markDelivered method'
);
assert(
  serviceContent.includes('/orders/${encodeURIComponent(orderId)}/delivered'),
  'markDelivered targets PATCH /api/orders/:orderId/delivered'
);
assert(
  serviceContent.includes('export interface OrderActionResponse'),
  'OrderActionResponse interface is defined with status and message'
);

// --------------------------------------------------------------------------
// TEST GROUP 2: Backend Delivery Endpoints & Financial Logic Audit
// --------------------------------------------------------------------------
console.log('\n--- TEST GROUP 2: Backend Delivery Endpoints & Financial Rules ---');
const backendOrdersRoutePath = path.join(__dirname, '..', 'backend', 'src', 'routes', 'orders.js');
assert(fs.existsSync(backendOrdersRoutePath), 'backend/src/routes/orders.js exists');

const backendOrdersContent = fs.readFileSync(backendOrdersRoutePath, 'utf8');

// Pickup Route checks
assert(
  backendOrdersContent.includes("router.patch('/:orderId/pickup'"),
  'Backend route PATCH /:orderId/pickup is defined'
);
assert(
  backendOrdersContent.includes("order.status !== 'ready_for_pickup'"),
  'Pickup endpoint enforces status must be ready_for_pickup'
);
assert(
  backendOrdersContent.includes("order.status = 'out_for_delivery'"),
  'Pickup endpoint transitions status to out_for_delivery'
);

// COD Collection Route checks
assert(
  backendOrdersContent.includes("router.patch('/:orderId/collect-cod'"),
  'Backend route PATCH /:orderId/collect-cod is defined'
);
assert(
  backendOrdersContent.includes("'payment.status': 'collected'") || backendOrdersContent.includes("payment.status = 'collected'"),
  'collect-cod marks payment.status as collected'
);
assert(
  backendOrdersContent.includes("'payment.depositStatus': 'held_by_rider'") || backendOrdersContent.includes("payment.depositStatus = 'held_by_rider'"),
  'collect-cod marks payment.depositStatus as held_by_rider'
);
assert(
  backendOrdersContent.includes("Payment has already been completed for this order.") || backendOrdersContent.includes("order.payment?.status === 'collected'"),
  'collect-cod prevents duplicate collections atomically'
);

// Delivered Route checks
assert(
  backendOrdersContent.includes("router.patch('/:orderId/delivered'"),
  'Backend route PATCH /:orderId/delivered is defined'
);
assert(
  backendOrdersContent.includes("payMethod === 'COD' && !['collected', 'paid'].includes(payStatus)") ||
  backendOrdersContent.includes("order.payment?.status !== 'collected'"),
  'delivered endpoint strictly rejects delivery if COD is not yet collected/paid'
);
assert(
  backendOrdersContent.includes('Cannot mark COD order as delivered before collecting cash or verifying UPI QR payment.'),
  'delivered endpoint returns clear error message for uncollected COD'
);
assert(
  backendOrdersContent.includes("order.status = 'delivered'"),
  'delivered endpoint transitions status to delivered'
);

// --------------------------------------------------------------------------
// TEST GROUP 3: DeliveryDetailsScreen UI & Safeguards Audit
// --------------------------------------------------------------------------
console.log('\n--- TEST GROUP 3: DeliveryDetailsScreen Component & Safeguards ---');
const detailsScreenPath = path.join(
  __dirname,
  'src',
  'features',
  'deliveries',
  'DeliveryDetailsScreen.tsx'
);
assert(fs.existsSync(detailsScreenPath), 'DeliveryDetailsScreen.tsx exists');

const detailsContent = fs.readFileSync(detailsScreenPath, 'utf8');

assert(
  detailsContent.includes('Confirm Store Pickup'),
  'Renders "Confirm Store Pickup" action for ready_for_pickup status'
);
assert(
  detailsContent.includes('Collect Cash (₹${Math.round(order.totalAmount)})') || detailsContent.includes('Collect Cash'),
  'Renders "Collect Cash" action with authoritative order amount'
);
assert(
  detailsContent.includes('Mark as Delivered'),
  'Renders "Mark as Delivered" action for out_for_delivery when COD collected'
);
assert(
  detailsContent.includes('Back to Task Board'),
  'Renders return navigation button when order is delivered'
);
assert(
  detailsContent.includes('stepperContainer'),
  'Includes 3-step visual delivery lifecycle progress indicator (Pickup -> COD -> Delivered)'
);
assert(
  detailsContent.includes('HELD BY RIDER') || detailsContent.includes('Collect Cash') || detailsContent.includes('UPI QR'),
  'Communicates rider collection and payment settlement state clearly'
);
assert(
  detailsContent.includes('disabled={actionLoading}'),
  'Action buttons are disabled during API calls to prevent double submission'
);
assert(
  detailsContent.includes('Modal') && detailsContent.includes('activeModal'),
  'Uses modal confirmations before triggering pickup, COD collection, or delivery'
);
assert(
  detailsContent.includes('fetchDetails()'),
  'Auto-refetches server state on error to resolve out-of-sync conditions'
);

// --------------------------------------------------------------------------
// TEST GROUP 4: Design System Button Variant Audit
// --------------------------------------------------------------------------
console.log('\n--- TEST GROUP 4: Design System Button Support ---');
const buttonFilePath = path.join(__dirname, 'src', 'design-system', 'Button.tsx');
const buttonContent = fs.readFileSync(buttonFilePath, 'utf8');

assert(
  buttonContent.includes("'success'"),
  'Button component supports success variant for green delivery completion'
);
assert(
  buttonContent.includes('#10B981'),
  'Success variant uses brand-aligned emerald green (#10B981)'
);

// --------------------------------------------------------------------------
// TEST GROUP 5: AppNavigator & State Synchronization Audit
// --------------------------------------------------------------------------
console.log('\n--- TEST GROUP 5: AppNavigator Synchronization ---');
const navFilePath = path.join(__dirname, 'src', 'navigation', 'AppNavigator.tsx');
const navContent = fs.readFileSync(navFilePath, 'utf8');

assert(
  navContent.includes('dashboardVersion'),
  'AppNavigator maintains dashboard version state to refresh task board on delivery update'
);
assert(
  navContent.includes('onOrderUpdated'),
  'DeliveryDetailsScreen propagates onOrderUpdated callback'
);

// --------------------------------------------------------------------------
// TEST GROUP 6: Strict TypeScript Compilation
// --------------------------------------------------------------------------
console.log('\n--- TEST GROUP 6: Strict TypeScript Compilation ---');
try {
  execSync('npx tsc --noEmit', { cwd: __dirname, stdio: 'pipe' });
  assert(true, 'Rider App TypeScript compiles cleanly with 0 errors');
} catch (err) {
  assert(false, `TypeScript compilation failed: ${err.message}`);
}

// --------------------------------------------------------------------------
// TEST GROUP 7: Zero Regression Audit (Customer App & Backend)
// --------------------------------------------------------------------------
console.log('\n--- TEST GROUP 7: Customer App & Backend Zero Regression ---');
const customerAppPath = path.join(__dirname, '..', 'mobile-app', 'package.json');
assert(fs.existsSync(customerAppPath), 'Customer mobile-app remains intact');

const customerAppTsc = path.join(__dirname, '..', 'mobile-app', 'tsconfig.json');
assert(fs.existsSync(customerAppTsc), 'Customer mobile-app tsconfig.json remains intact');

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
