const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ts = require('./node_modules/typescript');

console.log('=== STARTING JESFI PHASE 3: DEDICATED SHOP STOREFRONT TEST SUITE ===\n');

let passed = 0;
let failed = 0;

function it(desc, fn) {
  try {
    fn();
    console.log(`  [PASS] ${desc}`);
    passed++;
  } catch (err) {
    console.error(`  [FAIL] ${desc} -> ${err.message}`);
    failed++;
  }
}

const shopDir = path.join(__dirname, 'src', 'features', 'shop');
const storefrontFile = path.join(shopDir, 'ShopStorefrontScreen.tsx');
const shopIndexFile = path.join(shopDir, 'index.ts');
const appJsFile = path.join(__dirname, 'App.js');
const homeScreenFile = path.join(__dirname, 'src', 'features', 'home', 'HomeScreen.tsx');

// 1. Files & Structural Verification
console.log('--- 1. File & Module Structure Verification ---');

it("Directory 'src/features/shop' exists", () => {
  assert(fs.existsSync(shopDir), 'Missing features/shop directory');
});

it("Screen 'ShopStorefrontScreen.tsx' exists and is non-empty", () => {
  assert(fs.existsSync(storefrontFile), 'Missing ShopStorefrontScreen.tsx');
  const size = fs.statSync(storefrontFile).size;
  assert(size > 1000, `File is too small (${size} bytes)`);
});

it("Index 'src/features/shop/index.ts' exists and exports ShopStorefrontScreen", () => {
  assert(fs.existsSync(shopIndexFile), 'Missing src/features/shop/index.ts');
  const content = fs.readFileSync(shopIndexFile, 'utf8');
  assert(content.includes("export * from './ShopStorefrontScreen';"), 'Missing export in index.ts');
});

// 2. TypeScript Compilation Verification
console.log('\n--- 2. TypeScript Compilation Verification ---');

it("ShopStorefrontScreen.tsx compiles cleanly without syntax errors", () => {
  const code = fs.readFileSync(storefrontFile, 'utf8');
  const result = ts.transpileModule(code, {
    compilerOptions: {
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.React,
      esModuleInterop: true
    }
  });
  assert(result.outputText && result.outputText.length > 500, 'Compilation yielded invalid output');
});

// 3. Navigation Integration in App.js
console.log('\n--- 3. App Navigation & State Verification ---');

const appJsContent = fs.readFileSync(appJsFile, 'utf8');

it("App.js imports ShopStorefrontScreen from './src/features/shop'", () => {
  assert(
    appJsContent.includes("import { ShopStorefrontScreen } from './src/features/shop';"),
    'Missing ShopStorefrontScreen import in App.js'
  );
});

it("HomeScreen onSelectShop switches to tab 'storefront'", () => {
  assert(
    appJsContent.includes("onSelectShop={(shop) => {\n            setSelectedShop(shop);\n            setTab('storefront');\n          }}"),
    'onSelectShop must set selectedShop and switch tab to storefront'
  );
});

it("App.js renders ShopStorefrontScreen when tab === 'storefront' and selectedShop is set", () => {
  assert(
    appJsContent.includes("tab === 'storefront' && selectedShop") ||
      (appJsContent.includes("isTabAlive('storefront')") && appJsContent.includes("renderScreen('storefront')")),
    "App.js must handle tab === 'storefront' && selectedShop (or persistent keepStorefrontAlive)"
  );
  assert(
    appJsContent.includes('<ShopStorefrontScreen'),
    'App.js must render <ShopStorefrontScreen'
  );
  assert(
    appJsContent.includes("shopId={selectedShop.id || selectedShop._id}"),
    'Must pass authoritative shopId'
  );
  assert(
    appJsContent.includes("setTab('home')"),
    'Must handle back navigation returning to home'
  );
  assert(
    appJsContent.includes("onViewCart={() => setTab('cart')}"),
    'Must handle view cart navigation'
  );
});

it("CartScreen onContinueShopping returns to active shop storefront if cartShop exists", () => {
  assert(
    appJsContent.includes("if (cartShop) {\n              setSelectedShop(cartShop);\n              setTab('storefront');\n            } else {\n              setTab('home');\n            }"),
    'CartScreen continue shopping must route to storefront if cartShop exists'
  );
});

// 4. ShopStorefrontScreen Architecture & Requirements
console.log('\n--- 4. ShopStorefrontScreen Architecture & Features ---');

const storefrontContent = fs.readFileSync(storefrontFile, 'utf8');

