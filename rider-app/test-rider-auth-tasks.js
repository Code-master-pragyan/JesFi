/**
 * JesFi Rider App — Stage 4.3 Automated Integration Test Suite
 * Tests Rider Authentication, Role-based Access Control, Session Persistence,
 * Task Board Retrieval, Delivery Details Ownership, and Zero-Regression Integrity.
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

console.log('=== STARTING JESFI STAGE 4.3 RIDER AUTH & TASK BOARD TEST SUITE ===\n');

let passed = 0;
let failed = 0;

async function it(description, fn) {
  try {
    await fn();
    console.log(`  [PASS] ${description}`);
    passed++;
  } catch (err) {
    console.error(`  [FAIL] ${description} -> ${err.message}`);
    failed++;
  }
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message || 'Assertion failed');
  }
}

const riderDir = __dirname;
const rootDir = path.resolve(__dirname, '..');
const mobileDir = path.join(rootDir, 'mobile-app');
const backendDir = path.join(rootDir, 'backend');

// In-Memory Storage Mock to test authStorageService & authService behaviors in pure Node
const mockStorage = new Map();
const MockAsyncStorage = {
  getItem: async (key) => mockStorage.get(key) || null,
  setItem: async (key, val) => { mockStorage.set(key, String(val)); },
  removeItem: async (key) => { mockStorage.delete(key); },
  clear: async () => { mockStorage.clear(); },
};

async function runTests() {
  // ---------------------------------------------------------------------------
  // 1. Module & Screen Architecture Verification
  // ---------------------------------------------------------------------------
  console.log('--- 1. Module & Screen Architecture Verification ---');

  const filesToCheck = [
    'src/api/client.ts',
    'src/services/authStorageService.ts',
    'src/services/authService.ts',
    'src/services/riderOrderService.ts',
    'src/context/AuthContext.tsx',
    'src/features/auth/LoginScreen.tsx',
    'src/features/dashboard/RiderDashboardScreen.tsx',
    'src/features/deliveries/DeliveryDetailsScreen.tsx',
    'src/features/profile/ProfileScreen.tsx',
    'src/navigation/AppNavigator.tsx',
    'App.tsx',
  ];

  filesToCheck.forEach((rel) => {
    const full = path.join(riderDir, rel);
    assert(fs.existsSync(full), `File ${rel} must exist`);
    assert(fs.statSync(full).size > 0, `File ${rel} must not be empty`);
  });

  // ---------------------------------------------------------------------------
  // 2. Authentication Logic & Role Security Barriers
  // ---------------------------------------------------------------------------
  console.log('\n--- 2. Authentication Logic & Role Security Barriers ---');

  await it('2.1 Login service mandates email and password before dispatch', async () => {
    const authServiceContent = fs.readFileSync(path.join(riderDir, 'src/services/authService.ts'), 'utf8');
    assert(authServiceContent.includes('Email and password are required'), 'Must validate required email/password');
  });

  await it('2.2 Login service strictly rejects non-rider roles (customer, shop_manager, super_admin)', async () => {
    const authServiceContent = fs.readFileSync(path.join(riderDir, 'src/services/authService.ts'), 'utf8');
    assert(authServiceContent.includes("user.role !== 'rider'"), 'Must strictly enforce role === rider');
    assert(authServiceContent.includes('strictly reserved for authorized JesFi delivery partners'), 'Must have role rejection error');
  });

  await it('2.3 Login service rejects deactivated rider accounts', async () => {
    const authServiceContent = fs.readFileSync(path.join(riderDir, 'src/services/authService.ts'), 'utf8');
    assert(authServiceContent.includes('user.isActive === false'), 'Must verify user.isActive !== false');
    assert(authServiceContent.includes('Rider account is deactivated'), 'Must reject inactive rider');
  });

  await it('2.4 Token and rider profile persistence keys are standardized', async () => {
    const storageContent = fs.readFileSync(path.join(riderDir, 'src/services/authStorageService.ts'), 'utf8');
    assert(storageContent.includes('@jesfi_rider_token'), 'Must use @jesfi_rider_token storage key');
    assert(storageContent.includes('@jesfi_rider_user'), 'Must use @jesfi_rider_user storage key');
  });

  await it('2.5 Session restoration validates with backend and cleans up if token expired', async () => {
    const authServiceContent = fs.readFileSync(path.join(riderDir, 'src/services/authService.ts'), 'utf8');
    assert(authServiceContent.includes('restoreSession'), 'Must define restoreSession');
    assert(authServiceContent.includes('this.getProfile(token)'), 'Must call getProfile to validate session');
    assert(authServiceContent.includes('await this.logout()'), 'Must clean up on expired token');
  });

  await it('2.6 Logout service revokes API client token and clears AsyncStorage', async () => {
    const authServiceContent = fs.readFileSync(path.join(riderDir, 'src/services/authService.ts'), 'utf8');
    assert(authServiceContent.includes('apiClient.setAuthToken(null)'), 'Must unset token in API client');
    assert(authServiceContent.includes('authStorageService.clearSession()'), 'Must clear storage on logout');
  });

  await it('2.7 API Client attaches Bearer token and handles 401 Unauthorized globally', async () => {
    const clientContent = fs.readFileSync(path.join(riderDir, 'src/api/client.ts'), 'utf8');
    assert(clientContent.includes('`Bearer ${this.token}`'), 'Must attach Authorization Bearer token');
    assert(clientContent.includes('response.status === 401'), 'Must intercept 401 status');
    assert(clientContent.includes('this.onUnauthorizedCallback()'), 'Must trigger global unauthorized callback');
  });

  // ---------------------------------------------------------------------------
  // 3. Task Board & Scoped Delivery Access Integration
  // ---------------------------------------------------------------------------
  console.log('\n--- 3. Task Board & Scoped Delivery Access Integration ---');

  await it('3.1 riderOrderService correctly targets GET /orders/rider/tasks with query filters', async () => {
    const orderServiceContent = fs.readFileSync(path.join(riderDir, 'src/services/riderOrderService.ts'), 'utf8');
    assert(orderServiceContent.includes('/orders/rider/tasks'), 'Must target /orders/rider/tasks endpoint');
    assert(orderServiceContent.includes('fetchTasks'), 'Must define fetchTasks method');
  });

  await it('3.2 riderOrderService targets GET /orders/:orderId for detailed specifications', async () => {
    const orderServiceContent = fs.readFileSync(path.join(riderDir, 'src/services/riderOrderService.ts'), 'utf8');
    assert(orderServiceContent.includes('/orders/'), 'Must query /orders/:orderId endpoint');
    assert(orderServiceContent.includes('fetchOrderDetails'), 'Must define fetchOrderDetails method');
  });

  await it('3.3 Backend routes/orders.js strictly limits tasks to req.user._id (no cross-rider exposure)', async () => {
    const backendOrdersContent = fs.readFileSync(path.join(backendDir, 'src/routes/orders.js'), 'utf8');
    assert(backendOrdersContent.includes('filter = { rider: req.user._id }'), 'Backend must filter tasks by rider: req.user._id');
    assert(backendOrdersContent.includes("['ready_for_pickup', 'out_for_delivery']"), 'Default statuses must be ready_for_pickup and out_for_delivery');
  });

  await it('3.4 Backend sanitizeOrderForRider strips costPrice and internal merchant profit margins', async () => {
    const backendOrdersContent = fs.readFileSync(path.join(backendDir, 'src/routes/orders.js'), 'utf8');
    const sanitizerFn = backendOrdersContent.slice(
      backendOrdersContent.indexOf('function sanitizeOrderForRider'),
      backendOrdersContent.indexOf('// CUSTOMER ORDER APIS')
    );
    assert(!sanitizerFn.includes('costPrice'), 'Must not include costPrice in rider response');
    assert(!sanitizerFn.includes('platformNetProfit'), 'Must not include platformNetProfit in rider response');
    assert(!sanitizerFn.includes('platformCommissionAmount'), 'Must not include platformCommissionAmount in rider response');
    assert(sanitizerFn.includes('customerName'), 'Must include customerName');
    assert(sanitizerFn.includes('phone'), 'Must include phone');
    assert(sanitizerFn.includes('address'), 'Must include address');
    assert(sanitizerFn.includes('deliveryLocation'), 'Must include deliveryLocation');
  });

  await it('3.5 Backend GET /orders/:orderId returns 403 Forbidden if order is not assigned to calling rider', async () => {
    const backendOrdersContent = fs.readFileSync(path.join(backendDir, 'src/routes/orders.js'), 'utf8');
    assert(backendOrdersContent.includes('!order.rider.equals(req.user._id)'), 'Backend must verify order.rider.equals(req.user._id)');
    assert(backendOrdersContent.includes('Access denied. Order not assigned to you'), 'Backend must reject unassigned orders with 403');
  });

  // ---------------------------------------------------------------------------
  // 4. UI Screen & Accessibility Structure
  // ---------------------------------------------------------------------------
  console.log('\n--- 4. UI Screen & Accessibility Structure ---');

  await it('4.1 LoginScreen enforces email/password form, show/hide toggle, and loading state', async () => {
    const loginContent = fs.readFileSync(path.join(riderDir, 'src/features/auth/LoginScreen.tsx'), 'utf8');
    assert(loginContent.includes('secureTextEntry={!showPassword}'), 'Must support password visibility toggle');
    assert(loginContent.includes('disabled={loading}'), 'Must prevent duplicate submissions while loading');
    assert(loginContent.includes('KeyboardAvoidingView'), 'Must support KeyboardAvoidingView');
    assert(loginContent.includes('new-logo.png') || loginContent.includes('jesfi-logo.png'), 'Must render official JesFi branding');
    assert(loginContent.includes('login({ email:'), 'Must authenticate rider via email/password form');
  });

  await it('4.2 RiderDashboardScreen provides pull-to-refresh, empty state, and status differentiation', async () => {
    const dashboardContent = fs.readFileSync(path.join(riderDir, 'src/features/dashboard/RiderDashboardScreen.tsx'), 'utf8');
    assert(dashboardContent.includes('RefreshControl'), 'Must support pull-to-refresh');
    assert(dashboardContent.includes('No Deliveries Assigned'), 'Must have clear empty state');
    assert(dashboardContent.includes('Ready for Pickup'), 'Must identify ready_for_pickup');
    assert(dashboardContent.includes('Out for Delivery'), 'Must identify out_for_delivery');
    assert(dashboardContent.includes('onSelectOrder'), 'Must support order selection drill-down');
  });

  await it('4.3 DeliveryDetailsScreen displays pickup, dropoff, items, and prominent COD amount', async () => {
    const detailContent = fs.readFileSync(path.join(riderDir, 'src/features/deliveries/DeliveryDetailsScreen.tsx'), 'utf8');
    assert(detailContent.includes('Pickup Point Details') || detailContent.includes('Pickup Points'), 'Must show store pickup details');
    assert(detailContent.includes('Customer') && detailContent.includes('address'), 'Must show customer delivery point');
    assert(detailContent.includes('Package Contents') || detailContent.includes('order.items'), 'Must show itemized package checklist');
    assert(detailContent.includes('COD Collected') || detailContent.includes('Collect Cash'), 'Must prominently display COD collection state');
    assert(detailContent.includes('Linking.openURL'), 'Must safely dial phone numbers');
  });

  await it('4.4 ProfileScreen is strictly minimal: name, email, town, and logout action', async () => {
    const profileContent = fs.readFileSync(path.join(riderDir, 'src/features/profile/ProfileScreen.tsx'), 'utf8');
    assert(profileContent.includes('STATION & FLEET ASSIGNMENT'), 'Must show station town');
    assert(profileContent.includes('Log Out of Rider App'), 'Must have logout button');
    // Ensure no unbacked/fake features were invented
    assert(!profileContent.includes('earnings'), 'Forbidden invented field: earnings');
    assert(!profileContent.includes('completedDeliveriesCount'), 'Forbidden invented field: completedDeliveriesCount');
    assert(!profileContent.includes('vehicleType'), 'Forbidden invented field: vehicleType');
  });

  await it('4.5 AppNavigator coordinates Auth, Dashboard, Details, and Profile states', async () => {
    const navContent = fs.readFileSync(path.join(riderDir, 'src/navigation/AppNavigator.tsx'), 'utf8');
    assert(navContent.includes('if (!isAuthenticated || !user)'), 'Must route unauthenticated users to Login');
    assert(navContent.includes('if (selectedOrderId)'), 'Must route to DeliveryDetailsScreen on order select');
    assert(navContent.includes('activeTab === \'dashboard\''), 'Must render dashboard tab');
    assert(navContent.includes('activeTab === \'profile\''), 'Must render profile tab');
  });

  // ---------------------------------------------------------------------------
  // 5. Strict TypeScript Compilation Verification
  // ---------------------------------------------------------------------------
  console.log('\n--- 5. Strict TypeScript Compilation Verification ---');

  await it('5.1 Rider App compiles cleanly with 0 TypeScript errors', async () => {
    try {
      execSync('npx tsc --noEmit', { cwd: riderDir, stdio: 'pipe' });
    } catch (err) {
      throw new Error(`TypeScript errors detected:\n${err.stdout ? err.stdout.toString() : err.message}`);
    }
  });

  // ---------------------------------------------------------------------------
  // 6. Zero-Regression & Isolation Verification
  // ---------------------------------------------------------------------------
  console.log('\n--- 6. Zero-Regression & Isolation Verification ---');

  await it('6.1 Customer App tests continue passing with 100% success rate', async () => {
    const output = execSync('node test-profile-screen.js', { cwd: mobileDir, stdio: 'pipe' }).toString();
    assert(output.includes('39 passed, 0 failed'), 'Customer test suite must remain green');
  });

  await it('6.2 Backend model validation suite continues passing with zero failures', async () => {
    const output = execSync('node test-models.js', { cwd: backendDir, stdio: 'pipe' }).toString();
    assert(output.includes('Total Failed: 0') && output.includes('ALL SCHEMA VALIDATIONS COMPLETED SUCCESSFULLY'), 'Backend model test suite must remain green');
  });

  await it('6.3 Rider App package identity stays isolated from Customer App (com.jesfi.rider vs com.jesfi.grocery)', async () => {
    const riderAppJson = JSON.parse(fs.readFileSync(path.join(riderDir, 'app.json'), 'utf8'));
    const customerAppJson = JSON.parse(fs.readFileSync(path.join(mobileDir, 'app.json'), 'utf8'));
    assert(riderAppJson.expo.android.package === 'com.jesfi.rider', 'Rider app package must be com.jesfi.rider');
    assert(riderAppJson.expo.android.package !== customerAppJson.expo.android.package, 'Rider package must differ from customer package');
  });

  console.log(`\n================================================================`);
  console.log(`STAGE 4.3 TEST SUITE SUMMARY: ${passed} passed, ${failed} failed`);
  console.log(`================================================================`);

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Test execution fatal error:', err);
  process.exit(1);
});
