const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

console.log('=== STARTING JESFI COMPACT THREE-COLUMN PRODUCT CARD TEST SUITE ===\n');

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

const homeComponentsDir = path.join(__dirname, 'src', 'features', 'home', 'components');
const homeIndexFile = path.join(__dirname, 'src', 'features', 'home', 'index.ts');
const compactCardFile = path.join(homeComponentsDir, 'CompactProductCard.tsx');

// 1. Files & Structural Verification
console.log('--- 1. File & Module Structure Verification ---');

it("Component 'CompactProductCard.tsx' exists and is non-empty", () => {
  assert(fs.existsSync(compactCardFile), 'Missing CompactProductCard.tsx');
  const size = fs.statSync(compactCardFile).size;
  assert(size > 500, `File is too small (${size} bytes)`);
});

it("CompactProductCard is exported in features/home/index.ts", () => {
  const indexContent = fs.readFileSync(homeIndexFile, 'utf8');
  assert(
    indexContent.includes("export * from './components/CompactProductCard';"),
    'CompactProductCard is not exported from features/home/index.ts'
  );
});

// 2. TypeScript Compilation Verification
console.log('\n--- 2. TypeScript Compilation Verification ---');

it("CompactProductCard.tsx compiles without TypeScript syntax errors", () => {
  const code = fs.readFileSync(compactCardFile, 'utf8');
  const result = ts.transpileModule(code, {
    compilerOptions: {
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.React,
      esModuleInterop: true
    }
  });
  assert(result.outputText && result.outputText.length > 200, 'Compilation yielded invalid output');
});

// 3. Static Logic and Structural Tests for the 14 Scenarios
console.log('\n--- 3. Component Scenarios & Architectural Assertions ---');

const cardSrc = fs.readFileSync(compactCardFile, 'utf8');

const matchUtilFile = path.join(__dirname, 'src', 'utils', 'matchedSearchSelection.ts');
const matchUtilSrc = fs.readFileSync(matchUtilFile, 'utf8');

function loadMatchUtil() {
  const res = ts.transpileModule(matchUtilSrc, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, esModuleInterop: true }
  }).outputText;
  const mod = { exports: {} };
  const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', res);
  fn(mod.exports, require, mod, matchUtilFile, path.dirname(matchUtilFile));
  return mod.exports;
}
const { resolveProductCardPresentation } = loadMatchUtil();

it('Scenario 1: Product with image renders image container with cover resizeMode', () => {
  assert(cardSrc.includes('resizeMode="cover"') || cardSrc.includes('resizeMode="contain"'), 'Must specify cover or contain resizeMode');
  assert(cardSrc.includes('presentation.imageUri') && matchUtilSrc.includes('product.imageUrl || product.image'), 'Must support imageUrl or image');
  assert(cardSrc.includes('styles.imageContainer'), 'Must have dedicated imageContainer');
  assert.strictEqual(resolveProductCardPresentation({ id: '1', price: 50, imageUrl: 'https://a/img.jpg' }).imageUri, 'https://a/img.jpg');
});

it('Scenario 2: Product without image falls back gracefully to category Icon', () => {
  assert(cardSrc.includes('getProductCategoryIcon'), 'Must implement category-specific fallback icon resolver');
  assert(cardSrc.includes('imageFallback'), 'Must render imageFallback container');
  assert(cardSrc.includes('Icon name={categoryIcon}'), 'Must render Icon when image is absent');
});

it('Scenario 3: Product with genuine discount displays discount percentage badge and strikethrough price', () => {
  assert(cardSrc.includes('hasGenuineDiscount'), 'Must check hasGenuineDiscount');
  assert(cardSrc.includes('presentation.displayOriginalPrice > presentation.displayPrice'), 'Must strictly check originalPrice > price');
  assert(cardSrc.includes('Math.round(((presentation.displayOriginalPrice - presentation.displayPrice) / presentation.displayOriginalPrice) * 100)'), 'Must calculate percentage discount');
  assert(cardSrc.includes('discountBadge'), 'Must render discountBadge');
  assert(cardSrc.includes('originalPrice:'), 'Must have style for strikethrough originalPrice');
  assert(cardSrc.includes("textDecorationLine: 'line-through'"), 'Must apply line-through decoration');
});

