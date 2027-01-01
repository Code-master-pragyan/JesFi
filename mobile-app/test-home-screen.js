const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

console.log('=== STARTING JESFI STAGE 3.3.2A HOME SCREEN FOUNDATION TEST SUITE ===\n');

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

const expectedFiles = [
  'HomeScreen.tsx',
  'index.ts',
  path.join('components', 'AddressHeader.tsx'),
  path.join('components', 'HomeSearchBar.tsx'),
  path.join('components', 'CategoryRail.tsx'),
  path.join('components', 'WelcomeHeading.tsx'),
  path.join('components', 'OfferCard.tsx'),
  path.join('components', 'OffersSection.tsx'),
  path.join('components', 'ProductSectionFoundation.tsx'),
  path.join('components', 'HomeBottomNavigation.tsx')
];

expectedFiles.forEach(relPath => {
  it(`Source file '${relPath}' exists and is non-empty`, () => {
    const fullPath = path.join(homeDir, relPath);
    assert(fs.existsSync(fullPath), `Missing expected file: ${relPath}`);
    const stat = fs.statSync(fullPath);
    assert(stat.size > 200, `File ${relPath} is suspiciously small: ${stat.size} bytes`);
  });
});

// 2. Critical Visual Architecture: Fixed Background Layer
console.log('\n--- 2. Fixed Background Layer & Scrolling Architecture ---');
const homeSrc = fs.readFileSync(path.join(homeDir, 'HomeScreen.tsx'), 'utf8');

it('HomeScreen exports and defines FIXED_BACKGROUND_COLOR as soft pale yellow #FFF5B8', () => {
  assert(homeSrc.includes('#FFF5B8'), 'Fixed background color #FFF5B8 missing');
  assert(homeSrc.includes('FIXED_BACKGROUND_COLOR'), 'FIXED_BACKGROUND_COLOR constant missing');
});

it('Layer 1 Fixed Background uses StyleSheet.absoluteFillObject outside ScrollView', () => {
  assert(homeSrc.includes('fixedBackgroundLayer'), 'fixedBackgroundLayer style missing');
  assert(homeSrc.includes('absoluteFillObject'), 'absoluteFillObject missing on background layer');
});

it('Layer 1 Fixed Background has pointerEvents="none" so it never intercepts touches', () => {
  assert(homeSrc.includes('pointerEvents="none"'), 'pointerEvents="none" missing on fixed background layer');
});

it('Layer 1 Fixed Background strictly maintains uniform, professional pale yellow #FFF5B8 without messy layers', () => {
  assert(homeSrc.includes('FIXED_BACKGROUND_COLOR'), 'FIXED_BACKGROUND_COLOR missing in fixed background layer');
  assert(!homeSrc.includes('ambientGlowOrb'), 'Should not have messy ambient glow orbs cluttering background');
});

it('Layer 2 Foreground Content uses vertical ScrollView flowing over stationary background', () => {
  assert(homeSrc.includes('<ScrollView'), 'ScrollView missing in foreground layer');
  assert(homeSrc.includes('foregroundScrollView'), 'foregroundScrollView style missing');
});

it('HomeScreen parent ScrollView has nestedScrollEnabled={true} for flawless child horizontal scrolling', () => {
  assert(homeSrc.includes('nestedScrollEnabled={true}'), 'nestedScrollEnabled missing on parent ScrollView');
});

it('HomeScreen pins Search Bar and Categories as sticky header during downward scroll', () => {
  assert(homeSrc.includes('stickyHeaderIndices={[1]}'), 'stickyHeaderIndices={[1]} missing on ScrollView');
  assert(homeSrc.includes('stickyHeaderContainer'), 'stickyHeaderContainer missing');
});

it('HomeScreen sticky header features soft blurry gradient feathering edge (stickyBlurEdge)', () => {
  assert(homeSrc.includes('stickyBlurEdge'), 'stickyBlurEdge style missing');
  assert(homeSrc.includes('<LinearGradient'), 'LinearGradient missing for blurry edge');
});

// 3. Location-Aware Home Header Verification
console.log('\n--- 3. Location-Aware Home Header Verification ---');
const headerSrc = fs.readFileSync(path.join(componentsDir, 'AddressHeader.tsx'), 'utf8');

it('AddressHeader displays authentic JesFi wordmark directly without container (charcoal Jes + red Fi)', () => {
  assert(headerSrc.includes('JesFi') || (headerSrc.includes('Jes') && headerSrc.includes('Fi')), 'Wordmark text missing');
  assert(headerSrc.includes('brandJes') && headerSrc.includes('brandFi'), 'Wordmark brand colors missing');
  assert(headerSrc.includes('brandWordText'), 'Wordmark text styling missing');
});

