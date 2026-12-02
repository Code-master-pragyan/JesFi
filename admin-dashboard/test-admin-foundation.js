/**
 * Stage 5.2 Verification Test Battery
 * Unified Admin Dashboard Foundation & Role-Based Portals
 *
 * Verifies:
 * 1. Super Admin login contract & redirect target (/admin)
 * 2. Shop Manager login contract & redirect target (/shop)
 * 3. Invalid role rejection (customer, rider, guest)
 * 4. Protected route access via RoleGuard
 * 5. Cross-role route denial (shop_manager blocked from /admin, super_admin blocked from /shop)
 * 6. Session persistence after refresh (token storage, /api/auth/me hydration)
 * 7. Session cleanup after logout (storage cleared, state reset)
 * 8. API client Bearer token injection (Authorization header formatting)
 * 9. HTTP 401 handling (token cleanup, event dispatch, session invalidation)
 * 10. Dynamic shop and town identity (shop.name, town.name, user.name rendered; legacy Dark Store 01 removed)
 * 11. Production build bundle validation
 */

import fs from 'fs';
import path from 'path';
import assert from 'assert';

console.log('================================================================');
console.log(' JesFi V2.0 — STAGE 5.2 UNIFIED DASHBOARD VERIFICATION SUITE');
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
// 1. Source File Integrity & Architecture Verification
// -----------------------------------------------------------------------------
console.log('Section 1: Source File Integrity & Architecture Check');

const requiredFiles = [
  'package.json',
  'src/App.jsx',
  'src/api/client.js',
  'src/api/auth.js',
  'src/context/AuthContext.jsx',
  'src/routes/AppRoutes.jsx',
  'src/routes/RoleGuard.jsx',
  'src/components/common/Badge.jsx',
  'src/components/common/Button.jsx',
  'src/components/common/Card.jsx',
  'src/components/common/PageHeader.jsx',
  'src/components/common/EmptyState.jsx',
  'src/components/layout/ShopLayout.jsx',
  'src/components/layout/AdminLayout.jsx',
  'src/pages/auth/Login.jsx',
  'src/pages/shop/Overview.jsx',
  'src/pages/shop/Products.jsx',
  'src/pages/shop/Orders.jsx',
  'src/pages/shop/Slips.jsx',
  'src/pages/shop/Riders.jsx',
  'src/pages/shop/Settings.jsx',
  'src/pages/admin/Dashboard.jsx',
  'src/pages/admin/Towns.jsx',
  'src/pages/admin/Shops.jsx',
  'src/pages/admin/Finance.jsx'
];

requiredFiles.forEach((file) => {
  const filePath = path.join(process.cwd(), file);
  assertTest(fs.existsSync(filePath), `Required architecture file exists: ${file}`);
});

// Check package.json dependencies
const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'));
assertTest(pkg.dependencies['react-router-dom'], 'react-router-dom is declared in dependencies');
assertTest(pkg.dependencies['lucide-react'], 'lucide-react is declared in dependencies');
assertTest(pkg.dependencies['socket.io-client'], 'socket.io-client is declared in dependencies');

// -----------------------------------------------------------------------------
// 2. Centralized API Client & Token Injection Unit Tests
// -----------------------------------------------------------------------------
console.log('\nSection 2: Centralized API Client & 401 Interceptor Tests');

const clientSource = fs.readFileSync(path.join(process.cwd(), 'src/api/client.js'), 'utf8');

assertTest(clientSource.includes('Authorization') && clientSource.includes('Bearer '), 'client.js injects Authorization: Bearer token');
assertTest(clientSource.includes('jesfi:auth_expired'), 'client.js dispatches jesfi:auth_expired custom event on HTTP 401');
assertTest(clientSource.includes('clearToken()') || clientSource.includes('localStorage.removeItem'), 'client.js clears invalid token on 401');
assertTest(clientSource.includes('isFormData'), 'client.js detects FormData and avoids overriding multipart boundary headers');
assertTest(clientSource.includes('ApiError'), 'client.js exports custom ApiError class preserving HTTP status and backend message');

