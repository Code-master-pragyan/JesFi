const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ts = require('./node_modules/typescript');

console.log('=== STARTING JESFI PHASE 5: HOME SCREEN INFINITE-SCROLL PRODUCT FEED TEST SUITE ===\n');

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
const feedFile = path.join(homeComponentsDir, 'HomeContinuousProductFeed.tsx');
const homeScreenFile = path.join(__dirname, 'src', 'features', 'home', 'HomeScreen.tsx');
const foundationFile = path.join(homeComponentsDir, 'ProductSectionFoundation.tsx');
const backendProductsFile = path.join(__dirname, '..', 'backend', 'src', 'routes', 'products.js');

// 1. Files & Structural Verification
console.log('--- 1. File & Module Structure Verification ---');

it("Component 'HomeContinuousProductFeed.tsx' exists and is non-empty", () => {
  assert(fs.existsSync(feedFile), 'Missing HomeContinuousProductFeed.tsx');
  const size = fs.statSync(feedFile).size;
  assert(size > 1000, `File is too small (${size} bytes)`);
});

it("Home index.ts exports HomeContinuousProductFeed", () => {
  const indexContent = fs.readFileSync(path.join(__dirname, 'src', 'features', 'home', 'index.ts'), 'utf8');
  assert(
    indexContent.includes("export * from './components/HomeContinuousProductFeed';"),
    'Home index.ts must export HomeContinuousProductFeed'
  );
});

// 2. TypeScript Compilation Verification
console.log('\n--- 2. TypeScript Compilation Verification ---');

const tsFiles = [feedFile, foundationFile, homeScreenFile];
tsFiles.forEach(file => {
  it(`File '${path.basename(file)}' compiles without TypeScript syntax errors`, () => {
    const code = fs.readFileSync(file, 'utf8');
    const result = ts.transpileModule(code, {
      compilerOptions: {
        target: ts.ScriptTarget.ESNext,
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.React,
        esModuleInterop: true
      }
    });
    assert(result.outputText && result.outputText.length > 100, `Compilation yielded no output for ${file}`);
  });
});

// 3. Feed Architecture & Pagination (Section 3 & 12)
console.log('\n--- 3. Infinite Scrolling & Pagination Verification ---');

const feedSrc = fs.readFileSync(feedFile, 'utf8');
const homeSrc = fs.readFileSync(homeScreenFile, 'utf8');
const foundationSrc = fs.readFileSync(foundationFile, 'utf8');

it('HomeContinuousProductFeed loads first page with limit 10 for lightweight pagination', () => {
  assert(feedSrc.includes('PAGE_SIZE = 10'), 'PAGE_SIZE must be 10 for lightweight 10-item pagination');
  assert(feedSrc.includes('limit: PAGE_SIZE'), 'Must pass PAGE_SIZE limit to productDiscoveryService');
  assert(feedSrc.includes('fetchPage(1, true, false)'), 'Must fetch page 1 initially');
});

it('Approaching end of scroll triggers loadNextPage via HomeScreen onScroll listener', () => {
  assert(homeSrc.includes('onScroll={({ nativeEvent }) => {'), 'HomeScreen must have onScroll listener');
  assert(homeSrc.includes('contentOffset.y >= contentSize.height - 350'), 'Must detect approaching within 350px of bottom');
  assert(homeSrc.includes('feedRef.current?.loadNextPage()'), 'Must call loadNextPage on feedRef');
});

it('Multiple bottom-reach events are guarded by inFlightRef against duplicate requests', () => {
  assert(feedSrc.includes('inFlightRef = useRef<boolean>(false)'), 'Must declare inFlightRef');
  assert(feedSrc.includes('if (inFlightRef.current && !isFresh)'), 'Must return early if request in flight');
  assert(feedSrc.includes('inFlightRef.current = true;'), 'Must mark inFlightRef before async call');
  assert(feedSrc.includes('inFlightRef.current = false;'), 'Must reset inFlightRef in finally block');
});

it('Duplicate products across pages are prevented using Set-based deduplication', () => {
  assert(feedSrc.includes('seenIdsRef = useRef<Set<string>>'), 'Must declare seenIdsRef set');
  assert(feedSrc.includes('seenIdsRef.current.has(key)'), 'Must check seenIdsRef before appending');
  assert(feedSrc.includes('seenIdsRef.current.add(key)'), 'Must record added keys');
});

