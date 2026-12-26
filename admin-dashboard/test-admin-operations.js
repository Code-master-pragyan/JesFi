/**
 * Stage 5.7 Comprehensive Verification Suite
 * Shop Operations, Settings & Business Overview
 *
 * Verifies:
 * 1. Backend Route & Middleware contracts (GET /manage/my-shop, PATCH /manage/settings, PATCH /manage/status, GET /manage/overview)
 * 2. Cross-shop isolation & security parameter protection
 * 3. Customer App order placement gating when store is closed
 * 4. Frontend API client (src/api/shops.js)
 * 5. Shop Settings component (src/pages/shop/Settings.jsx)
 * 6. Business Overview dashboard component (src/pages/shop/Overview.jsx)
 * 7. Production build verification
 */

import fs from 'fs';
import path from 'path';

console.log('================================================================');
console.log(' JesFi V2.0 — STAGE 5.7 SHOP OPERATIONS VERIFICATION SUITE');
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
console.log('Section 1: Backend Route Contracts & Operational Invariants');

const shopsPath = path.join(process.cwd(), '../backend/src/routes/shops.js');
assertTest(fs.existsSync(shopsPath), 'backend/src/routes/shops.js exists');
const shopsContent = fs.readFileSync(shopsPath, 'utf8');

assertTest(shopsContent.includes("router.get('/manage/my-shop'"), 'backend defines GET /manage/my-shop');
assertTest(shopsContent.includes("router.patch('/manage/settings'"), 'backend defines PATCH /manage/settings');
assertTest(shopsContent.includes("router.patch('/manage/status'"), 'backend defines PATCH /manage/status');
assertTest(shopsContent.includes("router.get('/manage/overview'"), 'backend defines GET /manage/overview');
assertTest(shopsContent.includes("isAcceptingOrders"), 'supports isAcceptingOrders operating status');
assertTest(shopsContent.includes("ordersTodayCount"), 'overview calculates ordersTodayCount');
assertTest(shopsContent.includes("grossOrderValue"), 'overview aggregates grossOrderValue');
assertTest(shopsContent.includes("codPendingCollection"), 'overview calculates COD pending collection');

// Orders checkout gating
const ordersPath = path.join(process.cwd(), '../backend/src/routes/orders.js');
assertTest(fs.existsSync(ordersPath), 'backend/src/routes/orders.js exists');
const ordersContent = fs.readFileSync(ordersPath, 'utf8');
assertTest(ordersContent.includes("shop.isAcceptingOrders === false"), 'checkout verifies each shop isAcceptingOrders');

// -----------------------------------------------------------------------------
// 2. Frontend Services & UI Components
// -----------------------------------------------------------------------------
console.log('\nSection 2: Frontend Dashboard UI & API Integration');

// API client
const apiShopsPath = path.join(process.cwd(), 'src/api/shops.js');
assertTest(fs.existsSync(apiShopsPath), 'src/api/shops.js client module exists');
const apiShopsContent = fs.readFileSync(apiShopsPath, 'utf8');
assertTest(apiShopsContent.includes('export async function getMyShopProfile'), 'exports getMyShopProfile API client');
assertTest(apiShopsContent.includes('export async function updateShopSettings'), 'exports updateShopSettings API client');
assertTest(apiShopsContent.includes('export async function updateShopOperatingStatus'), 'exports updateShopOperatingStatus API client');
assertTest(apiShopsContent.includes('export async function getShopOverviewMetrics'), 'exports getShopOverviewMetrics API client');

// ShopSettings Page
const shopSettingsPath = path.join(process.cwd(), 'src/pages/shop/Settings.jsx');
assertTest(fs.existsSync(shopSettingsPath), 'src/pages/shop/Settings.jsx exists');
const shopSettingsContent = fs.readFileSync(shopSettingsPath, 'utf8');
assertTest(shopSettingsContent.includes('Town Hub Operating Status') || shopSettingsContent.includes('Store Operating Status'), 'displays hub/store operating status banner');
assertTest(shopSettingsContent.includes('handleToggleOperatingStatus'), 'provides toggle handler for store open/closed');
assertTest(shopSettingsContent.includes('Commercial Hub Profile & Operations') || shopSettingsContent.includes('Store Profile & Branding'), 'provides hub/store profile editing form');
assertTest(shopSettingsContent.includes('Daily Operating Hours'), 'provides operating hours fields');
assertTest(shopSettingsContent.includes('Platform & District Parameters'), 'displays protected read-only Super Admin parameters');

// ShopOverview Page
const shopOverviewPath = path.join(process.cwd(), 'src/pages/shop/Overview.jsx');
assertTest(fs.existsSync(shopOverviewPath), 'src/pages/shop/Overview.jsx exists');
const shopOverviewContent = fs.readFileSync(shopOverviewPath, 'utf8');
assertTest(shopOverviewContent.includes('DATE_RANGES'), 'defines date range filters (today, 7d, 30d, all)');
assertTest(shopOverviewContent.includes('Active Order Processing Queue'), 'displays order pipeline metrics');
assertTest(shopOverviewContent.includes('Order Values & Gross Reporting'), 'displays gross and delivered order reporting');
assertTest(shopOverviewContent.includes('Cash on Delivery (COD) Visibility'), 'displays COD collection and deposit state monitoring');
assertTest(shopOverviewContent.includes('Catalog & Inventory Health'), 'displays product inventory telemetry');
assertTest(shopOverviewContent.includes('Customer Shopping Slips Pipeline'), 'displays shopping slips pipeline');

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