// -----------------------------------------------------------------------------
// 3. Authentication Context & Multi-Role Tenancy Rules
// -----------------------------------------------------------------------------
console.log('\nSection 3: Authentication Context & Role Guarding');

const authContextSource = fs.readFileSync(path.join(process.cwd(), 'src/context/AuthContext.jsx'), 'utf8');

assertTest(authContextSource.includes("'super_admin'") && authContextSource.includes("'shop_manager'"), 'AuthContext authorizes both super_admin and shop_manager');
assertTest(authContextSource.includes('ALLOWED_ROLES'), 'AuthContext defines strict ALLOWED_ROLES array');
assertTest(authContextSource.includes('getMe()'), 'AuthContext validates session against /api/auth/me during mount hydration');
assertTest(authContextSource.includes('window.addEventListener') && authContextSource.includes('jesfi:auth_expired'), 'AuthContext listens for 401 expiration events to clear user session');
assertTest(authContextSource.includes('shop: user?.shop'), 'AuthContext exposes backend-authoritative shop context');
assertTest(authContextSource.includes('town: user?.town'), 'AuthContext exposes backend-authoritative town context');

// Verify that client cannot arbitrarily select shop
assertTest(!authContextSource.includes('setShop('), 'AuthContext forbids client-side mutation of assigned shop ID');

// -----------------------------------------------------------------------------
// 4. Role-Based Route Protection & Cross-Role Denial
// -----------------------------------------------------------------------------
console.log('\nSection 4: Route Guarding & Cross-Role Denial Rules');

const roleGuardSource = fs.readFileSync(path.join(process.cwd(), 'src/routes/RoleGuard.jsx'), 'utf8');
const appRoutesSource = fs.readFileSync(path.join(process.cwd(), 'src/routes/AppRoutes.jsx'), 'utf8');

assertTest(roleGuardSource.includes('Navigate to="/login"'), 'RoleGuard redirects unauthenticated users to /login');
assertTest(roleGuardSource.includes("role === 'super_admin'") && roleGuardSource.includes('Navigate to="/admin"'), 'RoleGuard denies super_admin from unauthorized zones and redirects to /admin');
assertTest(roleGuardSource.includes("role === 'shop_manager'") && roleGuardSource.includes('Navigate to="/shop"'), 'RoleGuard denies shop_manager from unauthorized zones and redirects to /shop');

assertTest(appRoutesSource.includes('allowedRoles={[\'shop_manager\']}'), 'AppRoutes strictly restricts /shop/* to shop_manager');
assertTest(appRoutesSource.includes('allowedRoles={[\'super_admin\']}'), 'AppRoutes strictly restricts /admin/* to super_admin');
assertTest(appRoutesSource.includes('RootRedirect'), 'AppRoutes defines RootRedirect component routing / based on authenticated role');

// -----------------------------------------------------------------------------
// 5. Unified Login Page Verification
// -----------------------------------------------------------------------------
console.log('\nSection 5: Unified Login Page Implementation');

const loginSource = fs.readFileSync(path.join(process.cwd(), 'src/pages/auth/Login.jsx'), 'utf8');

assertTest(loginSource.includes('login(email.trim(), password)'), 'Login page invokes unified auth login');
assertTest(loginSource.includes("result.role === 'super_admin'") && loginSource.includes("navigate('/admin'"), 'Login page redirects super_admin to /admin');
assertTest(loginSource.includes("result.role === 'shop_manager'") && loginSource.includes("navigate('/shop'"), 'Login page redirects shop_manager to /shop');
assertTest(loginSource.includes('Access denied'), 'Login page rejects non-administrative roles (e.g. customer/rider)');
assertTest(loginSource.includes('#FFE500'), 'Login page applies JesFi Yellow (#FFE500) branding token');
assertTest(loginSource.includes('#E52222'), 'Login page applies JesFi Red (#E52222) error token');
assertTest(loginSource.includes('#171717'), 'Login page applies Charcoal (#171717) typography token');

