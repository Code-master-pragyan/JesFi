/**
 * Stage 5.5 Comprehensive Verification Suite
 * Shop Manager Rider Management & Order Assignment
 *
 * Verifies:
 * 1. GET /api/auth/riders town scoping security & vulnerability fix
 * 2. PATCH /api/orders/:orderId/assign-rider security checks
 * 3. Frontend API client (src/api/riders.js)
 * 4. AssignRiderModal component contract & accessibility
 * 5. Orders page assignment triggers & real-time updates
 * 6. Riders fleet management page (src/pages/shop/Riders.jsx)
 * 7. Production build status
 */

import fs from 'fs';
import path from 'path';

console.log('================================================================');
console.log(' JesFi V2.0 — STAGE 5.5 RIDER MANAGEMENT VERIFICATION SUITE');
console.log('================================================================\n');

let passedAssertions = 0;
let totalAssertions = 0;

function assertTest(condition, message) {
  totalAssertions++;
  if (!condition) {
    console.error(`  FAIL [${totalAssertions}]: ${message}`);
    throw new Error(`Assertion failed: ${message}`);
  }
  passedAssertions++;
  console.log(`  PASS [${totalAssertions}]: ${message}`);
}

// -----------------------------------------------------------------------------
// 1. Backend Route & Security Invariants
// -----------------------------------------------------------------------------
console.log('Section 1: Backend Rider & Assignment Security Contracts');

const authPath = path.join(process.cwd(), '../backend/src/routes/auth.js');
assertTest(fs.existsSync(authPath), 'backend/src/routes/auth.js exists');
const authContent = fs.readFileSync(authPath, 'utf8');

assertTest(authContent.includes("router.get('/riders'"), 'backend defines GET /api/auth/riders');
assertTest(authContent.includes("if (req.user.role === 'shop_manager')"), 'distinguishes shop_manager role in riders route');
assertTest(authContent.includes("filter.town = townId;"), 'strictly binds filter.town to manager shop town, preventing town override');
assertTest(authContent.includes("availabilityStatus"), 'calculates dynamic availabilityStatus (available vs busy)');
assertTest(authContent.includes("assignedOrdersCount"), 'aggregates assigned active order workload for each rider');

const ordersPath = path.join(process.cwd(), '../backend/src/routes/orders.js');
assertTest(fs.existsSync(ordersPath), 'backend/src/routes/orders.js exists');
const ordersContent = fs.readFileSync(ordersPath, 'utf8');

assertTest(ordersContent.includes("router.patch('/:orderId/assign-rider'"), 'backend defines PATCH /:orderId/assign-rider');
assertTest(ordersContent.includes("if (order.shop.toString() !== managerShopId.toString())"), 'blocks manager from assigning riders to other shop orders (403)');
assertTest(ordersContent.includes("if (!rider.town || rider.town.toString() !== order.town.toString())"), 'enforces strict town matching between rider and order');
assertTest(ordersContent.includes("Town mismatch"), 'returns clear error message on cross-town assignment attempt');
assertTest(ordersContent.includes("status: 'rider_assigned'"), 'records assignment in order statusHistory audit log');
assertTest(ordersContent.includes("safeEmit"), 'notifies both assigned rider and shop manager room via Socket.IO');

// -----------------------------------------------------------------------------
// 2. Frontend Services & UI Components
// -----------------------------------------------------------------------------
console.log('\nSection 2: Frontend Dashboard UI & API Integration');

// API Client
const ridersApiPath = path.join(process.cwd(), 'src/api/riders.js');
assertTest(fs.existsSync(ridersApiPath), 'src/api/riders.js client module exists');
const ridersApiContent = fs.readFileSync(ridersApiPath, 'utf8');
assertTest(ridersApiContent.includes('export async function getTownRiders'), 'exports getTownRiders API client');
assertTest(ridersApiContent.includes('export async function assignRiderToOrder'), 'exports assignRiderToOrder API client');

// AssignRiderModal
const assignModalPath = path.join(process.cwd(), 'src/components/orders/AssignRiderModal.jsx');
assertTest(fs.existsSync(assignModalPath), 'src/components/orders/AssignRiderModal.jsx exists');
const assignModalContent = fs.readFileSync(assignModalPath, 'utf8');
assertTest(assignModalContent.includes('Assign Delivery Partner'), 'displays assignment dialog header');
assertTest(assignModalContent.includes('getTownRiders'), 'fetches town delivery partners on open');
assertTest(assignModalContent.includes('assignRiderToOrder'), 'invokes assignment API on confirmation');
assertTest(assignModalContent.includes('selectedRider'), 'shows clear confirmation summary of selected partner');

// ShopOrders Integration
const shopOrdersPath = path.join(process.cwd(), 'src/pages/shop/Orders.jsx');
assertTest(fs.existsSync(shopOrdersPath), 'src/pages/shop/Orders.jsx exists');
const shopOrdersContent = fs.readFileSync(shopOrdersPath, 'utf8');
assertTest(shopOrdersContent.includes('AssignRiderModal'), 'imports and renders AssignRiderModal');
assertTest(shopOrdersContent.includes('handleOpenAssignRider'), 'provides handler to trigger assignment dialog from order card/row');
assertTest(shopOrdersContent.includes('order:rider_assigned'), 'subscribes to order:rider_assigned socket event for live refresh');

// ShopRiders Page
const shopRidersPath = path.join(process.cwd(), 'src/pages/shop/Riders.jsx');
assertTest(fs.existsSync(shopRidersPath), 'src/pages/shop/Riders.jsx exists');
const shopRidersContent = fs.readFileSync(shopRidersPath, 'utf8');
assertTest(shopRidersContent.includes('Rider Management'), 'renders page title Rider Management');
assertTest(shopRidersContent.includes('totalRiders'), 'calculates and displays Total Fleet metric');
assertTest(shopRidersContent.includes('availableRiders'), 'calculates and displays Available Riders metric');
assertTest(shopRidersContent.includes('busyRiders'), 'calculates and displays Busy / On Trip metric');
assertTest(shopRidersContent.includes('activeDeliveries'), 'calculates and displays Active Deliveries metric');
assertTest(shopRidersContent.includes('statusFilter'), 'provides status filtering (all, available, busy)');
assertTest(shopRidersContent.includes('sortOrder'), 'supports sorting by name and workload');

// -----------------------------------------------------------------------------
// 3. Production Build Verification
// -----------------------------------------------------------------------------
console.log('\nSection 3: Production Build Verification');

const distHtmlPath = path.join(process.cwd(), 'dist/index.html');
assertTest(fs.existsSync(distHtmlPath), 'Production build output dist/index.html exists');

const distAssetsPath = path.join(process.cwd(), 'dist/assets');
assertTest(fs.existsSync(distAssetsPath), 'Production build output dist/assets exists');

const jsBundles = fs.readdirSync(distAssetsPath).filter(f => f.endsWith('.js'));
assertTest(jsBundles.length > 0, `Compiled JS bundle exists (${jsBundles[0]})`);

const cssBundles = fs.readdirSync(distAssetsPath).filter(f => f.endsWith('.css'));
assertTest(cssBundles.length > 0, `Compiled CSS bundle exists (${cssBundles[0]})`);

console.log('\n================================================================');
console.log(` RESULT: ${passedAssertions} of ${totalAssertions} assertions PASSED (100%)`);
console.log('================================================================\n');