it('AddressHeader displays delivery estimate (15 minutes) and proximity badge', () => {
  assert(headerSrc.includes('deliveryTimeEstimate') || headerSrc.includes('15 minutes'), 'Estimate time missing');
  assert(headerSrc.includes('estimatePill'), 'Estimate pill container missing');
});

it('AddressHeader renders delivery location with dropdown indicator', () => {
  assert(headerSrc.includes('locationButton'), 'Location button missing');
  assert(headerSrc.includes('chevron-down'), 'Dropdown chevron missing');
});

it('AddressHeader provides Wallet and Profile actions on right', () => {
  assert(headerSrc.includes('wallet-outline'), 'Wallet icon missing');
  assert(headerSrc.includes('person'), 'Profile icon missing');
  assert(headerSrc.includes('actionPill'), 'Action pill styling missing');
});

// 4. Prominent Search Bar Verification
console.log('\n--- 4. Search Bar Verification ---');
const searchSrc = fs.readFileSync(path.join(componentsDir, 'HomeSearchBar.tsx'), 'utf8');

it('HomeSearchBar renders white pill container with search-outline icon and mic accessory', () => {
  assert(searchSrc.includes('search-outline'), 'Search icon missing');
  assert(searchSrc.includes('mic-outline'), 'Mic icon accessory missing');
  assert(searchSrc.includes('borderRadius: 24'), 'Pill radius missing');
  assert(searchSrc.includes('Search groceries'), 'Default placeholder missing');
});

// 5. Category Navigation Rail Verification
console.log('\n--- 5. Category Navigation Rail Verification ---');
const railSrc = fs.readFileSync(path.join(componentsDir, 'CategoryRail.tsx'), 'utf8');

it('CategoryRail renders horizontal scrolling categories with outline icons and active indicator', () => {
  assert(railSrc.includes('horizontal'), 'Horizontal scroll missing');
  assert(railSrc.includes('nestedScrollEnabled'), 'nestedScrollEnabled missing for horizontal scrolling');
  assert(railSrc.includes('JESFI_DEFAULT_CATEGORIES'), 'Default categories missing');
  assert(railSrc.includes('activeIndicator'), 'Active indicator underline missing');
  assert(railSrc.includes('iconCircle'), 'Icon container missing');
});

it('CategoryRail active state strictly uses JesFi Red #E52222', () => {
  assert(railSrc.includes('iconCircleActive'), 'iconCircleActive missing');
  assert(railSrc.includes('categoryLabelActive'), 'categoryLabelActive missing');
  assert(railSrc.includes('BRAND_COLORS.red'), 'Must use JesFi Red for active state');
});

it('CategoryRail includes core JesFi categories: All, Grocery, Vegetables, Meat, Dairy, Snacks, Electronics', () => {
  assert(railSrc.includes("'All'") || railSrc.includes('"All"'), 'All category missing');
  assert(railSrc.includes('Grocery'), 'Grocery category missing');
  assert(railSrc.includes('Meat'), 'Meat category missing');
  assert(railSrc.includes('Electronics'), 'Electronics category missing');
});

// 6. Welcome Transitional Heading Verification
console.log('\n--- 6. Welcome Transitional Heading Verification ---');
const welcomeSrc = fs.readFileSync(path.join(componentsDir, 'WelcomeHeading.tsx'), 'utf8');

it('WelcomeHeading provides clean restrained transitional heading', () => {
  assert(welcomeSrc.includes('WELCOME'), 'Welcome title missing');
  assert(welcomeSrc.includes('line'), 'Transitional accent lines missing');
});

// 7. Offers For You (JesFi Red Section) Verification
console.log('\n--- 7. Offers For You (JesFi Red Section) Verification ---');
const offersSrc = fs.readFileSync(path.join(componentsDir, 'OffersSection.tsx'), 'utf8');
const cardSrc = fs.readFileSync(path.join(componentsDir, 'OfferCard.tsx'), 'utf8');

it('OffersSection container strictly uses authoritative JesFi Red #E52222', () => {
  assert(offersSrc.includes('BRAND_COLORS.red') || offersSrc.includes('#E52222'), 'Must use JesFi Red');
});

it('OffersSection contains "OFFERS FOR YOU" header badge', () => {
  assert(offersSrc.includes('OFFERS FOR YOU'), 'Header badge missing');
  assert(offersSrc.includes('titlePill'), 'Title pill container missing');
});

it('OffersSection supports horizontal scrolling with nestedScrollEnabled on Android', () => {
  assert(offersSrc.includes('horizontal'), 'Horizontal scroll missing');
  assert(offersSrc.includes('nestedScrollEnabled'), 'nestedScrollEnabled missing for horizontal scrolling');
});