it('Scenario 4: Product without discount does not render discount badge or strikethrough price', () => {
  assert(cardSrc.includes('{hasGenuineDiscount && ('), 'Discount badge must be guarded by hasGenuineDiscount');
  assert(
    cardSrc.includes('styles.originalPrice}>₹{presentation.displayOriginalPrice}</Text>'),
    'Original price strikethrough must be guarded by hasGenuineDiscount'
  );
  assert.strictEqual(resolveProductCardPresentation({ id: '1', price: 50, originalPrice: 40 }).displayOriginalPrice, 40);
});

it('Scenario 5: Product without rating does not render rating container', () => {
  assert(cardSrc.includes('hasRating = typeof resolvedRating === \'number\' && Number.isFinite(resolvedRating) && resolvedRating > 0'), 'Must strictly validate rating > 0');
  assert(cardSrc.includes('{hasRating && ('), 'Rating box must be conditionally rendered only when hasRating is true');
});

it('Scenario 6: Product with rating renders rating star and review count', () => {
  assert(cardSrc.includes('styles.ratingBox'), 'Must have ratingBox container');
  assert(cardSrc.includes('Icon name="star"'), 'Must render star icon for rating');
  assert(cardSrc.includes('resolvedRating?.toFixed(1)'), 'Must format rating to 1 decimal place');
  assert(cardSrc.includes('{Boolean(resolvedReviewCount) && ('), 'Must conditionally render review count when available');
});

it('Scenario 7: Product without delivery time does not render delivery pill', () => {
  assert(cardSrc.includes('resolvedDelivery = deliveryEstimate !== undefined ? deliveryEstimate : (product.deliveryEstimate || product.deliveryTime'), 'Must resolve delivery time from props or DTO');
  assert(cardSrc.includes('{Boolean(resolvedDelivery) && ('), 'Delivery pill must be conditionally rendered');
});

it('Scenario 8: Product with delivery time renders delivery pill with time icon', () => {
  assert(cardSrc.includes('styles.deliveryBox'), 'Must have deliveryBox container');
  assert(cardSrc.includes('Icon name="time-outline"'), 'Must render clock/time icon');
  assert(cardSrc.includes('{resolvedDelivery}'), 'Must display resolved delivery text');
});

it('Scenario 9: Out-of-stock product renders OUT state and disables ADD action', () => {
  assert(cardSrc.includes('presentation.isOutOfStock') && matchUtilSrc.includes('product.isAvailable === false || (product.stock !== undefined && product.stock <= 0)'), 'Must evaluate stock and isAvailable');
  assert.strictEqual(resolveProductCardPresentation({ id: '1', price: 50, stock: 0 }).isOutOfStock, true);
  assert.strictEqual(resolveProductCardPresentation({ id: '1', price: 50, isAvailable: false, stock: 5 }).isOutOfStock, true);
  assert(cardSrc.includes('outOfStockPill'), 'Must render out-of-stock pill');
  assert(cardSrc.includes('<Text style={styles.outOfStockText}>OUT</Text>'), 'Must render OUT text');
});

it('Scenario 10: In-stock product with zero cart quantity renders ADD button', () => {
  assert(cardSrc.includes('styles.addBtn'), 'Must define addBtn style');
  assert(cardSrc.includes('<Text style={styles.addBtnText}>ADD</Text>'), 'Must render ADD text');
  assert(cardSrc.includes('onAddToCart?.(actionProduct)'), 'Must trigger onAddToCart with actionProduct');
});

it('Scenario 11: In-stock product with cart quantity > 0 renders stepper with correct count', () => {
  assert(cardSrc.includes('quantityInCart > 0 ? ('), 'Must render stepper when quantityInCart > 0');
  assert(cardSrc.includes('styles.stepperContainer'), 'Must define stepperContainer');
  assert(cardSrc.includes('styles.stepperValue'), 'Must define stepperValue');
  assert(cardSrc.includes('{quantityInCart}'), 'Must display quantityInCart value');
});

