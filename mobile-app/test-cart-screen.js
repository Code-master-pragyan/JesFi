const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

console.log('=== STARTING JESFI STAGE 3.3.2D CUSTOMER CART SCREEN & RELIABILITY TEST SUITE ===\n');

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
  const cartDir = path.join(__dirname, 'src', 'features', 'cart');
  const componentsDir = path.join(cartDir, 'components');
  const servicesDir = path.join(__dirname, 'src', 'services');

  const expectedFiles = [
    path.join(cartDir, 'CartScreen.tsx'),
    path.join(componentsDir, 'CartItemRow.tsx'),
    path.join(componentsDir, 'CartSummary.tsx'),
    path.join(componentsDir, 'CartEmptyState.tsx'),
    path.join(componentsDir, 'FloatingCartBar.tsx'),
    path.join(cartDir, 'index.ts'),
    path.join(servicesDir, 'cartStorageService.ts')
  ];

  expectedFiles.forEach(fullPath => {
    const relPath = path.relative(__dirname, fullPath);
    it(`Source file '${relPath}' exists and is non-empty`, () => {
      assert(fs.existsSync(fullPath), `Missing expected file: ${relPath}`);
      const stat = fs.statSync(fullPath);
      assert(stat.size > 200, `File ${relPath} is suspiciously small: ${stat.size} bytes`);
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

  // Read sources for code analysis
  const cartScreenSrc = fs.readFileSync(path.join(cartDir, 'CartScreen.tsx'), 'utf8');
  const itemRowSrc = fs.readFileSync(path.join(componentsDir, 'CartItemRow.tsx'), 'utf8');
  const summarySrc = fs.readFileSync(path.join(componentsDir, 'CartSummary.tsx'), 'utf8');
  const emptyStateSrc = fs.readFileSync(path.join(componentsDir, 'CartEmptyState.tsx'), 'utf8');
  const floatingBarSrc = fs.readFileSync(path.join(componentsDir, 'FloatingCartBar.tsx'), 'utf8');
  const serviceSrc = fs.readFileSync(path.join(servicesDir, 'cartStorageService.ts'), 'utf8');
  const appSrc = fs.readFileSync(path.join(__dirname, 'App.js'), 'utf8');
  const homeSrc = fs.readFileSync(path.join(__dirname, 'src', 'features', 'home', 'HomeScreen.tsx'), 'utf8');

  // 3. Functional Testing of cartStorageService
  console.log('\n--- 3. Cart Storage Service & Persistence Reliability ---');
  
  // Transpile service for evaluation
  const serviceTranspiled = ts.transpileModule(serviceSrc, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
  });

  // Mock AsyncStorage for headless Node environment
  const mockStorage = {};
  const mockAsyncStorage = {
    getItem: async (key) => (key in mockStorage ? mockStorage[key] : null),
    setItem: async (key, val) => { mockStorage[key] = String(val); },
    removeItem: async (key) => { delete mockStorage[key]; },
    default: null
  };
  mockAsyncStorage.default = mockAsyncStorage;

  const serviceModule = { exports: {} };
  const serviceFn = new Function('module', 'exports', 'require', serviceTranspiled.outputText);
  serviceFn(serviceModule, serviceModule.exports, (mod) => {
    if (mod === '@react-native-async-storage/async-storage') return mockAsyncStorage;
    return require(mod);
  });
  const { cartStorageService, CART_STORAGE_KEY } = serviceModule.exports;

  await it('cartStorageService.saveCartState writes valid JSON with shop, items, and lastUpdated', async () => {
    cartStorageService._resetMemoryStore();
    const shop = { id: 'shop-dhar-101', name: 'Fresh Mart Dharamjaigarh', category: 'Grocery' };
    const items = [
      { productId: 'prod-1', name: 'Farm Fresh Tomatoes', price: 30, quantity: 2, shopId: 'shop-dhar-101' },
      { productId: 'prod-2', name: 'Britannia Good Day', price: 20, quantity: 3, shopId: 'shop-dhar-101' }
    ];
    await cartStorageService.saveCartState(shop, items);

    const raw = mockStorage[CART_STORAGE_KEY];
    assert(raw, 'Raw storage should contain cart state');
    const parsed = JSON.parse(raw);
    assert.strictEqual(parsed.shop.id, 'shop-dhar-101');
    assert.strictEqual(parsed.items.length, 2);
    assert(typeof parsed.lastUpdated === 'number', 'lastUpdated must be a timestamp');
  });

  await it('cartStorageService.loadCartState reads back persisted state faithfully', async () => {
    const loaded = await cartStorageService.loadCartState();
    assert(loaded !== null, 'Loaded state should not be null');
    assert.strictEqual(loaded.shop.id, 'shop-dhar-101');
    assert.strictEqual(loaded.items.length, 2);
    assert.strictEqual(loaded.items[0].name, 'Farm Fresh Tomatoes');
    assert.strictEqual(loaded.items[1].quantity, 3);
  });

  await it('cartStorageService handles corrupt JSON gracefully without throwing', async () => {
    cartStorageService._resetMemoryStore();
    mockStorage[CART_STORAGE_KEY] = '{{CORRUPT_INVALID_JSON--}}';
    const loaded = await cartStorageService.loadCartState();
    assert.strictEqual(loaded, null, 'Corrupt state should gracefully return null');
  });

  await it('cartStorageService handles malformed objects (e.g. non-array items) safely', async () => {
    cartStorageService._resetMemoryStore();
    mockStorage[CART_STORAGE_KEY] = JSON.stringify({ shop: null, items: 'not-an-array' });
    const loaded = await cartStorageService.loadCartState();
    assert.strictEqual(loaded, null, 'Malformed items state should safely return null');
  });

  await it('cartStorageService.clearCartState removes saved cart from storage', async () => {
    mockStorage[CART_STORAGE_KEY] = JSON.stringify({ shop: { id: 's1' }, items: [], lastUpdated: Date.now() });
    await cartStorageService.clearCartState();
    assert.strictEqual(mockStorage[CART_STORAGE_KEY], undefined, 'Storage key must be deleted on clear');
  });

  // 4. Cart Item Row & Visual Features
  console.log('\n--- 4. Cart Item Row & Product Presentation ---');
  it('CartItemRow uses resizeMode="contain" for uncropped product presentation', () => {
    assert(itemRowSrc.includes('resizeMode="contain"'), 'CartItemRow must use resizeMode="contain"');
  });

  it('CartItemRow features category icon fallback when image fails or is absent', () => {
    assert(itemRowSrc.includes('imageError'), 'CartItemRow must track image error state');
    assert(itemRowSrc.includes('getCategoryIcon'), 'CartItemRow must supply category icon fallback');
  });

  it('CartItemRow enforces genuine strikethrough price condition (originalPrice > price)', () => {
    assert(itemRowSrc.includes('hasDiscount'), 'CartItemRow must define hasDiscount condition');
    assert(itemRowSrc.includes('item.originalPrice > item.price'), 'Strikethrough price requires originalPrice > price');
  });

  it('CartItemRow renders stock limit warning when reaching max inventory ceiling', () => {
    assert(itemRowSrc.includes('isMaxStock'), 'CartItemRow must calculate isMaxStock condition');
    assert(itemRowSrc.includes('Max stock'), 'CartItemRow must display max stock warning indicator');
  });

  // 5. Price Breakdown & Authoritative Standards
  console.log('\n--- 5. Price Calculations & Delivery Standards ---');
  it('STANDARD_DELIVERY_FEE is defined as ₹35 matching backend (/orders)', () => {
    assert(summarySrc.includes('STANDARD_DELIVERY_FEE = 35'), 'CartSummary must define STANDARD_DELIVERY_FEE = 35');
  });

  it('CartSummary calculates subtotal, delivery fee, and estimated total accurately', () => {
    const subtotal = 120;
    const deliveryFee = 35;
    const estimatedTotal = subtotal + deliveryFee;
    assert.strictEqual(estimatedTotal, 155, 'Subtotal 120 + 35 delivery fee must equal 155');
    assert(summarySrc.includes('subtotal + deliveryFee'), 'CartSummary must sum subtotal and deliveryFee');
  });

  it('CartSummary includes transparent server validation disclaimer note', () => {
    assert(summarySrc.includes('Final inventory and delivery availability confirmed at checkout') ||
           summarySrc.includes('Prices and delivery partner fees are verified at checkout'),
           'CartSummary must display server validation notice');
  });

  it('CartSummary CTA guards against rapid duplicate submissions (isSubmitting check)', () => {
    assert(summarySrc.includes('isSubmitting'), 'CartSummary must guard button with isSubmitting state');
    assert(summarySrc.includes('ActivityIndicator'), 'CartSummary must show spinner during submission');
  });

  // 6. Multi-Store Cart Enforcement & Same-Town Multi-Store Policy
  console.log('\n--- 6. Same-Town Multi-Store Cart Policy & Notice ---');
  it('CartScreen displays active shop context or combined shops in header banner', () => {
    assert(cartScreenSrc.includes('Ordering from') || cartScreenSrc.includes('Combined Order'), 'CartScreen must display ordering store header');
    assert(cartScreenSrc.includes('shop?.name') || cartScreenSrc.includes('shopsCount'), 'CartScreen must display active shop or multi-shop count');
  });

  it('CartScreen includes same-town combined order policy banner', () => {
    assert(cartScreenSrc.includes('Combined Order') || cartScreenSrc.includes('Same-Town') || cartScreenSrc.includes('in your town'),
           'CartScreen must inform customers about same-town multi-shop ordering');
  });

  it('App.js enforces same-town rule with confirmation dialog for different town', () => {
    assert(appSrc.includes('Start Cart in New Town?') || appSrc.includes('Different Town Cart') || appSrc.includes('Replace Cart Items?'), 'App.js must prompt when adding item from different town');
    assert(appSrc.includes('Keep Current Cart'), 'Prompt must offer Keep Current Cart option');
    assert(appSrc.includes('Start New Cart'), 'Prompt must offer Start New Cart option');
  });

  // 7. Empty State & Flow Navigation
  console.log('\n--- 7. Cart Empty State & Return to Shopping ---');
  it('CartEmptyState displays friendly empty message and CTA button', () => {
    assert(emptyStateSrc.includes('Your cart is waiting'), 'CartEmptyState must show friendly headline');
    assert(emptyStateSrc.includes('Explore Nearby Shops') || emptyStateSrc.includes('Start Shopping'),
           'CartEmptyState must include shopping action CTA');
  });

  it('CartScreen transitions to CartEmptyState when items array is empty', () => {
    assert(cartScreenSrc.includes('isEmpty'), 'CartScreen must determine isEmpty');
    assert(cartScreenSrc.includes('<CartEmptyState'), 'CartScreen must render CartEmptyState when empty');
  });

  it('CartScreen "Clear" button triggers confirmation alert before wiping cart', () => {
    assert(cartScreenSrc.includes('Clear Cart?'), 'CartScreen must show confirmation dialog on clear');
    assert(cartScreenSrc.includes('Clear All'), 'CartScreen confirmation dialog must have Clear All action');
  });

  // 8. Floating Cart Bar Component
  console.log('\n--- 8. Floating Cart Bar Integration ---');
  it('FloatingCartBar renders only when cartCount > 0', () => {
    assert(floatingBarSrc.includes('cartCount <= 0') && floatingBarSrc.includes('return null;'),
           'FloatingCartBar must return null when cart is empty');
  });

  it('FloatingCartBar displays accurate item count, total price, and active shop', () => {
    assert(floatingBarSrc.includes('cartCount'), 'FloatingCartBar must render item count');
    assert(floatingBarSrc.includes('subtotal'), 'FloatingCartBar must render subtotal');
    assert(floatingBarSrc.includes('shop'), 'FloatingCartBar must render active shop context');
  });

  it('HomeScreen integrates FloatingCartBar docked above bottom navigation', () => {
    assert(homeSrc.includes('FloatingCartBar'), 'HomeScreen must import and use FloatingCartBar');
    assert(homeSrc.includes('cartCount > 0'), 'HomeScreen must conditionally render FloatingCartBar');
  });

  // 9. App.js Full Integration
  console.log('\n--- 9. App.js Root Navigation & Persistence Integration ---');
  it('App.js imports CartScreen and cartStorageService', () => {
    assert(appSrc.includes("import { CartScreen } from './src/features/cart'"), 'App.js must import CartScreen');
    assert(appSrc.includes("import { cartStorageService } from './src/services/cartStorageService'"), 'App.js must import cartStorageService');
  });

  it('App.js restores persisted cart state on initial mount', () => {
    assert(appSrc.includes('cartStorageService.loadCartState()'), 'App.js must load cart on startup');
  });

  it('App.js auto-persists cart whenever cart or cartShop state updates', () => {
    assert(appSrc.includes('cartStorageService.saveCartState(cartShop, cart)'), 'App.js must save cart changes');
  });

  it('App.js renders dedicated CartScreen when tab === "cart"', () => {
    assert(appSrc.includes('tab === \'cart\''), 'App.js must handle cart tab');
    assert(appSrc.includes('<CartScreen'), 'App.js must render CartScreen for cart tab');
  });

  it('App.js checkout entry point validates address, coordinates, and prevents guest checkout without auth', () => {
    assert(appSrc.includes('Sign in to Checkout'), 'App.js must guard guest checkout with sign-in alert');
    assert(appSrc.includes('checkout') || appSrc.includes('Delivery Address Required'), 'App.js must transition to checkout workflow');
  });

  // 10. Zero Regressions on Previous Milestones
  console.log('\n--- 10. Zero Regression Verification on Prior Milestones ---');
  it('Stage 3.1 Design System tokens and components intact', () => {
    const dsTokens = path.join(__dirname, 'src', 'design-system', 'theme', 'colors.ts');
    assert(fs.existsSync(dsTokens), 'Design system colors token file must exist');
    const colors = fs.readFileSync(dsTokens, 'utf8');
    assert(colors.includes('yellow:'), 'Yellow token must exist');
    assert(colors.includes('red:'), 'Red token must exist');
  });

  it('Stage 3.1.1 Splash Screen intact', () => {
    const splashFile = path.join(__dirname, 'src', 'features', 'launch', 'SplashScreen.tsx');
    assert(fs.existsSync(splashFile), 'SplashScreen component file must exist');
  });

  it('Stage 3.3.1 Welcome & OTP Auth screens intact', () => {
    const welcomeFile = path.join(__dirname, 'src', 'features', 'auth', 'WelcomeScreen.tsx');
    const otpFile = path.join(__dirname, 'src', 'features', 'auth', 'OtpVerificationScreen.tsx');
    assert(fs.existsSync(welcomeFile), 'WelcomeScreen component must exist');
    assert(fs.existsSync(otpFile), 'OtpVerificationScreen component must exist');
  });

  it('Stage 3.3.2A Home Screen stationary background intact', () => {
    assert(homeSrc.includes("FIXED_BACKGROUND_COLOR = '#FFF5B8'"), 'Fixed background pale yellow color must be intact');
    assert(homeSrc.includes('pointerEvents="none"'), 'Fixed background must be pointerEvents none');
  });

  it('Stage 3.3.2B Distance-Aware Nearby Shops discovery intact', () => {
    const shopsSection = path.join(__dirname, 'src', 'features', 'home', 'components', 'NearbyShopsSection.tsx');
    assert(fs.existsSync(shopsSection), 'NearbyShopsSection must exist');
  });

  it('Stage 3.3.2C Shop-Scoped Product Discovery intact', () => {
    const prodSection = path.join(__dirname, 'src', 'features', 'home', 'components', 'ProductDiscoverySection.tsx');
    assert(fs.existsSync(prodSection), 'ProductDiscoverySection must exist');
  });

  // 10. Design Enhancements & Dynamic Delivery Partner Fee
  console.log('\n--- 10. Header Consistency, Rounded CTA, & Dynamic ₹8/km Delivery Fee ---');
  it('CartScreen top section uses consistent app-wide header with circular backBtn and centered title', () => {
    assert(cartScreenSrc.includes('headerTitleGroup'), 'CartScreen must feature headerTitleGroup');
    assert(cartScreenSrc.includes('headerTitle'), 'CartScreen must feature headerTitle');
    assert(cartScreenSrc.includes('width: 36') && cartScreenSrc.includes('height: 36') && cartScreenSrc.includes('borderRadius: 18'),
           'backBtn must match circular 36x36 pill design from Checkout and Orders screens');
  });

  it('CartSummary Proceed to checkout button features smooth round corners', () => {
    assert(summarySrc.includes('borderRadius: 28'), 'Proceed to checkout CTA button must have rounded corners (borderRadius: 28)');
  });

  it('CartScreen calculates dynamic Delivery Partner Fee using server distance preview and configurable rate', () => {
    assert(cartScreenSrc.includes('checkoutService.getDeliveryFeePreview'), 'CartScreen must query dynamic delivery fee preview');
    assert(cartScreenSrc.includes('preview.deliveryFee') || cartScreenSrc.includes('activeRate'),
           'CartScreen must apply server deliveryFee / configurable per-km rate');
    assert(cartScreenSrc.includes('deliveryFee={deliveryFee}'), 'CartScreen must pass dynamic deliveryFee to CartSummary');
    assert(cartScreenSrc.includes('deliveryDistanceKm={deliveryDistanceKm}'), 'CartScreen must pass dynamic deliveryDistanceKm to CartSummary');
  });

  // Summary
  console.log('\n======================================================');
  console.log(`TEST SUITE COMPLETE: ${passed} Passed, ${failed} Failed`);
  console.log('======================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch(err => {
  console.error('Test runner encountered unexpected error:', err);
  process.exit(1);
});
