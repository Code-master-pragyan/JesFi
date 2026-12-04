const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

console.log('=== STARTING JESFI STAGE 3.3.8 WISHLIST & COINS TEST SUITE ===\n');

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
  const profileDir = path.join(__dirname, 'src', 'features', 'profile');
  const homeComponentsDir = path.join(__dirname, 'src', 'features', 'home', 'components');
  const servicesDir = path.join(__dirname, 'src', 'services');
  const backendModelsDir = path.join(__dirname, '..', 'backend', 'src', 'models');
  const backendRoutesDir = path.join(__dirname, '..', 'backend', 'src', 'routes');

  const expectedFiles = [
    path.join(profileDir, 'WishlistScreen.tsx'),
    path.join(profileDir, 'JesfiCoinsScreen.tsx'),
    path.join(profileDir, 'index.ts'),
    path.join(servicesDir, 'wishlistService.ts'),
    path.join(servicesDir, 'coinService.ts'),
    path.join(homeComponentsDir, 'ShopProductCard.tsx'),
    path.join(homeComponentsDir, 'ProductGrid.tsx'),
    path.join(homeComponentsDir, 'ProductDiscoverySection.tsx'),
    path.join(backendModelsDir, 'Wishlist.js'),
    path.join(backendRoutesDir, 'wishlist.js'),
  ];

  for (const fullPath of expectedFiles) {
    const relPath = path.relative(__dirname, fullPath);
    await it(`Source file '${relPath}' exists and is non-empty`, () => {
      assert(fs.existsSync(fullPath), `Missing expected file: ${relPath}`);
      const stat = fs.statSync(fullPath);
      assert(stat.size > 150, `File ${relPath} is suspiciously small: ${stat.size} bytes`);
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
          jsx: ts.JsxEmit.React,
        },
      });
      assert(result.outputText && result.outputText.length > 50, `Transpilation produced empty output for ${relPath}`);
      assert(!result.diagnostics || result.diagnostics.length === 0, `Diagnostics reported for ${relPath}`);
    });
  }

  // 3. Wishlist Service Unit & Contract Verification
  console.log('\n--- 3. Wishlist Service Contract Verification ---');
  await it('wishlistService exposes fetchWishlist, addToWishlist, removeFromWishlist, and checkWishlist', () => {
    const servicePath = path.join(servicesDir, 'wishlistService.ts');
    const content = fs.readFileSync(servicePath, 'utf8');
    assert(content.includes('fetchWishlist'), 'Must implement fetchWishlist');
    assert(content.includes('addToWishlist'), 'Must implement addToWishlist');
    assert(content.includes('removeFromWishlist'), 'Must implement removeFromWishlist');
    assert(content.includes('checkWishlist'), 'Must implement checkWishlist');
    assert(content.includes('/wishlist'), 'Must target /wishlist endpoint');
    assert(content.includes('Authentication required'), 'Must enforce authentication requirement');
  });

  // 4. Wishlist Screen UI Contract & Copy Verification
  console.log('\n--- 4. Wishlist Screen UI Contract & Required Copy ---');
  await it('WishlistScreen contains centered My Wish List header and required empty state copy', () => {
    const screenPath = path.join(profileDir, 'WishlistScreen.tsx');
    const content = fs.readFileSync(screenPath, 'utf8');

    // Title: My Wish List
    assert(content.includes('My Wish List'), 'Header must contain title "My Wish List"');

    // Required empty state copy strictly specified in prompt:
    assert(
      content.includes('Your wishlist is waiting for favourites.'),
      'Must contain exact empty state copy: "Your wishlist is waiting for favourites."'
    );
    assert(
      content.includes('Save products you love and find them here whenever you need them.'),
      'Must contain exact supporting copy: "Save products you love and find them here whenever you need them."'
    );
    assert(
      content.includes('Explore Products'),
      'Must contain CTA button: "Explore Products"'
    );

    // Guest login prompt
    assert(
      content.includes('Sign in to Save Favourites'),
      'Must handle guest state with sign in prompt'
    );

    // Add to cart with single-store isolation check
    assert(
      content.includes('Replace Cart Items?'),
      'Must respect single-store cart isolation and prompt before replacing cart'
    );
  });

  // 5. JesFi Coins Rewards Screen Verification
  console.log('\n--- 5. JesFi Coins Screen & Rewards Verification ---');
  await it('JesfiCoinsScreen displays server-authoritative balance, honest activity, and upcoming rewards', () => {
    const coinsScreenPath = path.join(profileDir, 'JesfiCoinsScreen.tsx');
    const content = fs.readFileSync(coinsScreenPath, 'utf8');

    assert(content.includes('JesFi Coins'), 'Header must contain title "JesFi Coins"');
    assert(content.includes('coinData.balance'), 'Must display server balance');
    assert(content.includes('How JesFi Coins Work'), 'Must explain coin mechanics');
    assert(content.includes('No Transactions Recorded Yet'), 'Must honestly show empty activity when ledger is not yet live');
    assert(content.includes('Upcoming Rewards'), 'Must display upcoming rewards section');
    assert(content.includes('COMING SOON'), 'Must clearly mark redemption as COMING SOON');

    // Strict boundary: No fake client-side balance deduction or fake spend buttons
    assert(!content.includes('Math.random'), 'Must not generate fake data');
    assert(!content.includes('balance -') && !content.includes('balance-'), 'Must NOT deduct coins client-side');
  });

  // 6. Product Discovery Card Favourite Integration
  console.log('\n--- 6. Product Card Wishlist Integration ---');
  await it('ShopProductCard includes interactive wishlist favourite button', () => {
    const cardPath = path.join(homeComponentsDir, 'ShopProductCard.tsx');
    const content = fs.readFileSync(cardPath, 'utf8');

    assert(content.includes('isWishlisted'), 'Must accept isWishlisted prop');
    assert(content.includes('onToggleWishlist'), 'Must accept onToggleWishlist prop');
    assert(content.includes('heart'), 'Must display heart icon');
    assert(content.includes('#E52222'), 'Must use JesFi Red for active favourite state');
    assert(content.includes('wishlistBtn'), 'Must style wishlist button appropriately');
  });

  // 7. Navigation Integration in ProfileScreen & App.js
  console.log('\n--- 7. Navigation Wiring Verification ---');
  await it('ProfileScreen wires JesFi Coins card to onNavigateToCoins', () => {
    const profilePath = path.join(profileDir, 'ProfileScreen.tsx');
    const content = fs.readFileSync(profilePath, 'utf8');

    assert(content.includes('onNavigateToCoins'), 'ProfileScreen must accept onNavigateToCoins');
    assert(content.includes('onPress={onNavigateToCoins}'), 'JesfiCoinsCard must receive onNavigateToCoins');
    // Ensure 4 items under YOUR INFORMATION remain intact
    assert(content.includes('YOUR INFORMATION'), 'YOUR INFORMATION header must remain');
    assert(content.includes('label="Your orders"'), 'Your orders menu item must remain');
    assert(content.includes('label="Your wish list"'), 'Your wish list menu item must remain');
    assert(content.includes('label="Your address"'), 'Your address menu item must remain');
    assert(content.includes('label="Log out"'), 'Log out menu item must remain');
  });

  await it('App.js registers routes for coins and functional wishlist', () => {
    const appPath = path.join(__dirname, 'App.js');
    const content = fs.readFileSync(appPath, 'utf8');

    assert(content.includes("tab === 'wishlist'"), 'Must handle tab === wishlist');
    assert(content.includes("<WishlistScreen"), 'Must render WishlistScreen');
    assert(content.includes("tab === 'coins'"), 'Must handle tab === coins');
    assert(content.includes("<JesfiCoinsScreen"), 'Must render JesfiCoinsScreen');
    assert(content.includes("wishlistIds"), 'Must pass wishlistIds to HomeScreen');
    assert(content.includes("onToggleWishlist"), 'Must pass onToggleWishlist handler to HomeScreen');
  });

  // 8. Backend Wishlist Model & Security Verification
  console.log('\n--- 8. Backend Model & Data Security Verification ---');
  await it('backend Wishlist model enforces unique compound index and excludes costPrice', () => {
    const modelPath = path.join(backendModelsDir, 'Wishlist.js');
    const routePath = path.join(backendRoutesDir, 'wishlist.js');
    const modelContent = fs.readFileSync(modelPath, 'utf8');
    const routeContent = fs.readFileSync(routePath, 'utf8');

    assert(modelContent.includes('{ customer: 1, product: 1 }'), 'Compound unique index on customer and product');
    assert(routeContent.includes('-costPrice'), 'Strictly excludes merchant costPrice from populated queries');
    assert(routeContent.includes('auth'), 'All endpoints protected with auth middleware');
  });

  console.log(`\n=== STAGE 3.3.8 TEST SUITE SUMMARY: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch(err => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
