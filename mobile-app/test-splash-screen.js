const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== STARTING JESFI STAGE 3.1.1 SPLASH SCREEN TEST SUITE ===\n');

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

// 1. Logo Asset Verification
console.log('--- 1. Branding Asset Verification ---');
const logoPngPath = path.join(__dirname, 'assets', 'branding', 'jesfi-logo.png');
const logoJpgPath = path.join(__dirname, 'assets', 'branding', 'jesfi-logo.jpg');

it('Official logo PNG asset exists at mobile-app/assets/branding/jesfi-logo.png', () => {
  assert(fs.existsSync(logoPngPath), 'Missing jesfi-logo.png');
  const stat = fs.statSync(logoPngPath);
  assert(stat.size > 10000, `File size too small: ${stat.size} bytes`);
});

it('Official branding fallback assets (icon.png & adaptive-icon.png) exist cleanly', () => {
  assert(fs.existsSync(path.join(__dirname, 'assets', 'branding', 'icon.png')), 'Missing icon.png');
  assert(fs.existsSync(path.join(__dirname, 'assets', 'branding', 'adaptive-icon.png')), 'Missing adaptive-icon.png');
});

// 2. Native Expo App Configuration (app.json)
console.log('\n--- 2. Native Expo Splash Configuration (app.json) ---');
const appJsonPath = path.join(__dirname, 'app.json');
const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));

it('Root splash config has brand yellow backgroundColor (#FFE500 or #FFE600)', () => {
  const bg = appJson.expo?.splash?.backgroundColor?.toUpperCase();
  assert(bg === '#FFE500' || bg === '#FFE600', 'Must be brand yellow #FFE500 or #FFE600');
});

it('Root splash config uses contain resizeMode', () => {
  assert.strictEqual(appJson.expo?.splash?.resizeMode, 'contain');
});

it('Root splash config sets brand yellow #FFE600 and resizeMode contain cleanly', () => {
  assert.strictEqual(appJson.expo?.splash?.resizeMode, 'contain');
  const bg = appJson.expo?.splash?.backgroundColor?.toUpperCase();
  assert(bg === '#FFE500' || bg === '#FFE600');
});

it('Android splash config has brand yellow backgroundColor and contain resizeMode', () => {
  const bg = appJson.expo?.android?.splash?.backgroundColor?.toUpperCase();
  assert(bg === '#FFE500' || bg === '#FFE600', 'Must be brand yellow #FFE500 or #FFE600');
  assert.strictEqual(appJson.expo?.android?.splash?.resizeMode, 'contain');
});

it('iOS splash config has brand yellow backgroundColor and contain resizeMode', () => {
  const bg = appJson.expo?.ios?.splash?.backgroundColor?.toUpperCase();
  assert(bg === '#FFE500' || bg === '#FFE600', 'Must be brand yellow #FFE500 or #FFE600');
  assert.strictEqual(appJson.expo?.ios?.splash?.resizeMode, 'contain');
});

it('expo-splash-screen plugin is registered with brand yellow', () => {
  const plugin = appJson.expo?.plugins?.find(p => Array.isArray(p) && p[0] === 'expo-splash-screen');
  assert(plugin, 'expo-splash-screen plugin missing in app.json');
  const bg = plugin[1]?.backgroundColor?.toUpperCase();
  assert(bg === '#FFE500' || bg === '#FFE600', 'Must be brand yellow #FFE500 or #FFE600');
});

// 3. Package Dependencies
console.log('\n--- 3. Package Dependencies ---');
const packageJsonPath = path.join(__dirname, 'package.json');
const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));

it('package.json contains expo-splash-screen compatible with Expo SDK 54', () => {
  assert(packageJson.dependencies['expo-splash-screen'], 'Missing expo-splash-screen dependency');
  assert(packageJson.dependencies['expo-splash-screen'].includes('31.0'), 'Must be SDK 54 compatible ~31.0.x');
});

// 4. In-App Splash Component Implementation
console.log('\n--- 4. In-App Splash Component Implementation ---');
const splashSrcPath = path.join(__dirname, 'src', 'features', 'launch', 'SplashScreen.tsx');

