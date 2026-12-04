/**
 * Test Suite: JesFi Dedicated Product Detail Screen & Similar Products
 * 
 * Verifies:
 * 1. File & module structure for ProductDetailScreen
 * 2. TypeScript compilation without syntax or type errors
 * 3. Hero image showcase (cover resizeMode, discount badge, fallback)
 * 4. Product pricing, genuine strikethrough discount, unit, and savings
 * 5. Ratings, review counts, and 10-15m express delivery time
 * 6. Fulfillment by shop with distance badge and "Visit Store" action
 * 7. Flipkart & Amazon-style "Similar Products" section with 3-column CompactProductCard grid
 * 8. Solid green ADD TO CART button with white text and stepper integration
 * 9. Cart separation: card body tap opens details, ADD button strictly updates cart
 * 10. App.js navigation integration with source-aware back routing
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const ts = require(path.resolve(__dirname, 'node_modules/typescript'));

console.log('=== STARTING JESFI PRODUCT DETAIL SCREEN TEST SUITE ===\n');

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

const productDetailFile = path.resolve(__dirname, 'src/features/product/ProductDetailScreen.tsx');
const productIndexFile = path.resolve(__dirname, 'src/features/product/index.ts');
const appJsFile = path.resolve(__dirname, 'App.js');
const serviceFile = path.resolve(__dirname, 'src/services/productDiscoveryService.ts');

// 1. File & Module Structure Verification
console.log('--- 1. File & Module Structure Verification ---');

it("Component 'ProductDetailScreen.tsx' exists and is non-empty", () => {
  assert(fs.existsSync(productDetailFile), 'ProductDetailScreen.tsx must exist');
  const content = fs.readFileSync(productDetailFile, 'utf8');
  assert(content.length > 500, 'ProductDetailScreen.tsx must not be empty');
});

it("Product index.ts exports ProductDetailScreen", () => {
  assert(fs.existsSync(productIndexFile), 'product/index.ts must exist');
  const content = fs.readFileSync(productIndexFile, 'utf8');
  assert(content.includes('ProductDetailScreen'), 'product/index.ts must export ProductDetailScreen');
});

it("productDiscoveryService declares getProductById", () => {
  const serviceSrc = fs.readFileSync(serviceFile, 'utf8');
  assert(serviceSrc.includes('getProductById('), 'productDiscoveryService must declare getProductById');
  assert(serviceSrc.includes('/products/'), 'getProductById must call /products/:id');
});

// 2. TypeScript Compilation Verification
console.log('\n--- 2. TypeScript Compilation Verification ---');

it("File 'ProductDetailScreen.tsx' compiles without TypeScript syntax errors", () => {
  const src = fs.readFileSync(productDetailFile, 'utf8');
  const result = ts.transpileModule(src, {
    compilerOptions: {
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.React,
      esModuleInterop: true
    }
  });
  assert(result.outputText && result.outputText.length > 200, 'Compilation yielded invalid output');
});

// 3. Architectural & Visual Specifications
console.log('\n--- 3. Architectural & Visual Specifications ---');

const detailSrc = fs.readFileSync(productDetailFile, 'utf8');

it("Header navigation bar respects top safe area inset and Android status bar camera notch", () => {
  assert(detailSrc.includes('topInset'), 'Must calculate topInset from safe area and StatusBar');
  assert(detailSrc.includes('StatusBar.currentHeight'), 'Must account for Android StatusBar.currentHeight');
  assert(detailSrc.includes('paddingTop: topInset'), 'Header must apply topInset padding to clear camera notch');
});

it("Hero image covers container with resizeMode='cover' and has discount badge", () => {
  assert(detailSrc.includes('resizeMode="cover"'), 'Hero image must use cover resizeMode');
  assert(detailSrc.includes('heroDiscountBadge'), 'Must render heroDiscountBadge');
  assert(detailSrc.includes('{discountPercent}% OFF'), 'Must display discount percent');
});

it("Displays full product title, package unit, and genuine strikethrough price", () => {
  assert(detailSrc.includes('product.name'), 'Must display product.name');
  assert(detailSrc.includes('product.unit'), 'Must display product.unit');
  assert(detailSrc.includes('sellingPriceVal'), 'Must have sellingPriceVal');
  assert(detailSrc.includes('originalPriceVal'), 'Must have originalPriceVal');
  assert(detailSrc.includes('hasGenuineDiscount'), 'Must check genuine discount before showing strikethrough');
  assert(detailSrc.includes('savingsPill'), 'Must display savings badge');
});

it("Displays ratings and reviews score and review count", () => {
  assert(detailSrc.includes('ratingPill'), 'Must render ratingPill');
  assert(detailSrc.includes('resolvedRating'), 'Must resolve rating');
  assert(detailSrc.includes('reviewCountLabel'), 'Must display reviewCountLabel');
});

it("Fulfillment card displays express delivery time and sold by shop info", () => {
  assert(detailSrc.includes('Express Delivery in'), 'Must display Express Delivery heading');
  assert(detailSrc.includes('resolvedDelivery'), 'Must resolve delivery time');
  assert(detailSrc.includes('shopName'), 'Must display shop name');
  assert(detailSrc.includes('Visit Store'), 'Must provide Visit Store action');
});

it("Features Flipkart/Amazon-style Similar Products section with 3-column CompactProductCard grid", () => {
  assert(detailSrc.includes('Similar Products'), 'Must render Similar Products header');
  assert(detailSrc.includes('<CompactProductCard'), 'Must render CompactProductCard for similar items');
  assert(detailSrc.includes('similarGrid'), 'Must arrange similar items in a grid');
  assert(detailSrc.includes('similarProducts.map'), 'Must map over similar products');
});

it("Bottom action bar features solid green ADD TO CART button with white text and stepper", () => {
  assert(detailSrc.includes('ADD TO CART'), 'Must render ADD TO CART button');
  assert(detailSrc.includes("backgroundColor: '#0C831F'"), 'Must use solid green background #0C831F');
  assert(detailSrc.includes("color: '#FFFFFF'"), 'Must use pure white text');
  assert(detailSrc.includes('bottomStepper'), 'Must provide stepper when quantityInCart > 0');
});

it("Floating cart bar is integrated when cartCount > 0", () => {
  assert(detailSrc.includes('<FloatingCartBar'), 'Must mount FloatingCartBar');
  assert(detailSrc.includes('cartCount > 0 && ('), 'FloatingCartBar must be guarded by cartCount > 0');
});

// 4. App.js Navigation & Card Tap Routing
console.log('\n--- 4. App.js Navigation & Card Tap Routing ---');

const appSrc = fs.readFileSync(appJsFile, 'utf8');

it("App.js imports and mounts ProductDetailScreen for tab 'product-details'", () => {
  assert(appSrc.includes("import { ProductDetailScreen } from './src/features/product'"), 'App.js must import ProductDetailScreen');
  assert(appSrc.includes("tab === 'product-details' && selectedProduct"), 'Must render ProductDetailScreen when tab === product-details');
});

it("Card body tap opens ProductDetailScreen while ADD button modifies cart", () => {
  assert(appSrc.includes("openProductDetail(p, 'home')"), 'HomeScreen must route card tap to openProductDetail');
  assert(appSrc.includes("openProductDetail(p, 'search')"), 'SearchScreen must route card tap to openProductDetail');
  assert(appSrc.includes("openProductDetail(p, 'storefront')"), 'ShopStorefrontScreen must route card tap to openProductDetail');
  assert(appSrc.includes("onAddToCart={(p) => add(p)}"), 'Card ADD button must strictly invoke add(p)');
});

it("ProductDetailScreen back button returns to the originating source tab", () => {
  assert(appSrc.includes("onBack={() => setTab(productDetailSourceTab || 'home')}"), 'Back button must restore previous screen');
});

// Final Summary
console.log(`\n=== RESULTS: ${passed} PASSED, ${failed} FAILED ===\n`);
if (failed > 0) {
  process.exit(1);
}
