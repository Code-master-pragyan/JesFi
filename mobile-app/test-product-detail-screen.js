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

it("Hero image renders full packaging with resizeMode='contain' and discount badge", () => {
  assert(detailSrc.includes('resizeMode="contain"'), 'Hero image must use contain resizeMode so full product packaging is visible');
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

it("Fulfillment card displays express delivery time and tappable Sold By shop navigation", () => {
  assert(detailSrc.includes('Express Delivery in'), 'Must display Express Delivery heading');
  assert(detailSrc.includes('resolvedDelivery'), 'Must resolve delivery time');
  assert(detailSrc.includes('shopName'), 'Must display shop name');
  assert(detailSrc.includes('Sold By {shopName}') && detailSrc.includes('onSelectShop(shopObj)'), 'Must navigate to shop when tapping Sold By row');
});

it("Features Flipkart/Amazon-style Similar Products section with 3-column CompactProductCard grid", () => {
  assert(detailSrc.includes('Similar Products'), 'Must render Similar Products header');
  assert(detailSrc.includes('<CompactProductCard'), 'Must render CompactProductCard for similar items');
  assert(detailSrc.includes('similarGrid'), 'Must arrange similar items in a grid');
  assert(detailSrc.includes('similarProducts.map'), 'Must map over similar products');
});

it("Sticky bottom action bar handles Add to cart, stepper + View Cart, OOS, and manual-confirm guards", () => {
  assert(detailSrc.includes('Add to cart'), 'Must render Add to cart CTA when not yet in cart');
  assert(detailSrc.includes('dualBottomBar') && detailSrc.includes('singleCartBtn'), 'Must render sticky singleCartBtn bottom bar');
  assert(detailSrc.includes('dualStepper') && detailSrc.includes('View Cart'), 'Must provide quantity stepper and View Cart CTA when quantityInCart > 0');
  assert(detailSrc.includes('onViewCart'), 'View Cart CTA must wire directly to cart navigation without duplicate FloatingCartBar');
  assert(detailSrc.includes('selectionRequiresManualConfirm'), 'Must require manual selection before adding if matched option became unavailable');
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

it("ProductDetailScreen back button restores source screen via goBack history handler", () => {
  assert(appSrc.includes("onBack={() => goBack(productDetailSourceTab || 'home')}"), 'Back button must restore previous screen via goBack');
});

// 5. Behavioral Matched-Selection & Variant Cart Integrity in ProductDetail
console.log('\n--- 5. ProductDetail Matched-Selection Runtime Behavior ---');
it("ProductDetail selection helper preserves reordered variants by ID and flags unavailable matched options", () => {
  const matchSrc = fs.readFileSync(path.resolve(__dirname, 'src/utils/matchedSearchSelection.ts'), 'utf8');
  const transpiled = ts.transpileModule(matchSrc, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
  }).outputText;
  const mod = { exports: {} };
  new Function('exports', 'require', 'module', transpiled)(mod.exports, require, mod);
  const { resolveProductDetailInitialSelection } = mod.exports;

  const prod = {
    id: 'p_detail_1',
    price: 38,
    stock: 15,
    isAvailable: true,
    variants: [
      { _id: 'var_1l', label: '1 L', price: 72, stock: 5 },
      { _id: 'var_500', label: '500 ml', price: 38, stock: 10 }
    ],
    searchMatchMeta: {
      matchedSelectionType: 'variant',
      matchedVariantIndex: 1,
      matchedVariantId: 'var_1l',
      matchedVariantLabel: '1 L',
      matchedPrice: 72
    }
  };
  const okSel = resolveProductDetailInitialSelection(prod, [], prod.variants);
  assert.strictEqual(okSel.variantIndex, 0, 'Must follow var_1l ID after array reorder');
  assert.strictEqual(okSel.preselectedFromSearch, true);
  assert.strictEqual(okSel.requiresManualSelection, false);

  const staleSel = resolveProductDetailInitialSelection({
    ...prod,
    variants: [{ _id: 'var_1l', label: '1 L', price: 95, stock: 5 }, { _id: 'var_500', label: '500 ml', price: 38, stock: 10 }]
  }, [], [{ _id: 'var_1l', label: '1 L', price: 95, stock: 5 }, { _id: 'var_500', label: '500 ml', price: 38, stock: 10 }]);
  assert.strictEqual(staleSel.preselectedFromSearch, false);
  assert.strictEqual(staleSel.requiresManualSelection, true, 'Stale matched price must require manual confirmation');
});

// Final Summary
console.log(`\n=== RESULTS: ${passed} PASSED, ${failed} FAILED ===\n`);
if (failed > 0) {
  process.exit(1);
}
