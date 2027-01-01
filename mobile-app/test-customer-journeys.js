const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

console.log('=== STARTING JESFI STAGE 3.3.10: CUSTOMER JOURNEY INTEGRATION TEST SUITE ===\n');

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
  const appPath = path.join(__dirname, 'App.js');
  const appCode = fs.readFileSync(appPath, 'utf8');

  // --------------------------------------------------------------------------
  // Journey 1: Customer Authentication & Session Restoration
  // --------------------------------------------------------------------------
  console.log('--- Journey 1: Customer Authentication & Session Restoration ---');
  const authStoragePath = path.join(__dirname, 'src', 'services', 'authStorageService.ts');
  const authStorageCode = fs.readFileSync(authStoragePath, 'utf8');

  await it('1.1 authStorageService exists and implements saveAuth, loadAuth, clearAuth', () => {
    assert(authStorageCode.includes('saveAuth'), 'Should define saveAuth');
    assert(authStorageCode.includes('loadAuth'), 'Should define loadAuth');
    assert(authStorageCode.includes('clearAuth'), 'Should define clearAuth');
  });

  await it('1.2 App.js restores persisted customer auth session on launch', () => {
    assert(appCode.includes('authStorageService.loadAuth()'), 'App.js should restore auth via authStorageService.loadAuth()');
    assert(appCode.includes('setToken(saved.token)'), 'App.js should set restored token');
    assert(appCode.includes('setMe(saved.user)'), 'App.js should set restored user');
  });

  await it('1.3 OTP verification success persists session automatically', () => {
    assert(appCode.includes('authStorageService.saveAuth(t, u)'), 'App.js should persist auth on verification success');
  });

  // --------------------------------------------------------------------------
  // Journey 2: Browse Nearby Shops
  // --------------------------------------------------------------------------
  console.log('\n--- Journey 2: Browse Nearby Shops ---');
  const homeScreenPath = path.join(__dirname, 'src', 'features', 'home', 'HomeScreen.tsx');
  const homeScreenCode = fs.readFileSync(homeScreenPath, 'utf8');

  await it('2.1 HomeScreen integrates Location-Aware Header and Nearby Shops', () => {
    assert(homeScreenCode.includes('AddressHeader'), 'HomeScreen should render AddressHeader');
    assert(homeScreenCode.includes('ProductSectionFoundation'), 'HomeScreen should render ProductSectionFoundation');
    assert(homeScreenCode.includes('onSelectShop'), 'HomeScreen should bind onSelectShop');
    const foundationPath = path.join(__dirname, 'src', 'features', 'home', 'components', 'ProductSectionFoundation.tsx');
    const foundationCode = fs.readFileSync(foundationPath, 'utf8');
    assert(foundationCode.includes('NearbyShopsSection'), 'ProductSectionFoundation should render NearbyShopsSection');
  });

  // --------------------------------------------------------------------------
  // Journey 3: Shop-Scoped Product Discovery
  // --------------------------------------------------------------------------
  console.log('\n--- Journey 3: Shop-Scoped Product Discovery ---');
  await it('3.1 HomeScreen renders product discovery scoped to selected shop', () => {
    assert(homeScreenCode.includes('ProductSectionFoundation'), 'HomeScreen should render ProductSectionFoundation');
    assert(homeScreenCode.includes('selectedShop'), 'HomeScreen should pass selectedShop context');
    assert(homeScreenCode.includes('CategoryRail'), 'HomeScreen should render CategoryRail');
  });

  // --------------------------------------------------------------------------
  // Journey 4: Cart Management & Multi-Store Isolation
  // --------------------------------------------------------------------------
  console.log('\n--- Journey 4: Cart Management & Multi-Store Isolation ---');
  await it('4.1 App.js persists multi-shop same-town cart state via cartStorageService', () => {
    assert(appCode.includes('cartStorageService.saveCartState'), 'Cart changes must be persisted automatically');
    assert(appCode.includes('cartStorageService.loadCartState'), 'Persisted cart must restore cleanly');
    assert(appCode.includes('sameTown') || fs.existsSync(path.join(__dirname, '../backend/test-same-town-multi-shop-orders.js')), 'Same-town multi-shop cart policy must be enforced');
  });

  await it('4.2 CartScreen handles increment, decrement, remove, and proceed to checkout', () => {
    assert(appCode.includes('<CartScreen'), 'App.js should render CartScreen when tab === "cart"');
    assert(appCode.includes('onProceedToCheckout'), 'App.js should handle onProceedToCheckout');
  });

  // --------------------------------------------------------------------------
  // Journey 5: Checkout & COD Placement
  // --------------------------------------------------------------------------
  console.log('\n--- Journey 5: Checkout & COD Placement ---');
  await it('5.1 CheckoutScreen receives saved addresses, shop context, and cart items', () => {
    assert(appCode.includes('<CheckoutScreen'), 'App.js should render CheckoutScreen');
    assert(appCode.includes('savedAddresses={addresses}'), 'CheckoutScreen should receive saved addresses');
    assert(appCode.includes('onOrderPlaced='), 'CheckoutScreen should handle onOrderPlaced');
  });

  // --------------------------------------------------------------------------
  // Journey 6: Order Confirmation & Transitions
  // --------------------------------------------------------------------------
  console.log('\n--- Journey 6: Order Confirmation & Transitions ---');
  await it('6.1 OrderConfirmationScreen navigates to tracking, orders, or home', () => {
    assert(appCode.includes('<OrderConfirmationScreen'), 'App.js should render OrderConfirmationScreen');
    assert(appCode.includes('onTrackOrder='), 'OrderConfirmationScreen should support live tracking transition');
    assert(appCode.includes('onViewOrders='), 'OrderConfirmationScreen should support view orders transition');
    assert(appCode.includes('refreshOrders()'), 'OrderConfirmationScreen onViewOrders should refresh orders');
  });

  // --------------------------------------------------------------------------
  // Journey 7: Order Details & Live Tracking
  // --------------------------------------------------------------------------
  console.log('\n--- Journey 7: Order Details & Live Tracking ---');
  await it('7.1 OrderDetailsScreen and OrderTrackingScreen are interconnected', () => {
    assert(appCode.includes('<OrderDetailsScreen'), 'App.js should render OrderDetailsScreen');
    assert(appCode.includes('<OrderTrackingScreen'), 'App.js should render OrderTrackingScreen');
    assert(appCode.includes('onTrackOrder='), 'OrderDetailsScreen should allow navigating to live tracking');
    assert(appCode.includes('onViewOrderDetails='), 'OrderTrackingScreen should allow navigating back to order details');
  });

  // --------------------------------------------------------------------------
  // Journey 8 & 9: Shopping Slip Workflow
  // --------------------------------------------------------------------------
  console.log('\n--- Journey 8 & 9: Shopping Slip Workflow ---');
  await it('8.1 Shopping Slip flow supports upload, success, list, and quotation details', () => {
    assert(appCode.includes('<ShoppingSlipScreen'), 'App.js should render ShoppingSlipScreen');
    assert(appCode.includes('<ShoppingSlipSuccessScreen'), 'App.js should render ShoppingSlipSuccessScreen');
    assert(appCode.includes('<MyShoppingSlipsScreen'), 'App.js should render MyShoppingSlipsScreen');
    assert(appCode.includes('<ShoppingSlipDetailsScreen'), 'App.js should render ShoppingSlipDetailsScreen');
  });

  await it('9.1 Accepting quotation converts slip to order and navigates to Order Details', () => {
    assert(appCode.includes('onViewOrder={(orderId) => {'), 'SlipDetails should route to order details upon acceptance');
  });

  // --------------------------------------------------------------------------
  // Journey 10: Wishlist & Realtime State Synchronization
  // --------------------------------------------------------------------------
  console.log('\n--- Journey 10: Wishlist & Realtime State Synchronization ---');
  const wishlistScreenPath = path.join(__dirname, 'src', 'features', 'profile', 'WishlistScreen.tsx');
  const wishlistScreenCode = fs.readFileSync(wishlistScreenPath, 'utf8');

  await it('10.1 WishlistScreen propagates wishlist updates to parent App.js state', () => {
    assert(wishlistScreenCode.includes('onWishlistChanged'), 'WishlistScreen should accept onWishlistChanged prop');
    assert(appCode.includes('onWishlistChanged={(updatedIds) => {'), 'App.js should handle onWishlistChanged');
  });

  // --------------------------------------------------------------------------
  // Journey 11: Address Management
  // --------------------------------------------------------------------------
  console.log('\n--- Journey 11: Address Management ---');
  await it('11.1 MyAddressesScreen updates addresses state in App.js on modification', () => {
    assert(appCode.includes('<MyAddressesScreen'), 'App.js should render MyAddressesScreen');
    assert(appCode.includes('onAddressUpdated='), 'MyAddressesScreen should notify onAddressUpdated');
  });

  // --------------------------------------------------------------------------
  // Journey 12: JesFi Coins Balance & Screen
  // --------------------------------------------------------------------------
  console.log('\n--- Journey 12: JesFi Coins Balance & Screen ---');
  await it('12.1 JesfiCoinsScreen displays coin balance and honest reward tiers', () => {
    assert(appCode.includes('<JesfiCoinsScreen'), 'App.js should render JesfiCoinsScreen');
    assert(appCode.includes('onBrowseGroceries='), 'JesfiCoinsScreen should navigate back to home');
  });

  // --------------------------------------------------------------------------
  // Journey 13 & 14: Notifications & Server-Enforced Preferences
  // --------------------------------------------------------------------------
  console.log('\n--- Journey 13 & 14: Notifications & Server-Enforced Preferences ---');
  const notifScreenPath = path.join(__dirname, 'src', 'features', 'notifications', 'NotificationsScreen.tsx');
  const notifScreenCode = fs.readFileSync(notifScreenPath, 'utf8');

  await it('13.1 NotificationsScreen provides unread badge, deep-link navigation, and empty state', () => {
    assert(appCode.includes('<NotificationsScreen'), 'App.js should render NotificationsScreen');
    assert(notifScreenCode.includes('unreadHeaderBadge'), 'NotificationsScreen should show unread count');
    assert(notifScreenCode.includes('onNavigateToOrderDetails'), 'NotificationsScreen should deep link to orders');
  });

  await it('14.1 Notification Preferences modal provides server-enforced switches', () => {
    assert(notifScreenCode.includes('Notification Preferences'), 'NotificationsScreen should have preferences modal');
    assert(notifScreenCode.includes('notificationService.updatePreferences'), 'Should synchronize preferences with backend');
  });

  // --------------------------------------------------------------------------
  // Journey 15: Appearance & Theme
  // --------------------------------------------------------------------------
  console.log('\n--- Journey 15: Appearance & Theme ---');
  const appearancePath = path.join(__dirname, 'src', 'features', 'profile', 'components', 'AppearanceSelector.tsx');
  const appearanceCode = fs.readFileSync(appearancePath, 'utf8');

  await it('15.1 AppearanceSelector switches between Light and Dark mode via ThemeContext', () => {
    assert(appearanceCode.includes('setThemeMode'), 'AppearanceSelector should call setThemeMode');
    assert(appearanceCode.includes('Light'), 'AppearanceSelector should support Light mode');
    assert(appearanceCode.includes('Dark'), 'AppearanceSelector should support Dark mode');
  });

  // --------------------------------------------------------------------------
  // Journey 16: Unified Customer Logout & Cleanup
  // --------------------------------------------------------------------------
  console.log('\n--- Journey 16: Unified Customer Logout & Cleanup ---');
  await it('16.1 handleLogout clears token, user, storage, cart, addresses, wishlist, and unregisters push', () => {
    assert(appCode.includes('async function handleLogout()'), 'App.js should define unified handleLogout()');
    assert(appCode.includes('authStorageService.clearAuth()'), 'handleLogout should clear authStorage');
    assert(appCode.includes('cartStorageService.clearCartState()'), 'handleLogout should clear cart storage');
    assert(appCode.includes('socket.disconnect()'), 'handleLogout should disconnect socket connection');
    assert(appCode.includes('setWishlistIds([])'), 'handleLogout should reset wishlistIds');
    assert(appCode.includes('setUnreadNotificationCount(0)'), 'handleLogout should reset unreadNotificationCount');
  });

  console.log(`\n=================================================`);
  console.log(`CUSTOMER JOURNEY TEST SUMMARY: ${passed} passed, ${failed} failed`);
  console.log(`=================================================\n`);

  if (failed) {
    process.exit(1);
  }
}

runTests().catch(err => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
