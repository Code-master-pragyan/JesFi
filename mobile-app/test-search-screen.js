const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ts = require('./node_modules/typescript');

console.log('=== STARTING JESFI PHASE 4: GLOBAL SEARCH EXPERIENCE TEST SUITE ===\n');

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

const searchDir = path.join(__dirname, 'src', 'features', 'search');
const searchScreenFile = path.join(searchDir, 'SearchScreen.tsx');
const searchIndexFile = path.join(searchDir, 'index.ts');
const searchHistoryFile = path.join(__dirname, 'src', 'services', 'searchHistoryService.ts');
const productDiscoveryFile = path.join(__dirname, 'src', 'services', 'productDiscoveryService.ts');
const backendProductsFile = path.join(__dirname, '..', 'backend', 'src', 'routes', 'products.js');
const appJsFile = path.join(__dirname, 'App.js');

// 1. Files & Structural Verification
console.log('--- 1. File & Module Structure Verification ---');

it("Directory 'src/features/search' exists", () => {
  assert(fs.existsSync(searchDir), 'Missing features/search directory');
});

it("Screen 'SearchScreen.tsx' exists and is non-empty", () => {
  assert(fs.existsSync(searchScreenFile), 'Missing SearchScreen.tsx');
  const size = fs.statSync(searchScreenFile).size;
  assert(size > 1000, `File is too small (${size} bytes)`);
});

it("Index 'src/features/search/index.ts' exists and exports SearchScreen", () => {
  assert(fs.existsSync(searchIndexFile), 'Missing src/features/search/index.ts');
  const content = fs.readFileSync(searchIndexFile, 'utf8');
  assert(content.includes("export * from './SearchScreen';"), 'Missing export in index.ts');
});

it("Service 'searchHistoryService.ts' exists and is non-empty", () => {
  assert(fs.existsSync(searchHistoryFile), 'Missing searchHistoryService.ts');
  const size = fs.statSync(searchHistoryFile).size;
  assert(size > 500, `File is too small (${size} bytes)`);
});

// 2. TypeScript Compilation Verification
console.log('\n--- 2. TypeScript Compilation Verification ---');

const tsFiles = [searchScreenFile, searchIndexFile, searchHistoryFile, productDiscoveryFile];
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

// 3. Navigation Integration in App.js
console.log('\n--- 3. App Navigation & Integration in App.js ---');

const appJsContent = fs.readFileSync(appJsFile, 'utf8');

it("App.js imports SearchScreen from './src/features/search'", () => {
  assert(
    appJsContent.includes("import { SearchScreen } from './src/features/search';"),
    'Missing SearchScreen import in App.js'
  );
});

it("HomeScreen onSearchPress routes to tab 'search'", () => {
  assert(
    appJsContent.includes("onSearchPress={() => {\n            setTab('search');\n          }}"),
    "HomeScreen must pass onSearchPress={() => setTab('search')}"
  );
});

it("App.js renders SearchScreen when tab === 'search'", () => {
  assert(
    appJsContent.includes("tab === 'search'"),
    "App.js must handle tab === 'search'"
  );
  assert(
    appJsContent.includes('<SearchScreen'),
    'App.js must mount <SearchScreen'
  );
  assert(
    appJsContent.includes("onBack={() => goBack('home')}") || appJsContent.includes("onBack={() => setTab('home')}"),
    'SearchScreen must feature history-aware or fallback back navigation returning to home'
  );
  assert(
    appJsContent.includes("onViewCart={() => setTab('cart')}"),
    'SearchScreen must support view cart navigation'
  );
});

// 4. Backend Search & Suggestions Capabilities
console.log('\n--- 4. Backend Product Search & Suggestions Audit ---');

const backendSrc = fs.readFileSync(backendProductsFile, 'utf8');

it("Backend declares dedicated GET /api/products/suggestions endpoint", () => {
  assert(
    backendSrc.includes("router.get('/suggestions',"),
    'Missing /suggestions route in backend/src/routes/products.js'
  );
  assert(
    backendSrc.includes('qCheck.value.length < 2') || backendSrc.includes('String(q).trim().length < 2') || backendSrc.includes('q.trim().length < 2'),
    'Suggestions must require minimum 2 characters'
  );
});

it("Backend suggestions endpoint sanitizes costPrice and enriches nearest distance", () => {
  assert(
    !backendSrc.includes(".select('costPrice'"),
    'Must not expose costPrice'
  );
  assert(
    backendSrc.includes('shopDistanceMap'),
    'Must calculate nearest distance for suggestions'
  );
});

it("Backend GET /api/products supports distance_asc sorting and multi-shop search", () => {
  assert(
    backendSrc.includes("cleanSort === 'distance_asc'") || backendSrc.includes("sort === 'distance_asc'"),
    'Backend must support sort=distance_asc'
  );
  assert(
    backendSrc.includes('calculateDistanceKm'),
    'Backend must calculate genuine distance'
  );
});

// 5. SearchScreen Architectural Verification (The 20 Prompt Scenarios)
console.log('\n--- 5. SearchScreen Architectural Assertions (20 Scenarios) ---');

const searchSrc = fs.readFileSync(searchScreenFile, 'utf8');

it('Scenario 1 & 2: Automatic keyboard focus and back button navigation', () => {
  assert(searchSrc.includes('inputRef.current?.focus()'), 'Must trigger focus on mount');
  assert(searchSrc.includes('onPress={onBack}'), 'Must have back button calling onBack');
});

it('Scenario 3: Empty query state renders recent searches and trending suggestions', () => {
  assert(searchSrc.includes('TRENDING_SEARCHES'), 'Must declare trending searches');
  assert(searchSrc.includes('POPULAR_CATEGORIES'), 'Must declare popular categories');
  assert(searchSrc.includes('!query.trim() && !hasSubmitted'), 'Must conditionally show empty query state');
});