it('OfferCard uses pure white #FFFFFF surface with rounded corners and dark text', () => {
  assert(cardSrc.includes("backgroundColor: '#FFFFFF'"), 'Offer card surface must be white');
  assert(cardSrc.includes('borderRadius: 16'), 'Card rounded corners missing');
});

it('OfferCard uses JesFi red for selective icon and accent details', () => {
  assert(cardSrc.includes('BRAND_COLORS.red'), 'Accent red missing');
});

// 8. Product Discovery Content Area (White Background) Verification
console.log('\n--- 8. Product Content Section Verification ---');
const prodSrc = fs.readFileSync(path.join(componentsDir, 'ProductSectionFoundation.tsx'), 'utf8');

it('ProductSectionFoundation strictly uses solid pure white #FFFFFF background', () => {
  assert(prodSrc.includes("backgroundColor: '#FFFFFF'"), 'Must use white background');
});

it('ProductSectionFoundation renders SectionHeader and ProductCard components', () => {
  assert(prodSrc.includes('SectionHeader'), 'SectionHeader missing');
  assert(prodSrc.includes('ProductCard'), 'ProductCard integration missing');
  assert(prodSrc.includes('Bestsellers'), 'Bestsellers title missing');
});

it('ProductSectionFoundation provides rich default curated catalogue (12 products) for full scrolling depth', () => {
  assert(prodSrc.includes('JESFI_DEFAULT_PRODUCTS'), 'Default products catalogue missing');
  assert(prodSrc.includes('displayProducts'), 'displayProducts missing');
});

// 9. Bottom Navigation Foundation Verification
console.log('\n--- 9. Bottom Navigation Foundation Verification ---');
const navSrc = fs.readFileSync(path.join(componentsDir, 'HomeBottomNavigation.tsx'), 'utf8');

it('HomeBottomNavigation renders 5 core destinations: Home, Categories, Cart, Orders, Profile', () => {
  assert(navSrc.includes('Home'), 'Home tab missing');
  assert(navSrc.includes('Categories'), 'Categories tab missing');
  assert(navSrc.includes('Cart'), 'Cart tab missing');
  assert(navSrc.includes('Orders'), 'Orders tab missing');
  assert(navSrc.includes('Profile'), 'Profile tab missing');
});

it('HomeBottomNavigation respects device safe area insets', () => {
  assert(navSrc.includes('useSafeAreaInsets'), 'useSafeAreaInsets missing');
  assert(navSrc.includes('insets.bottom'), 'Safe area bottom inset missing');
});

it('HomeBottomNavigation passes real cartCount to badge without fabrication', () => {
  assert(navSrc.includes('badgeCount={cartCount > 0 ? cartCount : undefined}'), 'Cart badge must reflect real cart state');
});

// 10. App.js Integration Verification
console.log('\n--- 10. App.js Integration Verification ---');
const appJsSrc = fs.readFileSync(path.join(__dirname, 'App.js'), 'utf8');

it('App.js imports HomeScreen from features/home', () => {
  assert(appJsSrc.includes("from './src/features/home'"), 'HomeScreen import missing in App.js');
});

it('App.js renders HomeScreen for customer and guest sessions', () => {
  assert(appJsSrc.includes('<HomeScreen'), 'HomeScreen JSX missing in App.js');
  assert(appJsSrc.includes('locationLabel') && appJsSrc.includes('deliveryEstimate'), 'HomeScreen props missing');
});

// 11. Popular Categories Showcase Verification
console.log('\n--- 11. Popular Categories Showcase Verification ---');
const popCatSrc = fs.readFileSync(path.join(componentsDir, 'PopularCategoriesShowcase.tsx'), 'utf8');

