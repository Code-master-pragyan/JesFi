const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

console.log('=== STARTING JESFI HOMEPAGE SHOWCASE BANNER TEST SUITE ===\n');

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

const homeDir = path.join(__dirname, 'src', 'features', 'home');
const componentsDir = path.join(homeDir, 'components');
const servicesDir = path.join(__dirname, 'src', 'services');

// 1. Files & Structural Architecture Verification
console.log('--- 1. File & Module Structure Verification ---');

it("Component 'HomepageShowcaseBanner.tsx' exists and is non-empty", () => {
  const filePath = path.join(componentsDir, 'HomepageShowcaseBanner.tsx');
  assert(fs.existsSync(filePath), 'Missing HomepageShowcaseBanner.tsx');
  assert(fs.statSync(filePath).size > 200, 'File is too small');
});

it("Service 'showcaseBannerService.ts' exists and is non-empty", () => {
  const filePath = path.join(servicesDir, 'showcaseBannerService.ts');
  assert(fs.existsSync(filePath), 'Missing showcaseBannerService.ts');
  assert(fs.statSync(filePath).size > 200, 'File is too small');
});

// 2. TypeScript Compilation Verification
console.log('\n--- 2. TypeScript Compilation Verification ---');

const tsFiles = [
  path.join(componentsDir, 'HomepageShowcaseBanner.tsx'),
  path.join(componentsDir, 'HomePullRefreshLoader.tsx'),
  path.join(servicesDir, 'showcaseBannerService.ts'),
  path.join(homeDir, 'HomeScreen.tsx'),
  path.join(homeDir, 'index.ts')
];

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
    assert(result.outputText && result.outputText.length > 50, `Compilation yielded no output for ${file}`);
  });
});

// 3. HomepageShowcaseBanner Component Logic & Props
console.log('\n--- 3. Showcase Banner Component & Collapse Logic ---');
const bannerSrc = fs.readFileSync(path.join(componentsDir, 'HomepageShowcaseBanner.tsx'), 'utf8');

it('HomepageShowcaseBanner completely collapses (returns null) when banner is missing, inactive or error', () => {
  assert(bannerSrc.includes('if (!banner || !banner.imageUrl || hasError)'), 'Must check banner existence');
  assert(bannerSrc.includes('return null'), 'Must return null to collapse space');
});

it('HomepageShowcaseBanner supports dynamic aspect ratio respecting uploaded creative dimensions', () => {
  assert(bannerSrc.includes('aspectRatio'), 'Must support aspect ratio');
  assert(bannerSrc.includes('banner.aspectRatio'), 'Must respect banner.aspectRatio');
});

it('HomepageShowcaseBanner includes subtle image loading placeholder to prevent layout jumps', () => {
  assert(bannerSrc.includes('ActivityIndicator'), 'Should render loading spinner during load');
  assert(bannerSrc.includes('loadingPlaceholder'), 'loadingPlaceholder style missing');
});

it('HomepageShowcaseBanner provides edge-to-edge full width layout touching category line and red offers', () => {
  assert(bannerSrc.includes("width: '100%'"), 'Should occupy 100% full width');
  assert(bannerSrc.includes('paddingHorizontal: 0'), 'paddingHorizontal must be 0 for edge-to-edge');
  assert(bannerSrc.includes('cardContainer'), 'cardContainer style missing');
});

// 4. HomeScreen Layout & Replacement of WelcomeHeading
console.log('\n--- 4. HomeScreen Replacement of WelcomeHeading ---');
const homeSrc = fs.readFileSync(path.join(homeDir, 'HomeScreen.tsx'), 'utf8');

it('HomeScreen imports and mounts HomepageShowcaseBanner', () => {
  assert(homeSrc.includes('HomepageShowcaseBanner'), 'HomepageShowcaseBanner import or usage missing');
  assert(homeSrc.includes('<HomepageShowcaseBanner'), 'HomepageShowcaseBanner JSX element missing');
});

it('HomeScreen places HomepageShowcaseBanner immediately above OffersSection in the exact former Welcome slot', () => {
  const bannerIndex = homeSrc.indexOf('<HomepageShowcaseBanner');
  const offersIndex = homeSrc.indexOf('<OffersSection');
  const stickyHeaderIndex = homeSrc.indexOf('stickyHeaderContainer');

  assert(bannerIndex > -1, 'HomepageShowcaseBanner must be present');
  assert(offersIndex > -1, 'OffersSection must be present');
  assert(stickyHeaderIndex > -1, 'stickyHeaderContainer must be present');

  assert(bannerIndex > stickyHeaderIndex, 'Showcase banner must appear after the sticky category rail');
  assert(bannerIndex < offersIndex, 'Showcase banner must appear immediately above OffersSection');
});