it('Pagination stops gracefully when page >= totalPages', () => {
  assert(feedSrc.includes('if (page < totalPages)'), 'Must check page < totalPages before fetching next page');
  assert(feedSrc.includes('hasReachedEnd = page >= totalPages'), 'Must calculate hasReachedEnd');
  assert(feedSrc.includes("You've seen all products near you"), 'Must render end-of-feed indicator');
});

it('Failed pagination requests preserve existing products and provide Retry action', () => {
  assert(feedSrc.includes('failedLoadMore'), 'Must track failedLoadMore state');
  assert(feedSrc.includes('prev => [...prev, ...appended]'), 'Must append to existing items without wiping');
  assert(feedSrc.includes('Tap to Retry'), 'Must render Tap to Retry button');
  assert(feedSrc.includes('onPress={loadNextPage}'), 'Retry button must invoke loadNextPage');
});

// 4. Ordering & Nearby-Shop Logic (Section 4 & 12)
console.log('\n--- 4. Ordering & Nearby-Shop Logic ---');

const backendSrc = fs.readFileSync(backendProductsFile, 'utf8');

it('Products requested with sort distance_asc for nearest-store-first ordering', () => {
  assert(feedSrc.includes("sort: 'distance_asc'"), "Feed must request sort: 'distance_asc'");
});

it('Backend implements deterministic distance tie-breaker using product name and _id', () => {
  assert(backendSrc.includes('distA - distB'), 'Backend must sort by distance first');
  assert(
    backendSrc.includes("(a.product.name || '').localeCompare(b.product.name || '')") ||
      backendSrc.includes('a.name.localeCompare(b.name)'),
    'Must use product name as secondary tie-breaker'
  );
  assert(
    backendSrc.includes('String(a.product._id).localeCompare(String(b.product._id))') ||
      backendSrc.includes('String(a._id).localeCompare(String(b._id))'),
    'Must use product ID as tertiary tie-breaker'
  );
});

it('Separate shop listings preserved: product ID, shop ID, stock, price, distance', () => {
  assert(feedSrc.includes('feed-card-${pId}'), 'Must maintain unique card keys per product listing');
  assert(feedSrc.includes('deliveryEstimate='), 'Must display distance/delivery estimate');
  assert(feedSrc.includes('product.distanceKm'), 'Must forward distanceKm from backend');
});

// 5. Product Card & Cart Integration (Section 5 & 12)
console.log('\n--- 5. Product Card & Cart Integration ---');

it('Renders CompactProductCard in responsive 3-column layout', () => {
  assert(feedSrc.includes('<CompactProductCard'), 'Must mount CompactProductCard');
  assert(feedSrc.includes('Math.floor((screenWidth - 24 - 16) / 3)'), 'Must compute 3-column width');
  assert(feedSrc.includes('quantityInCart={qty}'), 'Must bind quantityInCart from cart state');
});

it('Cart handlers wired cleanly: onAddToCart, onIncrement, onDecrement, onToggleWishlist', () => {
  assert(feedSrc.includes('onAddToCart={onAddToCart}'), 'Must wire onAddToCart');
  assert(feedSrc.includes('onIncrement={onIncrement}'), 'Must wire onIncrement');
  assert(feedSrc.includes('onDecrement={onDecrement}'), 'Must wire onDecrement');
  assert(feedSrc.includes('onToggleWishlist={onToggleWishlist}'), 'Must wire onToggleWishlist');
});

// 6. Location & Pull-to-Refresh (Section 6, 7 & 12)
console.log('\n--- 6. Location Changes & Pull-to-Refresh ---');

it('Location or category change resets page to 1 and fetches fresh list', () => {
  assert(feedSrc.includes('[townId, coords?.lat, coords?.lng, selectedCategory]'), 'Must watch townId, coords, and selectedCategory');
  assert(feedSrc.includes('fetchPage(1, true, false)'), 'Must fetch page 1 fresh on dependency change');
  assert(feedSrc.includes('seenIdsRef.current.clear()'), 'Must clear seenIdsRef on fresh reset');
});

it('Stale async requests ignored using monotonic requestIdRef', () => {
  assert(feedSrc.includes('requestIdRef = useRef<number>(0)'), 'Must declare requestIdRef');
  assert(feedSrc.includes('currentRequestId = ++requestIdRef.current'), 'Must increment requestId per call');
  assert(feedSrc.includes('currentRequestId !== requestIdRef.current'), 'Must discard response if requestId has changed');
});

