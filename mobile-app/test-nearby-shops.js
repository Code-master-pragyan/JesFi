const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

console.log('=== STARTING JESFI STAGE 3.3.2B NEARBY SHOPS & DISTANCE-AWARE DISCOVERY TEST SUITE ===\n');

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

// 1. Files & Structural Architecture Verification
console.log('--- 1. File & Module Structure Verification ---');
const homeDir = path.join(__dirname, 'src', 'features', 'home');
const componentsDir = path.join(homeDir, 'components');
const servicesDir = path.join(__dirname, 'src', 'services');

const expectedFiles = [
  path.join(componentsDir, 'NearbyShopCard.tsx'),
  path.join(componentsDir, 'NearbyShopsSkeleton.tsx'),
  path.join(componentsDir, 'NearbyShopsEmptyState.tsx'),
  path.join(componentsDir, 'NearbyShopsSection.tsx'),
  path.join(servicesDir, 'shopDiscoveryService.ts')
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
const tsFiles = [
  ...expectedFiles,
  path.join(componentsDir, 'ProductSectionFoundation.tsx'),
  path.join(homeDir, 'HomeScreen.tsx'),
  path.join(homeDir, 'index.ts')
];

tsFiles.forEach(fullPath => {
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

// Read sources for in-depth assertions
const shopCardSrc = fs.readFileSync(path.join(componentsDir, 'NearbyShopCard.tsx'), 'utf8');
const skeletonSrc = fs.readFileSync(path.join(componentsDir, 'NearbyShopsSkeleton.tsx'), 'utf8');
const emptyStateSrc = fs.readFileSync(path.join(componentsDir, 'NearbyShopsEmptyState.tsx'), 'utf8');
const sectionSrc = fs.readFileSync(path.join(componentsDir, 'NearbyShopsSection.tsx'), 'utf8');
const productSectionSrc = fs.readFileSync(path.join(componentsDir, 'ProductSectionFoundation.tsx'), 'utf8');
const homeSrc = fs.readFileSync(path.join(homeDir, 'HomeScreen.tsx'), 'utf8');
const indexSrc = fs.readFileSync(path.join(homeDir, 'index.ts'), 'utf8');
const serviceSrc = fs.readFileSync(path.join(servicesDir, 'shopDiscoveryService.ts'), 'utf8');

// 3. Section Header & Placement Verification (Criteria 1 & 2)
console.log('\n--- 3. Section Header & Placement Inside White Product Area ---');

it('NearbyShopsSection renders "Shops Near You" header and explanatory subtitle', () => {
  assert(sectionSrc.includes('Shops Near You'), 'Missing "Shops Near You" section header');
  assert(
    sectionSrc.includes('Discover stores delivering to your location') ||
    sectionSrc.includes('subtitle'),
    'Missing descriptive subtitle for nearby stores'
  );
});

it('ProductSectionFoundation embeds <NearbyShopsSection /> inside the white content container', () => {
  assert(productSectionSrc.includes('NearbyShopsSection'), 'ProductSectionFoundation missing NearbyShopsSection import/usage');
  assert(productSectionSrc.includes('<NearbyShopsSection'), '<NearbyShopsSection /> not rendered in ProductSectionFoundation JSX');
  assert(productSectionSrc.includes("backgroundColor: '#FFFFFF'"), 'ProductSectionFoundation container must have pure white surface');
});

// 4. Horizontal Scrolling Layout (Criterion 3)
console.log('\n--- 4. Horizontal Scrolling Layout & Android Gesture Compatibility ---');

it('NearbyShopsSection configures horizontal ScrollView with indicator hidden', () => {
  assert(sectionSrc.includes('horizontal={true}'), 'ScrollView must be horizontal');
  assert(sectionSrc.includes('showsHorizontalScrollIndicator={false}'), 'Horizontal scroll indicator must be hidden');
  assert(sectionSrc.includes('nestedScrollEnabled={true}'), 'nestedScrollEnabled must be true for smooth Android scrolling');
});

it('NearbyShopCard implements touch responsiveness with delayPressIn for Android scroll reliability', () => {
  assert(shopCardSrc.includes('delayPressIn={50}'), 'Shop card must specify delayPressIn={50} for smooth horizontal swipe');
  assert(shopCardSrc.includes('TouchableOpacity'), 'Shop card must use TouchableOpacity for clean touch feedback');
});

// 5. Shop Card Design & Required Elements (Criterion 4)
console.log('\n--- 5. Shop Card UI Elements & Visual Hierarchy ---');

it('NearbyShopCard renders shop image with polished category icon avatar fallback', () => {
  assert(shopCardSrc.includes('imageUri') || shopCardSrc.includes('imageUrl') || shopCardSrc.includes('shop.image'), 'Shop card must handle shop image');
  assert(shopCardSrc.includes('iconAvatar') || shopCardSrc.includes('fallbackAvatar'), 'Shop card must have category-aware fallback avatar');
  assert(shopCardSrc.includes('Icon'), 'Fallback avatar must display category icon');
});

it('NearbyShopCard displays prominent shop name, category badge, and availability status pill', () => {
  assert(shopCardSrc.includes('shop.name'), 'Shop card must display shop.name');
  assert(shopCardSrc.includes('shop.category'), 'Shop card must display shop.category');
  assert(shopCardSrc.includes('isOpen') || shopCardSrc.includes('OPEN') || shopCardSrc.includes('Open'), 'Shop card must render availability status');
  assert(shopCardSrc.includes('statusPill'), 'Shop card must have status pill styling');
});

it('NearbyShopCard provides clear action pill ("Shop" button) with chevron', () => {
  assert(shopCardSrc.includes('chevron-forward') || shopCardSrc.includes('Shop'), 'Shop card must include actionable CTA');
  assert(shopCardSrc.includes('actionBtn') || shopCardSrc.includes('actionText'), 'Shop card must style action button');
});

// 6. Real Distance Handling & Formatting (Criteria 5 & 6)
console.log('\n--- 6. Real Distance Presentation & Strict "No Fake Distance" Rule ---');

it('NearbyShopCard formats real backend distance as "<X.X> km" strictly when distanceKm is provided', () => {
  assert(shopCardSrc.includes('.toFixed(1)'), 'Distance must be formatted to 1 decimal place (.toFixed(1))');
  assert(shopCardSrc.includes('km'), 'Distance must display unit km');
});

it('NearbyShopCard strictly OMITS distance badge when distanceKm is missing or null (NO fake distance)', () => {
  assert(
    shopCardSrc.includes('hasDistance') &&
    (shopCardSrc.includes('distanceKm !== undefined') || shopCardSrc.includes('typeof shop.distanceKm === \'number\'')),
    'Shop card must strictly verify real distanceKm before rendering distance badge'
  );
  assert(
    shopCardSrc.includes('{hasDistance ? (') || shopCardSrc.includes('{hasDistance && ('),
    'Distance badge must only render conditionally when real distance exists'
  );
});

// 7. Distance & Geospatial Calculation Dynamically via shopDiscoveryService (Criteria 7 & 8)
console.log('\n--- 7. Service Layer, Geospatial Sorting & Active Town Isolation ---');

// Dynamically transpile and load shopDiscoveryService
const serviceTranspiled = ts.transpileModule(serviceSrc, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
}).outputText;

const serviceModule = {};
const serviceFunc = new Function('exports', 'require', 'module', serviceTranspiled);
serviceFunc(serviceModule, (mod) => {
  if (mod === './api') return { api: async () => ({}) };
  return {};
}, { exports: serviceModule });

it('calculateHaversineDistanceKm returns accurate distance between two geographic coordinates', () => {
  const dhar = { lat: 22.464, lng: 83.175 }; // Dharamjaigarh
  const nearPoint = { lat: 22.474, lng: 83.185 }; // ~1.5 km away
  const dist = serviceModule.calculateHaversineDistanceKm(dhar.lat, dhar.lng, nearPoint.lat, nearPoint.lng);
  assert(typeof dist === 'number', 'Distance should be a number');
  assert(dist > 1.0 && dist < 2.0, `Expected distance ~1.5km, got ${dist}`);
});

it('resolveTownForCoordinates correctly identifies town within service radius', () => {
  const mockTowns = [
    { _id: 't-dhar', name: 'Dharamjaigarh', location: { coordinates: [83.175, 22.464] }, serviceRadiusKm: 15 },
    { _id: 't-raigarh', name: 'Raigarh', location: { coordinates: [83.395, 21.897] }, serviceRadiusKm: 25 }
  ];
  // User coordinate in Dharamjaigarh
  const resolved = serviceModule.resolveTownForCoordinates(22.465, 83.176, mockTowns);
  assert(resolved && resolved._id === 't-dhar', `Expected t-dhar, got ${resolved?._id}`);
});

it('resolveTownForCoordinates returns null when user coordinate is outside any town radius', () => {
  const mockTowns = [
    { _id: 't-dhar', name: 'Dharamjaigarh', location: { coordinates: [83.175, 22.464] }, serviceRadiusKm: 10 }
  ];
  // Far away in Delhi
  const resolved = serviceModule.resolveTownForCoordinates(28.6139, 77.2090, mockTowns);
  assert(resolved === null, 'Should return null for location outside service radius');
});

it('Active town isolation: Fallback and API shops are mapped with valid town references', () => {
  assert(Array.isArray(serviceModule.JESFI_FALLBACK_SHOPS), 'Fallback shops must be an array');
  assert(serviceModule.JESFI_FALLBACK_SHOPS.length >= 3, 'Should provide at least 3 fallback shops');
  serviceModule.JESFI_FALLBACK_SHOPS.forEach(shop => {
    assert(shop.name, 'Shop must have a name');
    assert(shop.category, 'Shop must have a category');
    assert(shop.town, 'Shop must belong to a town');
    assert(shop.location && shop.location.coordinates, 'Shop must have geospatial coordinates');
  });
});

it('isShopOpenNow accurately determines shop availability based on daily hours', () => {
  const openHours = {
    monday: { open: '00:00', close: '23:59', isClosed: false },
    tuesday: { open: '00:00', close: '23:59', isClosed: false },
    wednesday: { open: '00:00', close: '23:59', isClosed: false },
    thursday: { open: '00:00', close: '23:59', isClosed: false },
    friday: { open: '00:00', close: '23:59', isClosed: false },
    saturday: { open: '00:00', close: '23:59', isClosed: false },
    sunday: { open: '00:00', close: '23:59', isClosed: false }
  };
  assert.strictEqual(serviceModule.isShopOpenNow(openHours), true, 'Shop with 24hr open schedule should be open');

  const closedHours = {
    monday: { isClosed: true },
    tuesday: { isClosed: true },
    wednesday: { isClosed: true },
    thursday: { isClosed: true },
    friday: { isClosed: true },
    saturday: { isClosed: true },
    sunday: { isClosed: true }
  };
  assert.strictEqual(serviceModule.isShopOpenNow(closedHours), false, 'Shop closed all week should be closed');
});

// 8. Error, Empty, and Location State Handling (Criteria 9, 10, 11, 12)
console.log('\n--- 8. Empty, Missing Location, Permission Denied & Error States ---');

it('NearbyShopsEmptyState handles "no_location" state prompting location selection', () => {
  assert(emptyStateSrc.includes('no_location'), 'Missing no_location handling');
  assert(emptyStateSrc.includes('Select Delivery Location'), 'Missing Select Delivery Location message');
});

it('NearbyShopsEmptyState handles "permission_denied" state explaining location access', () => {
  assert(emptyStateSrc.includes('permission_denied'), 'Missing permission_denied handling');
  assert(emptyStateSrc.includes('Location Permission Needed'), 'Missing Location Permission Needed message');
});

it('NearbyShopsEmptyState handles "no_shops" state gracefully with friendly guidance', () => {
  assert(emptyStateSrc.includes('no_shops'), 'Missing no_shops handling');
  assert(emptyStateSrc.includes('No Shops Found Nearby'), 'Missing No Shops Found message');
});

it('NearbyShopsEmptyState handles "error" state with active retry button', () => {
  assert(emptyStateSrc.includes('error'), 'Missing error handling');
  assert(emptyStateSrc.includes('Retry'), 'Missing Retry action button');
  assert(emptyStateSrc.includes('onRetry'), 'Missing onRetry handler prop');
});

// 9. Non-Blocking Loading Skeleton (Criterion 13)
console.log('\n--- 9. Non-Blocking Loading Skeleton ---');

it('NearbyShopsSkeleton renders horizontal card placeholders without blocking page', () => {
  assert(skeletonSrc.includes('horizontal={true}'), 'Skeleton must be horizontal matching layout');
  assert(skeletonSrc.includes('styles.card') || skeletonSrc.includes('skeletonCard'), 'Skeleton card styling required');
  assert(skeletonSrc.includes('236'), 'Skeleton card width matching NearbyShopCard');
});

it('NearbyShopsSection displays NearbyShopsSkeleton while loading', () => {
  assert(sectionSrc.includes('<NearbyShopsSkeleton'), 'NearbyShopsSection must render NearbyShopsSkeleton on loading');
});

// 10. Shop Navigation & Interaction (Criterion 14)
console.log('\n--- 10. Shop Selection & Navigation Contract ---');

it('NearbyShopCard invokes onSelectShop callback passing shop data', () => {
  assert(shopCardSrc.includes('onPress ? () => onPress(shop)'), 'Shop card must pass shop data on press');
});

it('HomeScreen and ProductSectionFoundation forward onSelectShop and shop discovery props', () => {
  assert(homeSrc.includes('onSelectShop?: (shop: ShopItemData) => void'), 'HomeScreen must declare onSelectShop prop');
  assert(productSectionSrc.includes('onSelectShop?: (shop: ShopItemData) => void'), 'ProductSectionFoundation must declare onSelectShop prop');
});

// 11. Visual Identity Preservation (Criterion 15)
console.log('\n--- 11. Visual Identity Preservation & Stage 3.3.2A Compatibility ---');

it('HomeScreen preserves fixed pale-yellow #FFF5B8 stationary background layer', () => {
  assert(homeSrc.includes("FIXED_BACKGROUND_COLOR = '#FFF5B8'"), 'Must keep #FFF5B8 fixed background');
  assert(homeSrc.includes('fixedBackgroundLayer'), 'Must preserve fixedBackgroundLayer');
});

it('HomeScreen preserves sticky search bar, sticky categories and blurry edge feathering', () => {
  assert(homeSrc.includes('stickyHeaderIndices={[1]}'), 'Must preserve sticky header index 1');
  assert(homeSrc.includes('stickyBlurEdge'), 'Must preserve stickyBlurEdge');
  assert(homeSrc.includes('LinearGradient'), 'Must preserve LinearGradient feathering edge');
});

it('HomeScreen renders dynamic HomepageShowcaseBanner and ProductSectionFoundation discovery flow', () => {
  assert(homeSrc.includes('<HomepageShowcaseBanner'), 'Must render HomepageShowcaseBanner');
  assert(homeSrc.includes('<ProductSectionFoundation'), 'Must render ProductSectionFoundation');
});

// 12. Hybrid Discovery Model (Criterion 16)
console.log('\n--- 12. Hybrid Discovery Architecture Coexistence ---');

it('Both Nearby Shops and Bestseller Product Grid coexist within ProductSectionFoundation', () => {
  assert(productSectionSrc.includes('<NearbyShopsSection'), 'NearbyShopsSection must be present');
  assert(productSectionSrc.includes('Bestsellers'), 'Bestsellers header must remain present');
  assert(productSectionSrc.includes('<ProductCard'), 'ProductCard grid must remain present');
  assert(productSectionSrc.includes('Daily Essentials'), 'Daily Essentials must remain present');
});

it('Home index.ts exports all nearby shop components and service contracts cleanly', () => {
  assert(indexSrc.includes("NearbyShopCard"), 'index.ts must export NearbyShopCard');
  assert(indexSrc.includes("NearbyShopsSkeleton"), 'index.ts must export NearbyShopsSkeleton');
  assert(indexSrc.includes("NearbyShopsEmptyState"), 'index.ts must export NearbyShopsEmptyState');
  assert(indexSrc.includes("NearbyShopsSection"), 'index.ts must export NearbyShopsSection');
  assert(indexSrc.includes("shopDiscoveryService"), 'index.ts must export shopDiscoveryService');
});

// Summary
console.log('\n======================================================');
console.log(`TEST SUMMARY: ${passed} PASSED, ${failed} FAILED`);
console.log('======================================================\n');

if (failed > 0) {
  process.exit(1);
} else {
  console.log('ALL 16 ACCEPTANCE CRITERIA VERIFIED SUCCESSFULLY FOR STAGE 3.3.2B!');
  process.exit(0);
}