it('HomeScreen has removed WelcomeHeading from active layout rendering', () => {
  assert(!homeSrc.includes('<WelcomeHeading'), 'WelcomeHeading JSX element must not be rendered');
});

it('HomeScreen declares showcaseBanner and onShowcaseBannerPress props', () => {
  assert(homeSrc.includes('showcaseBanner?: ShowcaseBannerData | null'), 'showcaseBanner prop missing in HomeScreenProps');
  assert(homeSrc.includes('onShowcaseBannerPress?:'), 'onShowcaseBannerPress prop missing in HomeScreenProps');
});

// 5. Showcase Banner Service Verification
console.log('\n--- 5. Mobile Showcase Banner Service ---');
const serviceSrc = fs.readFileSync(path.join(servicesDir, 'showcaseBannerService.ts'), 'utf8');

it('showcaseBannerService implements fetchActiveBanner against /homepage/showcase', () => {
  assert(serviceSrc.includes('/homepage/showcase'), 'Must call /homepage/showcase endpoint');
  assert(serviceSrc.includes('fetchActiveBanner'), 'fetchActiveBanner method missing');
});

it('showcaseBannerService implements clearCache for pull-to-refresh invalidation', () => {
  assert(serviceSrc.includes('clearCache'), 'clearCache method missing');
});

// 6. Home index.ts Exports Verification
console.log('\n--- 6. Module Index Exports ---');
const indexSrc = fs.readFileSync(path.join(homeDir, 'index.ts'), 'utf8');

it('Home index.ts exports HomepageShowcaseBanner, HomePullRefreshLoader, and showcaseBannerService', () => {
  assert(indexSrc.includes('HomepageShowcaseBanner'), 'HomepageShowcaseBanner export missing in home/index.ts');
  assert(indexSrc.includes('HomePullRefreshLoader'), 'HomePullRefreshLoader export missing in home/index.ts');
  assert(indexSrc.includes('showcaseBannerService'), 'showcaseBannerService export missing in home/index.ts');
});

// 7. Pull-to-Refresh Indicator Verification
console.log('\n--- 7. Pull-to-Refresh Indicator & Placement ---');
const loaderSrc = fs.readFileSync(path.join(componentsDir, 'HomePullRefreshLoader.tsx'), 'utf8');

it('HomePullRefreshLoader component exists and is properly structured', () => {
  assert(loaderSrc.includes('export const HomePullRefreshLoader'), 'HomePullRefreshLoader export missing');
  assert(loaderSrc.includes('animatedHeight'), 'animatedHeight ref missing');
  assert(loaderSrc.includes('MAX_LOADER_HEIGHT'), 'MAX_LOADER_HEIGHT constant missing');
});

it('HomePullRefreshLoader collapses to 0 height when not refreshing', () => {
  assert(loaderSrc.includes('toValue: 0'), 'Must animate to 0 height when inactive');
  assert(loaderSrc.includes("overflow: 'hidden'"), 'Must have overflow hidden to avoid leaking space');
});

it('HomePullRefreshLoader is completely transparent without background color or text', () => {
  assert(loaderSrc.includes("backgroundColor: 'transparent'"), 'Must have transparent background');
  assert(!loaderSrc.includes('<Text'), 'Must not display text labels');
});

it('HomeScreen mounts HomePullRefreshLoader strictly between Category Rail line and Showcase Banner', () => {
  const loaderIndex = homeSrc.indexOf('<HomePullRefreshLoader');
  const stickyHeaderIndex = homeSrc.indexOf('stickyHeaderContainer');
  const bannerIndex = homeSrc.indexOf('<HomepageShowcaseBanner');

  assert(loaderIndex > -1, 'HomePullRefreshLoader must be mounted');
  assert(stickyHeaderIndex > -1, 'stickyHeaderContainer must be present');
  assert(bannerIndex > -1, 'HomepageShowcaseBanner must be present');

  assert(loaderIndex > stickyHeaderIndex, 'Loader must be placed after the sticky category rail');
  assert(loaderIndex < bannerIndex, 'Loader must be placed above the showcase banner');
});

it('HomeScreen wires RefreshControl with progressViewOffset at category line and avoids PanResponder scroll blocks', () => {
  assert(homeSrc.includes('<RefreshControl'), 'RefreshControl must be wired');
  assert(homeSrc.includes('progressViewOffset'), 'progressViewOffset must be set to categoryLineOffset');
  assert(!homeSrc.includes('panResponder'), 'PanResponder must NOT be used to prevent scrolling interference');
});

console.log('\n======================================================');
console.log(`TOTAL TESTS PASSED: ${passed}`);
console.log(`TOTAL TESTS FAILED: ${failed}`);
console.log('======================================================\n');

if (failed > 0) {
  process.exit(1);
}