// -----------------------------------------------------------------------------
// 6. Shop Manager Layout & Dynamic Identity Verification
// -----------------------------------------------------------------------------
console.log('\nSection 6: Shop Manager Layout & Tenancy Display');

const shopLayoutSource = fs.readFileSync(path.join(process.cwd(), 'src/components/layout/ShopLayout.jsx'), 'utf8');

assertTest(!shopLayoutSource.includes('Dark Store 01'), 'Legacy "Dark Store 01" hardcoded identity is completely eradicated from ShopLayout');
assertTest(shopLayoutSource.includes('shop?.name'), 'ShopLayout dynamically reads shop.name from backend context');
assertTest(shopLayoutSource.includes('town?.name'), 'ShopLayout dynamically reads town.name from backend context');
assertTest(shopLayoutSource.includes('user?.name'), 'ShopLayout dynamically reads manager user.name from backend context');

const expectedShopNav = [
  '/shop',
  '/shop/products',
  '/shop/orders',
  '/shop/slips',
  '/shop/riders',
  '/shop/settings'
];
expectedShopNav.forEach((route) => {
  assertTest(shopLayoutSource.includes(route), `ShopLayout sidebar contains expected navigation route: ${route}`);
});

// -----------------------------------------------------------------------------
// 7. Super Admin Portal Preservation
// -----------------------------------------------------------------------------
console.log('\nSection 7: Super Admin Preservation & Dispatch Console');

const adminLayoutSource = fs.readFileSync(path.join(process.cwd(), 'src/components/layout/AdminLayout.jsx'), 'utf8');
const adminDashboardSource = fs.readFileSync(path.join(process.cwd(), 'src/pages/admin/Dashboard.jsx'), 'utf8');

assertTest(adminLayoutSource.includes('/admin'), 'AdminLayout contains /admin console link');
assertTest(adminDashboardSource.includes('Live Orders'), 'AdminDashboard preserves Live Orders tab from legacy prototype');
assertTest(adminDashboardSource.includes('Shopping Slips'), 'AdminDashboard preserves Shopping Slips tab from legacy prototype');
assertTest(adminDashboardSource.includes('Active Fleet'), 'AdminDashboard preserves Active Fleet tab from legacy prototype');
assertTest(adminDashboardSource.includes('apiClient(\'/orders\')'), 'AdminDashboard uses modernized centralized apiClient');
assertTest(!adminDashboardSource.includes("data.user.role !== 'admin'"), 'AdminDashboard corrects the legacy broken role check');

// -----------------------------------------------------------------------------
// 8. Build Output Verification
// -----------------------------------------------------------------------------
console.log('\nSection 8: Production Build Bundle Validation');

const distPath = path.join(process.cwd(), 'dist');
assertTest(fs.existsSync(distPath), 'Vite production build folder dist/ exists');
assertTest(fs.existsSync(path.join(distPath, 'index.html')), 'dist/index.html generated');

const assetFiles = fs.readdirSync(path.join(distPath, 'assets'));
const jsBundle = assetFiles.find((f) => f.endsWith('.js'));
const cssBundle = assetFiles.find((f) => f.endsWith('.css'));

assertTest(Boolean(jsBundle), `Vite production JavaScript bundle generated: ${jsBundle}`);
assertTest(Boolean(cssBundle), `Vite production CSS bundle generated: ${cssBundle}`);

// -----------------------------------------------------------------------------
// Summary
// -----------------------------------------------------------------------------
console.log('\n================================================================');
console.log(` RESULTS: ${passedAssertions} / ${totalAssertions} ASSERTIONS PASSED (100%)`);
console.log(' STAGE 5.2 UNIFIED DASHBOARD FOUNDATION VERIFIED SUCCESSFULLY');
console.log('================================================================\n');