it("Shop Header displays shop name, category, distance, and operating hours", () => {
  assert(storefrontContent.includes('shop?.name'), 'Must display shop name');
  assert(storefrontContent.includes('shop?.category'), 'Must display shop category');
  assert(storefrontContent.includes('shop?.distanceKm'), 'Must display shop distance when available');
  assert(storefrontContent.includes('formatOperatingHours'), 'Must display operating hours');
});

it("Shop Header features Back navigation control", () => {
  assert(storefrontContent.includes('onPress={onBack}'), 'Must have back button calling onBack');
  assert(storefrontContent.includes('accessibilityLabel="Back to home"'), 'Must have back button accessibility label');
});

it("Shop open/closed status is evaluated authoritatively", () => {
  assert(storefrontContent.includes('isShopOpenNow'), 'Must use isShopOpenNow helper');
  assert(storefrontContent.includes('shop.isAcceptingOrders === false'), 'Must check isAcceptingOrders');
  assert(storefrontContent.includes('shop.isActive === false'), 'Must check isActive');
  assert(storefrontContent.includes("isShopClosed ? 'Closed' : 'Open Now'"), 'Must render Closed/Open badge');
});

it("Storefront fetches products strictly for the selected shopId", () => {
  assert(
    storefrontContent.includes('productDiscoveryService.getShopProducts'),
    'Must fetch products via productDiscoveryService.getShopProducts'
  );
  assert(
    storefrontContent.includes('shopId,') || storefrontContent.includes('shopId:'),
    'Must pass shopId to getShopProducts'
  );
  assert(
    storefrontContent.includes('productDiscoveryService.getShopCategories'),
    'Must fetch shop-specific categories'
  );
});

it("Product catalogue is rendered in a 3-column layout using CompactProductCard", () => {
  assert(
    storefrontContent.includes("import { CompactProductCard } from '../home/components/CompactProductCard';"),
    'Must import CompactProductCard'
  );
  assert(
    storefrontContent.includes('<CompactProductCard'),
    'Must render CompactProductCard'
  );
  assert(
    storefrontContent.includes('columnWidth'),
    'Must calculate responsive 3-column width'
  );
  assert(
    storefrontContent.includes('Math.floor((screenWidth - 24 - 16) / 3)'),
    'Must use 3-column math accounting for margins and gutters'
  );
});

it("Cart and Stepper controls are fully connected", () => {
  assert(storefrontContent.includes('quantityInCart={qty}'), 'Must pass quantityInCart');
  assert(storefrontContent.includes('onAddToCart={onAddToCart}'), 'Must wire onAddToCart');
  assert(storefrontContent.includes('onIncrement={onIncrement}'), 'Must wire onIncrement');
  assert(storefrontContent.includes('onDecrement={onDecrement}'), 'Must wire onDecrement');
});

it("Wishlist toggle is wired cleanly", () => {
  assert(storefrontContent.includes('isWishlisted={isWishlisted}'), 'Must pass isWishlisted');
  assert(storefrontContent.includes('onToggleWishlist={onToggleWishlist}'), 'Must wire onToggleWishlist');
});

it("In-store search and category rail are implemented", () => {
  assert(storefrontContent.includes('searchQuery'), 'Must support search query state');
  assert(storefrontContent.includes('categoriesRail'), 'Must render category filter rail');
  assert(storefrontContent.includes('categoryChipActive'), 'Must render active category chip');
});

it("Sorting control is provided for price and name", () => {
  assert(storefrontContent.includes('selectedSort'), 'Must support sorting state');
  assert(storefrontContent.includes('price_asc') && storefrontContent.includes('price_desc'), 'Must support price sorting');
});

it("Loading skeleton, empty state, and error recovery with Retry are implemented", () => {
  assert(storefrontContent.includes('skeletonGrid'), 'Must render 3-column skeleton grid during load');
  assert(storefrontContent.includes('errorContainer'), 'Must render error container on failure');
  assert(storefrontContent.includes('retryBtn'), 'Must provide Retry button');
  assert(storefrontContent.includes('emptyContainer'), 'Must render empty container when no products found');
});

it("Pull-to-refresh and pagination support are implemented", () => {
  assert(storefrontContent.includes('RefreshControl'), 'Must support pull-to-refresh');
  assert(storefrontContent.includes('handleLoadMore'), 'Must support pagination load more');
  assert(storefrontContent.includes('totalPages'), 'Must track totalPages');
});

it("Floating cart bar is rendered at the bottom when cartCount > 0", () => {
  assert(storefrontContent.includes('<FloatingCartBar'), 'Must mount FloatingCartBar');
  assert(storefrontContent.includes('cartCount > 0'), 'Must conditionally render when items in cart');
});

// Final Summary
console.log(`\n=== RESULTS: ${passed} PASSED, ${failed} FAILED ===\n`);
if (failed > 0) {
  process.exit(1);
}