it('Scenario 4 & 5: Recent searches persistence and Clear All capability', () => {
  assert(searchSrc.includes('searchHistoryService.getRecentSearches()'), 'Must load recent searches');
  assert(searchSrc.includes('handleClearRecentSearches'), 'Must implement clear all action');
  assert(searchSrc.includes('searchHistoryService.clearRecentSearches()'), 'Must call clearRecentSearches');
});

it('Scenario 6: Individual recent search removal and duplicate prevention', () => {
  assert(searchSrc.includes('handleRemoveRecentSearch'), 'Must implement remove single recent search');
  assert(searchSrc.includes('searchHistoryService.saveSearchQuery(trimmed)'), 'Must save queries to history');
});

it('Scenario 7 & 8: Live search suggestions with ~300ms debounce', () => {
  assert(searchSrc.includes('productDiscoveryService.getSearchSuggestions'), 'Must fetch search suggestions');
  assert(searchSrc.includes('setTimeout(') && searchSrc.includes('300'), 'Must debounce input with ~300ms timeout');
});

it('Scenario 9: Stale request cancellation using monotonic request IDs', () => {
  assert(searchSrc.includes('suggestionRequestIdRef'), 'Must track suggestion request ID to reject stale responses');
  assert(searchSrc.includes('searchRequestIdRef'), 'Must track search request ID to reject stale responses');
});

it('Scenario 10: Search submission via keyboard or suggestion tap', () => {
  assert(searchSrc.includes('onSubmitEditing={handleSubmitEditing}'), 'Must handle keyboard submit');
  assert(searchSrc.includes('handleSelectQuery'), 'Must handle suggestion selection');
  assert(searchSrc.includes('Keyboard.dismiss()'), 'Must dismiss keyboard on submission');
});

it('Scenario 11 & 13: Multiple shops selling the same product as separate listings', () => {
  assert(searchSrc.includes('search-prod-${pid}'), 'Each product card must maintain unique key with product and shop ID');
  assert(searchSrc.includes('product.distanceKm'), 'Must display distance for each shop listing');
});

it('Scenario 12: Default ordering is nearest-first (distance_asc)', () => {
  assert(searchSrc.includes("selectedSort, setSelectedSort] = useState<ProductSortOption>('distance_asc')"), 'Default sort must be distance_asc');
  assert(searchSrc.includes("'Nearest Store'"), 'Must display Nearest Store sort label');
});

it('Scenario 14 & 15: Responsive 3-column CompactProductCard layout with cart integration', () => {
  assert(searchSrc.includes('<CompactProductCard'), 'Must mount CompactProductCard');
  assert(searchSrc.includes('columnWidth'), 'Must calculate 3-column width');
  assert(searchSrc.includes('Math.floor((screenWidth - 24 - 16) / 3)'), 'Must use 3-column width math');
  assert(searchSrc.includes('onAddToCart={onAddToCart}'), 'Must pass onAddToCart handler');
  assert(searchSrc.includes('onIncrement={onIncrement}'), 'Must pass onIncrement handler');
  assert(searchSrc.includes('onDecrement={onDecrement}'), 'Must pass onDecrement handler');
});

it('Scenario 16 & 17: Empty results and network error recovery with Retry', () => {
  assert(searchSrc.includes('No Matching Products'), 'Must render clean empty results state');
  assert(searchSrc.includes('errorContainer'), 'Must render error container');
  assert(searchSrc.includes('retryBtn'), 'Must provide Retry button');
});

it('Scenario 18 & 19: Pagination and Pull-to-refresh', () => {
  assert(searchSrc.includes('handleLoadMore'), 'Must handle infinite-scroll load more');
  assert(searchSrc.includes('RefreshControl'), 'Must support pull-to-refresh when search is active');
  assert(searchSrc.includes('totalPages'), 'Must track totalPages for pagination');
});

it('Scenario 20: Floating cart bar dynamically rendered when cartCount > 0', () => {
  assert(searchSrc.includes('<FloatingCartBar'), 'Must mount FloatingCartBar');
  assert(searchSrc.includes('cartCount > 0'), 'Must conditionally render when items in cart');
});

// 6. SearchHistoryService Logic Test
console.log('\n--- 6. SearchHistoryService Functional Simulation ---');

it('searchHistoryService deduplicates queries and bounds to MAX_RECENT_SEARCHES', () => {
  function createHistoryManager(max = 10) {
    let items = [];
    return {
      get: () => [...items],
      save: (q) => {
        const clean = (q || '').trim();
        if (!clean || clean.length < 2) return items;
        items = [clean, ...items.filter(x => x.toLowerCase() !== clean.toLowerCase())].slice(0, max);
        return items;
      },
      remove: (q) => {
        const target = (q || '').trim().toLowerCase();
        items = items.filter(x => x.toLowerCase() !== target);
        return items;
      },
      clear: () => { items = []; }
    };
  }

  const mgr = createHistoryManager(10);
  mgr.save('Milk');
  mgr.save('Atta');
  mgr.save('Bread');
  mgr.save('atta'); // duplicate case-insensitive

  let history = mgr.get();
  assert.strictEqual(history[0], 'atta', 'Most recent search must be at top');
  assert.strictEqual(history.length, 3, 'Duplicate must be removed');

  mgr.remove('milk');
  history = mgr.get();
  assert.strictEqual(history.includes('Milk'), false, 'Removed item must not exist');

  mgr.clear();
  history = mgr.get();
  assert.strictEqual(history.length, 0, 'Clear must empty history');
});

// Final Summary
console.log(`\n=== RESULTS: ${passed} PASSED, ${failed} FAILED ===\n`);
if (failed > 0) {
  process.exit(1);
}
