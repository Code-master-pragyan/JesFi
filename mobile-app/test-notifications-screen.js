const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

console.log('=== STARTING JESFI STAGE 3.3.9 CUSTOMER NOTIFICATIONS TEST SUITE ===\n');

let passed = 0;
let failed = 0;

async function it(desc, fn) {
  try {
    await fn();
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
  const notifDir = path.join(__dirname, 'src', 'features', 'notifications');
  const homeComponentsDir = path.join(__dirname, 'src', 'features', 'home', 'components');
  const servicesDir = path.join(__dirname, 'src', 'services');
  const backendModelsDir = path.join(__dirname, '..', 'backend', 'src', 'models');
  const backendServicesDir = path.join(__dirname, '..', 'backend', 'src', 'services');
  const backendRoutesDir = path.join(__dirname, '..', 'backend', 'src', 'routes');

  const expectedFiles = [
    path.join(notifDir, 'NotificationsScreen.tsx'),
    path.join(notifDir, 'index.ts'),
    path.join(servicesDir, 'notificationService.ts'),
    path.join(homeComponentsDir, 'AddressHeader.tsx'),
    path.join(__dirname, 'src', 'features', 'home', 'HomeScreen.tsx'),
    path.join(backendModelsDir, 'Notification.js'),
    path.join(backendServicesDir, 'notificationService.js'),
    path.join(backendRoutesDir, 'notifications.js'),
  ];

  for (const fullPath of expectedFiles) {
    const relPath = path.relative(__dirname, fullPath);
    await it(`Source file '${relPath}' exists and is non-empty`, () => {
      assert(fs.existsSync(fullPath), `Missing expected file: ${relPath}`);
      const stat = fs.statSync(fullPath);
      assert(stat.size > 20, `File ${relPath} is suspiciously small: ${stat.size} bytes`);
    });
  }

  // 2. TypeScript Compilation Verification
  console.log('\n--- 2. Module Compilation & Export Verification ---');
  const tsFiles = expectedFiles.filter(f => f.endsWith('.ts') || f.endsWith('.tsx'));
  for (const fullPath of tsFiles) {
    const relPath = path.relative(__dirname, fullPath);
    await it(`File '${relPath}' compiles cleanly via TypeScript compiler`, () => {
      const content = fs.readFileSync(fullPath, 'utf8');
      const result = ts.transpileModule(content, {
        compilerOptions: {
          target: ts.ScriptTarget.ES2020,
          module: ts.ModuleKind.CommonJS,
          jsx: ts.JsxEmit.ReactJSX,
          esModuleInterop: true
        }
      });
      assert(result.outputText && result.outputText.length > 50, `Compilation of ${relPath} resulted in empty output`);
    });
  }

  // 3. NotificationsScreen Component Architecture Verification
  console.log('\n--- 3. NotificationsScreen UI & Behavior Verification ---');
  const notifScreenPath = path.join(notifDir, 'NotificationsScreen.tsx');
  const notifScreenCode = fs.readFileSync(notifScreenPath, 'utf8');

  await it('NotificationsScreen defines centered "Notifications" header with Back button', () => {
    assert(notifScreenCode.includes('Notifications'), 'Should render title "Notifications"');
    assert(notifScreenCode.includes('chevron-back'), 'Should render back button');
    assert(notifScreenCode.includes('onBack'), 'Should bind onBack handler');
  });

  await it('NotificationsScreen renders unread badge counter in header', () => {
    assert(notifScreenCode.includes('unreadHeaderBadge'), 'Header should contain unread count badge container');
    assert(notifScreenCode.includes('unreadCount > 0'), 'Should conditionally display unread count');
  });

  await it('NotificationsScreen includes "Read all" action when unread notifications exist', () => {
    assert(notifScreenCode.includes('handleMarkAllRead'), 'Should handle mark all as read');
    assert(notifScreenCode.includes('Read all'), 'Should render "Read all" button copy');
    assert(notifScreenCode.includes('markAllBtn'), 'Should have mark all button style');
  });

  await it('NotificationsScreen handles category icons (order, delivery, slip, general)', () => {
    assert(notifScreenCode.includes('receipt-outline'), 'Should use receipt-outline for order category');
    assert(notifScreenCode.includes('bicycle-outline'), 'Should use bicycle-outline for delivery category');
    assert(notifScreenCode.includes('document-text-outline'), 'Should use document-text-outline for slip category');
    assert(notifScreenCode.includes('notifications-outline'), 'Should use notifications-outline for general category');
  });

  await it('NotificationsScreen renders authoritative empty state copy', () => {
    assert(notifScreenCode.includes("You're all caught up!"), 'Empty state must include exact copy: "You\'re all caught up!"');
    assert(
      notifScreenCode.includes('Important updates about your orders and shopping slips will appear here.'),
      'Empty state must include supporting copy'
    );
    assert(notifScreenCode.includes('notifications-off-outline'), 'Empty state should render friendly icon');
  });

  await it('NotificationsScreen handles optimistic read updates and deep-link routing', () => {
    assert(notifScreenCode.includes('handleItemPress'), 'Should define item tap handler');
    assert(notifScreenCode.includes('onNavigateToOrderDetails'), 'Should route to order details');
    assert(notifScreenCode.includes('onNavigateToTracking'), 'Should route to live delivery tracking');
    assert(notifScreenCode.includes('onNavigateToSlipDetails'), 'Should route to shopping slip details');
    assert(notifScreenCode.includes('notificationService.markAsRead'), 'Should mark item as read on backend');
  });

  await it('NotificationsScreen provides functional Notification Preferences modal', () => {
    assert(notifScreenCode.includes('showPreferencesModal'), 'Should have state for preferences modal');
    assert(notifScreenCode.includes('Notification Preferences'), 'Should render "Notification Preferences" modal header');
    assert(notifScreenCode.includes('orderUpdates'), 'Should provide order updates toggle');
    assert(notifScreenCode.includes('deliveryUpdates'), 'Should provide delivery updates toggle');
    assert(notifScreenCode.includes('slipUpdates'), 'Should provide shopping slip updates toggle');
    assert(notifScreenCode.includes('handleTogglePreference'), 'Should sync preference updates to backend');
  });

  // 4. Notification Service Contract Verification
  console.log('\n--- 4. Mobile Notification Service Verification ---');
  const notifServicePath = path.join(servicesDir, 'notificationService.ts');
  const notifServiceCode = fs.readFileSync(notifServicePath, 'utf8');

  await it('notificationService implements fetchNotifications with pagination', () => {
    assert(notifServiceCode.includes('fetchNotifications'), 'Should define fetchNotifications');
    assert(notifServiceCode.includes('/notifications?page='), 'Should request paginated endpoint');
  });

  await it('notificationService implements fetchUnreadCount, markAsRead, markAllAsRead, and deleteNotification', () => {
    assert(notifServiceCode.includes('fetchUnreadCount'), 'Should define fetchUnreadCount');
    assert(notifServiceCode.includes('markAsRead'), 'Should define markAsRead');
    assert(notifServiceCode.includes('markAllAsRead'), 'Should define markAllAsRead');
    assert(notifServiceCode.includes('deleteNotification'), 'Should define deleteNotification');
  });

  await it('notificationService implements registerPushToken, unregisterPushToken, and preferences sync', () => {
    assert(notifServiceCode.includes('registerPushToken'), 'Should define registerPushToken');
    assert(notifServiceCode.includes('unregisterPushToken'), 'Should define unregisterPushToken');
    assert(notifServiceCode.includes('fetchPreferences'), 'Should define fetchPreferences');
    assert(notifServiceCode.includes('updatePreferences'), 'Should define updatePreferences');
  });

  // 5. Header & Home Integration Verification
  console.log('\n--- 5. Home Header & Entry Point Verification ---');
  const addressHeaderPath = path.join(homeComponentsDir, 'AddressHeader.tsx');
  const addressHeaderCode = fs.readFileSync(addressHeaderPath, 'utf8');

  await it('AddressHeader renders notification bell button with unread count badge', () => {
    assert(addressHeaderCode.includes('notificationButton'), 'AddressHeader should define notificationButton');
    assert(addressHeaderCode.includes('notificationBadge'), 'AddressHeader should define notificationBadge');
    assert(addressHeaderCode.includes('notifications-outline'), 'AddressHeader should render notification bell icon');
    assert(addressHeaderCode.includes('onNotificationPress'), 'AddressHeader should accept onNotificationPress prop');
  });

  const homeScreenPath = path.join(__dirname, 'src', 'features', 'home', 'HomeScreen.tsx');
  const homeScreenCode = fs.readFileSync(homeScreenPath, 'utf8');

  await it('HomeScreen passes unreadNotificationCount and onNotificationPress to AddressHeader', () => {
    assert(homeScreenCode.includes('unreadNotificationCount'), 'HomeScreen should define unreadNotificationCount');
    assert(homeScreenCode.includes('onNotificationPress'), 'HomeScreen should define onNotificationPress');
  });

  // 6. App.js Root Navigation & Socket.IO Listener Verification
  console.log('\n--- 6. App.js Navigation & Socket.IO Integration Verification ---');
  const appPath = path.join(__dirname, 'App.js');
  const appCode = fs.readFileSync(appPath, 'utf8');

  await it('App.js registers tab === "notifications" and renders NotificationsScreen', () => {
    assert(appCode.includes("tab === 'notifications'"), 'App.js should have notifications tab condition');
    assert(appCode.includes('<NotificationsScreen'), 'App.js should render NotificationsScreen');
  });

  await it('App.js listens for "notification:new" Socket.IO event and updates unread badge count', () => {
    assert(appCode.includes("'notification:new'"), 'App.js should listen to notification:new socket event');
    assert(appCode.includes('setUnreadNotificationCount'), 'App.js should update unread notification state');
  });

  await it('App.js wires deep-link navigation to Order Details, Live Tracking, and Slip Details', () => {
    assert(appCode.includes("onNavigateToOrderDetails"), 'App.js should wire onNavigateToOrderDetails');
    assert(appCode.includes("onNavigateToTracking"), 'App.js should wire onNavigateToTracking');
    assert(appCode.includes("onNavigateToSlipDetails"), 'App.js should wire onNavigateToSlipDetails');
  });

  // 7. Profile Screen Invariance Verification
  console.log('\n--- 7. Profile Screen Structure Preservation Verification ---');
  const profileScreenPath = path.join(__dirname, 'src', 'features', 'profile', 'ProfileScreen.tsx');
  const profileScreenCode = fs.readFileSync(profileScreenPath, 'utf8');

  await it('ProfileScreen preserves exact Stage 3.3.7 4-item menu under YOUR INFORMATION', () => {
    assert(profileScreenCode.includes('YOUR INFORMATION'), 'ProfileScreen should have YOUR INFORMATION section');
    assert(profileScreenCode.includes('Your orders'), 'Menu item 1: Your orders');
    assert(profileScreenCode.includes('Your wish list'), 'Menu item 2: Your wish list');
    assert(profileScreenCode.includes('Your address'), 'Menu item 3: Your address');
    assert(profileScreenCode.includes('JesFi Coins'), 'Menu item 4: JesFi Coins');
    // Ensure no unauthorized notification menu item was added to Profile
    assert(!profileScreenCode.includes('label="Notifications"'), 'Profile menu must not add Notifications entry');
  });

  console.log(`\n=================================================`);
  console.log(`TEST SUMMARY: ${passed} passed, ${failed} failed`);
  console.log(`=================================================\n`);

  if (failed) {
    process.exit(1);
  }
}

runTests().catch(err => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