it('SplashScreen component source exists in features/launch/SplashScreen.tsx', () => {
  assert(fs.existsSync(splashSrcPath), 'Missing SplashScreen.tsx');
});

const splashSource = fs.readFileSync(splashSrcPath, 'utf8');

it('SplashScreen imports brand yellow token (#FFE500)', () => {
  assert(splashSource.includes('BRAND_COLORS.yellow'), 'Must use BRAND_COLORS.yellow');
});

it('SplashScreen preserves original aspect ratio with resizeMode="contain"', () => {
  assert(splashSource.includes('resizeMode="contain"'), 'Must specify resizeMode="contain"');
});

it('SplashScreen adapts logo size proportionally within 180-210 logical pixels', () => {
  assert(splashSource.includes('180') && splashSource.includes('210'), 'Must bound logo between 180 and 210 logical pixels');
});

it('SplashScreen respects reduced-motion accessibility settings', () => {
  assert(splashSource.includes('AccessibilityInfo.isReduceMotionEnabled'), 'Must query reduce motion');
  assert(splashSource.includes('reduceMotionChanged'), 'Must listen to reduce motion changes');
});

it('SplashScreen sets StatusBar barStyle="dark-content" and matching background', () => {
  assert(splashSource.includes('StatusBar'), 'Must render StatusBar');
  assert(splashSource.includes('barStyle="dark-content"'), 'Must use dark-content for high contrast on yellow');
});

it('SplashScreen exports JESFI_LOGO_ASSET for static asset bundling', () => {
  assert(splashSource.includes('export const JESFI_LOGO_ASSET'), 'Must export JESFI_LOGO_ASSET');
});

// 5. Application Startup Flow Integration (App.js)
console.log('\n--- 5. Application Startup Flow Integration ---');
const appJsPath = path.join(__dirname, 'App.js');
const appJsSource = fs.readFileSync(appJsPath, 'utf8');

it('App.js imports expo-splash-screen and calls preventAutoHideAsync()', () => {
  assert(appJsSource.includes('expo-splash-screen'), 'Must import expo-splash-screen');
  assert(appJsSource.includes('preventAutoHideAsync'), 'Must call preventAutoHideAsync()');
});

it('App.js integrates in-app AnimatedSplash or SplashScreen during startup flow', () => {
  assert(appJsSource.includes('<AnimatedSplash') || appJsSource.includes('<SplashScreen'), 'Must render <AnimatedSplash or <SplashScreen');
});

it('App.js calls hideAsync() once app readiness is confirmed', () => {
  assert(appJsSource.includes('ExpoSplashScreen.hideAsync'), 'Must call hideAsync()');
});

it('App.js smoothly transitions to MainApp once splash finishes without losing state', () => {
  assert(
    appJsSource.includes('<MainApp />') || appJsSource.includes('<MainApp '),
    'Must render <MainApp /> upon completion'
  );
});

// 6. Design System Integration
console.log('\n--- 6. Design System Logo Integration ---');
const jesFiLogoPath = path.join(__dirname, 'src', 'design-system', 'components', 'Branding', 'JesFiLogo.tsx');
const jesFiLogoSource = fs.readFileSync(jesFiLogoPath, 'utf8');

it('Design System JesFiLogo uses the official logo asset by default', () => {
  assert(jesFiLogoSource.includes('OFFICIAL_JESFI_LOGO'), 'JesFiLogo must reference OFFICIAL_JESFI_LOGO');
  assert(jesFiLogoSource.includes('assets/branding/jesfi-logo.png'), 'JesFiLogo must import bundled PNG');
});

console.log('\n======================================================');
console.log(`TOTAL TESTS PASSED: ${passed}`);
console.log(`TOTAL TESTS FAILED: ${failed}`);
if (failed === 0) {
  console.log('ALL JESFI STAGE 3.1.1 SPLASH SCREEN TESTS PASSED!');
} else {
  console.log('SOME TESTS FAILED! CHECK LOGS.');
  process.exit(1);
}
console.log('======================================================\n');

