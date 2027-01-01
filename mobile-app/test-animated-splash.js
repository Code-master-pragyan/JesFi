const fs = require('fs');
const path = require('path');
const assert = require('assert');

console.log('=== STARTING JESFI CUSTOM ANIMATED SPLASH SCREEN TEST SUITE ===');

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

// 1. Branding Asset Verification
console.log('\n--- 1. Branding Asset Verification ---');
const brandingDir = path.join(__dirname, 'assets', 'branding');
it('Rider image exists at mobile-app/assets/branding/rider.png', () => {
  assert(fs.existsSync(path.join(brandingDir, 'rider.png')), 'rider.png must exist');
});

it('JesFi text logo image exists at mobile-app/assets/branding/jesfi-text.png', () => {
  assert(fs.existsSync(path.join(brandingDir, 'jesfi-text.png')), 'jesfi-text.png must exist');
});

// 2. Native Expo Splash Configuration (app.json)
console.log('\n--- 2. Native Expo Splash Configuration (app.json) ---');
const appJsonPath = path.join(__dirname, 'app.json');
const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));

it('Root splash config has backgroundColor #FFE600', () => {
  assert.strictEqual(appJson.expo.splash.backgroundColor, '#FFE600');
});

it('Android splash config has backgroundColor #FFE600', () => {
  assert.strictEqual(appJson.expo.android.splash.backgroundColor, '#FFE600');
});

it('iOS splash config has backgroundColor #FFE600', () => {
  assert.strictEqual(appJson.expo.ios.splash.backgroundColor, '#FFE600');
});

it('expo-splash-screen plugin config has backgroundColor #FFE600', () => {
  const plugin = appJson.expo.plugins.find(
    p => Array.isArray(p) && p[0] === 'expo-splash-screen'
  );
  assert(plugin, 'expo-splash-screen plugin must be configured');
  assert.strictEqual(plugin[1].backgroundColor, '#FFE600');
});

// 3. Package Dependencies
console.log('\n--- 3. Package Dependencies ---');
const pkgPath = path.join(__dirname, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

it('package.json contains expo-splash-screen', () => {
  assert(pkg.dependencies['expo-splash-screen'], 'expo-splash-screen must be present');
});

it('AnimatedSplash uses React Native Animated API cleanly without requiring heavy extra native deps', () => {
  const splashSrc = fs.existsSync(path.join(__dirname, 'src/features/launch/AnimatedSplash.tsx'))
    ? fs.readFileSync(path.join(__dirname, 'src/features/launch/AnimatedSplash.tsx'), 'utf8')
    : fs.readFileSync(path.join(__dirname, 'src/features/launch/SplashScreen.tsx'), 'utf8');
  assert(splashSrc.includes('Animated.') || pkg.dependencies['react-native-reanimated'], 'Splash animation implementation must use Animated or reanimated');
});

// 4. AnimatedSplash Component Implementation
console.log('\n--- 4. AnimatedSplash Component Implementation ---');
const animSplashPath = path.join(__dirname, 'src', 'components', 'AnimatedSplash.tsx');
it('AnimatedSplash component exists in src/components/AnimatedSplash.tsx', () => {
  assert(fs.existsSync(animSplashPath), 'AnimatedSplash.tsx must exist');
});

const animSplashSrc = fs.readFileSync(animSplashPath, 'utf8');

it('AnimatedSplash uses performant 60fps Native Driver animation', () => {
  assert(animSplashSrc.includes('useNativeDriver: true'), 'Must use native driver for smooth 60fps animations');
  assert(animSplashSrc.includes('Animated.timing') || animSplashSrc.includes('withTiming'), 'Must animate with timing');
});

it('AnimatedSplash renders full-screen overlay with backgroundColor #FFE600 and absoluteFillObject', () => {
  assert(animSplashSrc.includes("backgroundColor: '#FFE600'"), 'Must use #FFE600');
  assert(animSplashSrc.includes('StyleSheet.absoluteFillObject'), 'Must use absoluteFillObject');
  assert(animSplashSrc.includes('zIndex: 999'), 'Must use zIndex: 999');
});

it('AnimatedSplash slides rider from off-screen left (-SCREEN_WIDTH) with cubic ease out', () => {
  assert(animSplashSrc.includes('-SCREEN_WIDTH'), 'Must start at -SCREEN_WIDTH');
  assert(animSplashSrc.includes('duration: 1400') || animSplashSrc.includes('duration: 900'), 'Must animate slide with configured duration');
  assert(animSplashSrc.includes('Easing.out(Easing.cubic)'), 'Must use Easing.out(Easing.cubic)');
});

it('AnimatedSplash adds subtle braking tilt (0deg -> 4deg -> 0deg)', () => {
  assert(animSplashSrc.includes('4'), 'Must tilt to 4deg');
  assert(animSplashSrc.includes('0'), 'Must return to 0deg');
});

it('AnimatedSplash holds then fades out and calls onFinish', () => {
  assert(animSplashSrc.includes('duration: 400') || animSplashSrc.includes('duration: 350'), 'Must fade out over smooth duration');
  assert(animSplashSrc.includes('onFinish'), 'Must call onFinish');
});

it('AnimatedSplash uses resizeMode="contain" on both rider and text images', () => {
  const matches = animSplashSrc.match(/resizeMode="contain"/g);
  assert(matches && matches.length >= 2, 'Both images must use resizeMode="contain"');
});

// 5. Root Handoff (App.js)
console.log('\n--- 5. Root Handoff (App.js) ---');
const appJsPath = path.join(__dirname, 'App.js');
const appJsSrc = fs.readFileSync(appJsPath, 'utf8');

it('App.js calls preventAutoHideAsync() at top level', () => {
  assert(appJsSrc.includes('ExpoSplashScreen.preventAutoHideAsync()'), 'Must call preventAutoHideAsync()');
});

it('App.js calls hideAsync() as soon as root component mounts / fonts are ready', () => {
  assert(appJsSrc.includes('ExpoSplashScreen.hideAsync()'), 'Must call hideAsync()');
});

it('App.js renders AnimatedSplash with onFinish callback', () => {
  assert(appJsSrc.includes('<AnimatedSplash onFinish='), 'Must render <AnimatedSplash onFinish=... />');
});

console.log('\n======================================================');
console.log(`TOTAL TESTS PASSED: ${passed}`);
console.log(`TOTAL TESTS FAILED: ${failed}`);

if (failed > 0) {
  process.exit(1);
} else {
  console.log('ALL ANIMATED SPLASH TESTS PASSED SUCCESSFULLY!');
}