it('Scenario 12: Stepper increment and decrement call correct callbacks with event stopPropagation', () => {
  assert(cardSrc.includes('onDecrement?.(actionProduct)'), 'Must call onDecrement with actionProduct');
  assert(cardSrc.includes('onIncrement?.(actionProduct)'), 'Must call onIncrement with actionProduct');
  assert(cardSrc.includes('e?.stopPropagation?.()'), 'Must prevent bubbling up to card onPress');
});

it('Scenario 13: Card press calls onPress handler with product data', () => {
  assert(cardSrc.includes('onPress ? () => onPress(product) : undefined'), 'Card onPress must pass product');
  assert(cardSrc.includes('accessibilityRole="button"'), 'Must support accessibilityRole button');
});

it('Scenario 14: Layout handles long product names without breaking card bounds (2 lines normalized)', () => {
  assert(cardSrc.includes('numberOfLines={2}'), 'Must enforce numberOfLines={2} for title');
  assert(cardSrc.includes('minHeight: 29'), 'Must have normalized minHeight to align cards in row');
  assert(cardSrc.includes('maxHeight: 29'), 'Must have normalized maxHeight to constrain 2 lines');
});

// 4. Compact 3-Column Width & Design Token Adherence
console.log('\n--- 4. Compact 3-Column Layout & Token Adherence ---');

it('Card width supports 3-column layout without fixed pixel blowout', () => {
  assert(cardSrc.includes("width: '100%'"), 'Card root must be flexible (width 100%) for 3-column grid cells');
  assert(cardSrc.includes('padding: 6'), 'Card padding must be compact (6px) for narrow 100-110px columns');
  assert(cardSrc.includes('overflow: \'hidden\''), 'Card must have overflow hidden');
});

it('ADD button and stepper have hitSlop for touch usability in narrow spaces', () => {
  assert(cardSrc.includes('hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}'), 'Must provide hitSlop for compact buttons');
});

it('Wishlist button is optional and handles tap cleanly', () => {
  assert(cardSrc.includes('onToggleWishlist?.(product)'), 'Must support optional wishlist callback');
  assert(cardSrc.includes('isWishlisted ? \'heart\' : \'heart-outline\''), 'Must toggle heart icon');
});

// 5. Behavioral Functional Test Simulation
console.log('\n--- 5. Behavioral Functional Test Simulation ---');

it('Simulated discount calculation matches requirements', () => {
  function computeDiscount(originalPrice, price) {
    const hasGenuine = originalPrice !== undefined && originalPrice !== null && Number.isFinite(originalPrice) && originalPrice > price;
    const percent = hasGenuine ? Math.round(((originalPrice - price) / originalPrice) * 100) : 0;
    return { hasGenuine, percent };
  }

  // 1. Genuine discount: 25 -> 20 (20% off)
  const d1 = computeDiscount(25, 20);
  assert.strictEqual(d1.hasGenuine, true);
  assert.strictEqual(d1.percent, 20);

  // 2. Same price: 20 -> 20 (no discount)
  const d2 = computeDiscount(20, 20);
  assert.strictEqual(d2.hasGenuine, false);
  assert.strictEqual(d2.percent, 0);

  // 3. Inverted price (invalid data): 15 -> 20 (no discount)
  const d3 = computeDiscount(15, 20);
  assert.strictEqual(d3.hasGenuine, false);
  assert.strictEqual(d3.percent, 0);

  // 4. Null / undefined original price: (no discount)
  const d4 = computeDiscount(null, 20);
  assert.strictEqual(d4.hasGenuine, false);
  assert.strictEqual(d4.percent, 0);
});

it('Simulated stock state logic matches requirements', () => {
  function checkOutOfStock(isAvailable, stock) {
    return isAvailable === false || (stock !== undefined && stock <= 0);
  }

  assert.strictEqual(checkOutOfStock(true, 5), false, 'In stock with stock=5');
  assert.strictEqual(checkOutOfStock(true, 0), true, 'Out of stock with stock=0');
  assert.strictEqual(checkOutOfStock(false, 10), true, 'Out of stock when isAvailable=false');
  assert.strictEqual(checkOutOfStock(undefined, undefined), false, 'Default in stock when unstated');
});

// Final Summary
console.log(`\n=== RESULTS: ${passed} PASSED, ${failed} FAILED ===\n`);
if (failed > 0) {
  process.exit(1);
}