it('Pull-to-refresh triggers feedRef.current.refreshFeed()', () => {
  assert(homeSrc.includes('feedRef.current?.refreshFeed()'), 'HomeScreen pull-to-refresh must refresh feed');
  assert(feedSrc.includes('refreshFeed'), 'HomeContinuousProductFeed must expose refreshFeed');
  assert(feedSrc.includes('productDiscoveryService.clearCache()'), 'refreshFeed must clear product cache');
});

// 7. Loading, Empty, and Error States (Section 8 & 12)
console.log('\n--- 7. Loading, Empty, and Error States ---');

it('Initial loading renders 3-column skeleton placeholders', () => {
  assert(feedSrc.includes('isLoadingFirstPage'), 'Must track isLoadingFirstPage');
  assert(feedSrc.includes('skeletonGrid'), 'Must render skeletonGrid');
});

it('Loading more renders bottom ActivityIndicator without blocking feed', () => {
  assert(feedSrc.includes('isLoadingMore'), 'Must track isLoadingMore');
  assert(feedSrc.includes('paginationLoadingContainer'), 'Must render pagination loading container');
});

it('Empty state provides helpful notice and Refresh Feed action', () => {
  assert(feedSrc.includes('emptyContainer'), 'Must render emptyContainer');
  assert(feedSrc.includes('Refresh Feed'), 'Must render Refresh Feed button');
});

// 8. Integration & Regression Protection
console.log('\n--- 8. Integration & Regression Protection ---');

it('ProductSectionFoundation mounts HomeContinuousProductFeed as primary feed', () => {
  assert(foundationSrc.includes('<HomeContinuousProductFeed'), 'Must mount HomeContinuousProductFeed in ProductSectionFoundation');
  assert(foundationSrc.includes('selectedCategory={selectedCategory}'), 'Must forward selectedCategory');
  assert(foundationSrc.includes('ref={feedRef}') || foundationSrc.includes('feedRef={feedRef}'), 'Must forward feedRef');
});

it('NearbyShopsSection retained so customers can navigate to Shop Storefronts', () => {
  assert(foundationSrc.includes('<NearbyShopsSection'), 'Must retain NearbyShopsSection in ProductSectionFoundation');
});

it('HomeScreen search bar retains navigation to Standalone Search Screen', () => {
  assert(homeSrc.includes('onPress={onSearchPress}') || homeSrc.includes('onSearchPress={onSearchPress}'), 'HomeScreen must retain onSearchPress');
});

// 9. Simulation of Feed Pagination & Deduplication Logic
console.log('\n--- 9. Pagination & Deduplication Simulation ---');

it('Simulated feed logic dedupes across pages and preserves item order', () => {
  const seen = new Set();
  const feed = [];

  function appendPage(items) {
    for (const item of items) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        feed.push(item);
      }
    }
  }

  // Page 1
  appendPage([
    { id: 'p1', name: 'Atta 5kg', shopId: 'shop1', dist: 0.8 },
    { id: 'p2', name: 'Atta 5kg', shopId: 'shop2', dist: 1.2 },
    { id: 'p3', name: 'Milk 500ml', shopId: 'shop1', dist: 0.8 }
  ]);
  assert.strictEqual(feed.length, 3, 'Page 1 should have 3 items');

  // Page 2 (with a duplicate of p3 and new items p4, p5)
  appendPage([
    { id: 'p3', name: 'Milk 500ml', shopId: 'shop1', dist: 0.8 }, // duplicate!
    { id: 'p4', name: 'Bread 400g', shopId: 'shop3', dist: 1.5 },
    { id: 'p5', name: 'Eggs 6pcs', shopId: 'shop1', dist: 0.8 }
  ]);

  assert.strictEqual(feed.length, 5, 'Deduplication must drop duplicate p3 and keep total at 5');
  assert.strictEqual(feed[0].id, 'p1');
  assert.strictEqual(feed[1].id, 'p2');
  assert.strictEqual(feed[2].id, 'p3');
  assert.strictEqual(feed[3].id, 'p4');
  assert.strictEqual(feed[4].id, 'p5');
});

// Final Summary
console.log(`\n=== RESULTS: ${passed} PASSED, ${failed} FAILED ===\n`);
if (failed > 0) {
  process.exit(1);
}