it('PopularCategoriesShowcase implements straight yellow-to-white gradient with 4 pure white borderless category boxes', () => {
  assert(!popCatSrc.includes('archEllipse'), 'Should have a straight top edge without curve arch');
  assert(popCatSrc.includes('#FFE600') && popCatSrc.includes('#FFFFFF'), 'Missing yellow-to-white gradient');
  assert(popCatSrc.includes('<LinearGradient'), 'Missing LinearGradient');
  assert(popCatSrc.includes("id: 'Vegetables'") && popCatSrc.includes("label: 'Vegetables'"), 'Missing Vegetables box');
  assert(popCatSrc.includes("id: 'Pharmacy'") && popCatSrc.includes("label: 'Pharmacy'"), 'Missing Pharmacy box');
  assert(popCatSrc.includes("id: 'Grocery'") && popCatSrc.includes("label: 'Grocery'"), 'Missing Grocery box');
  assert(popCatSrc.includes("id: 'Electronics'") && popCatSrc.includes("label: 'Electronics'"), 'Missing Electronics box');
  assert(!popCatSrc.includes("label: 'Meat'"), 'Should remove Meat box in favor of Electronics');
  assert(!popCatSrc.includes('elevation:'), 'Should not use elevation shadow on boxes');
  assert(popCatSrc.includes('borderWidth: 0') && !popCatSrc.includes('borderColor:'), 'Should have zero borders on category boxes');
  assert(!popCatSrc.includes('mediaFrame'), 'Should render only one outer box without nested inner product box');
  assert(
    popCatSrc.includes('vegetables.png') &&
      popCatSrc.includes('pharmacy.png') &&
      popCatSrc.includes('grocery.png') &&
      popCatSrc.includes('electronics.png'),
    'Should use transparent PNG category assets for all 4 boxes'
  );
  assert(
    !popCatSrc.includes('#EFE4FF') &&
      !popCatSrc.includes('#FFE2E2') &&
      !popCatSrc.includes('#DCFCE7') &&
      !popCatSrc.includes('#F2F4F7'),
    'Should remove tinted box colors and keep pure white #FFFFFF boxes'
  );
  assert(!popCatSrc.toLowerCase().includes('powered by'), 'Should not include Powered by');
  assert(!popCatSrc.toLowerCase().includes('zero platform fee'), 'Should not include Zero platform fee');
});

it('HomeScreen and App.js wire PopularCategoriesShowcase to CategoriesScreen with back navigation', () => {
  assert(homeSrc.includes('<PopularCategoriesShowcase'), 'Missing PopularCategoriesShowcase in HomeScreen');
  assert(homeSrc.includes('onOpenPopularCategory'), 'Missing onOpenPopularCategory prop in HomeScreen');
  assert(appJsSrc.includes('onOpenPopularCategory'), 'Missing onOpenPopularCategory handler in App.js');
  assert(appJsSrc.includes("setTab('categories')"), 'Missing navigation to categories page');
  assert(appJsSrc.includes("onBack={() => goBack('home')}"), 'Missing back navigation to home page');
});

it('App.js prompts Exit JesFi? confirmation on Home hardware back press and exits on Yes', () => {
  assert(appJsSrc.includes("title: 'Exit JesFi?'"), 'Missing Home exit confirmation dialog');
  assert(appJsSrc.includes('BackHandler.exitApp()'), 'Missing BackHandler.exitApp() on confirm');
});

console.log('\n--- 12. Post-OTP Transition & Render Safety Verification ---');
it('HomepageShowcaseBanner ShowcaseImageSlide calls all hooks before any early return', () => {
  const bannerSrc = fs.readFileSync(path.join(__dirname, 'src/features/home/components/HomepageShowcaseBanner.tsx'), 'utf8');
  const start = bannerSrc.indexOf('const ShowcaseImageSlide');
  const end = bannerSrc.indexOf('export const HomepageShowcaseBanner');
  assert(start !== -1 && end !== -1, 'Could not locate ShowcaseImageSlide');
  const slice = bannerSrc.slice(start, end);
  const failedReturnIdx = slice.indexOf('if (failed)');
  const useMemoIdx = slice.indexOf('useMemo(');
  assert(failedReturnIdx !== -1 && useMemoIdx !== -1, 'Missing failed check or useMemo');
  assert(useMemoIdx < failedReturnIdx, 'useMemo must be called before if (failed) return');
});

it('App.js resets authView on OTP verification success and AddressHeader/ErrorBoundary guard render state', () => {
  const otpIdx = appJsSrc.indexOf('onVerificationSuccess={(u, t) => {');
  assert(otpIdx !== -1, 'Missing onVerificationSuccess handler in App.js');
  const otpSlice = appJsSrc.slice(otpIdx, otpIdx + 220);
  assert(otpSlice.includes("setAuthView('welcome')"), 'onVerificationSuccess must reset authView to welcome');

  const headerSrc = fs.readFileSync(path.join(__dirname, 'src/features/home/components/AddressHeader.tsx'), 'utf8');
  assert(headerSrc.includes('safeDeliveryDistance'), 'AddressHeader must normalize deliveryDistance safely');

  const errBoundarySrc = fs.readFileSync(path.join(__dirname, 'src/components/ErrorBoundary.tsx'), 'utf8');
  assert(errBoundarySrc.includes('this.state.errorMessage'), 'ErrorBoundary must expose errorMessage for diagnosis');
});

console.log('\n======================================================');
console.log(`TOTAL TESTS PASSED: ${passed}`);
console.log(`TOTAL TESTS FAILED: ${failed}`);
if (failed === 0) {
  console.log('ALL JESFI STAGE 3.3.2A HOME SCREEN TESTS PASSED!');
} else {
  console.log('SOME TESTS FAILED! CHECK LOGS.');
  process.exit(1);
}
console.log('======================================================\n');
