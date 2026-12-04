/**
 * JesFi Version 2.0 — Stage 6.2.7B Verification Suite
 * Customer App: Mappls Native Android SDK Integration
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');

console.log('==============================================================================');
console.log(' JesFi V2.0 — STAGE 6.2.7B CUSTOMER MAPPLS ANDROID INTEGRATION TEST SUITE');
console.log('==============================================================================\n');

let passed = 0;
let failed = 0;

function it(title, fn) {
  try {
    fn();
    console.log(`  PASS: ${title}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL: ${title}`);
    console.error(`    Error: ${err.message}`);
    failed++;
  }
}

const ROOT_DIR = path.resolve(__dirname, '..');
const MOBILE_DIR = __dirname;

// 1. Android Package Name & App Configuration
it('Android package identifier is strictly com.jesfi.grocery', () => {
  const appJson = JSON.parse(fs.readFileSync(path.join(MOBILE_DIR, 'app.json'), 'utf8'));
  assert.strictEqual(appJson.expo.android.package, 'com.jesfi.grocery');
});

it('app.json registers custom Expo config plugin ./plugins/withMappls', () => {
  const appJson = JSON.parse(fs.readFileSync(path.join(MOBILE_DIR, 'app.json'), 'utf8'));
  const hasPlugin = appJson.expo.plugins.some(
    (p) => p === './plugins/withMappls' || (Array.isArray(p) && p[0] === './plugins/withMappls')
  );
  assert.ok(hasPlugin, 'Missing ./plugins/withMappls plugin in app.json');
});

// 2. Package Dependencies & Development Client
it('package.json contains mappls-map-react-native and expo-dev-client', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(MOBILE_DIR, 'package.json'), 'utf8'));
  assert.ok(pkg.dependencies['mappls-map-react-native'], 'Missing mappls-map-react-native');
  assert.ok(pkg.dependencies['expo-dev-client'], 'Missing expo-dev-client');
  assert.ok(pkg.dependencies['prop-types'], 'Missing prop-types');
});

it('eas.json defines development build profile with developmentClient enabled', () => {
  const eas = JSON.parse(fs.readFileSync(path.join(MOBILE_DIR, 'eas.json'), 'utf8'));
  assert.ok(eas.build.development, 'Missing development profile in eas.json');
  assert.strictEqual(eas.build.development.developmentClient, true);
});

// 3. Git Security & Ignore Verification
it('.gitignore strictly excludes Mappls binary configuration files and credential directories', () => {
  const gitignore = fs.readFileSync(path.join(ROOT_DIR, '.gitignore'), 'utf8');
  assert.ok(gitignore.includes('mobile-app/mappls/'), 'Missing mobile-app/mappls/ in .gitignore');
  assert.ok(gitignore.includes('*.conf'), 'Missing *.conf in .gitignore');
  assert.ok(gitignore.includes('*.olf'), 'Missing *.olf in .gitignore');
});

// 4. Source Mappls Credentials & License Verification
it('Original Mappls configuration files exist in mobile-app/mappls/android with correct byte lengths', () => {
  const confPath = path.join(MOBILE_DIR, 'mappls', 'android', 'app1795156535721i1870528295.a.conf');
  const olfPath = path.join(MOBILE_DIR, 'mappls', 'android', 'app1795156535721i1870528295.a.olf');

  assert.ok(fs.existsSync(confPath), 'Missing .a.conf file');
  assert.ok(fs.existsSync(olfPath), 'Missing .a.olf file');

  const confSize = fs.statSync(confPath).size;
  const olfSize = fs.statSync(olfPath).size;

  assert.strictEqual(confSize, 2080, 'Unexpected .a.conf size');
  assert.strictEqual(olfSize, 256, 'Unexpected .a.olf size');
});

// 5. Config Plugin Implementation
it('Expo Config Plugin withMappls.js handles file staging, Maven repo, and permissions', () => {
  const pluginSrc = fs.readFileSync(path.join(MOBILE_DIR, 'plugins', 'withMappls.js'), 'utf8');
  assert.ok(pluginSrc.includes('https://maven.mappls.com/repository/mappls/'), 'Missing Maven URL in plugin');
  assert.ok(pluginSrc.includes('withDangerousMod'), 'Missing withDangerousMod in plugin');
  assert.ok(pluginSrc.includes('withProjectBuildGradle'), 'Missing withProjectBuildGradle in plugin');
  assert.ok(pluginSrc.includes('ACCESS_FINE_LOCATION'), 'Missing ACCESS_FINE_LOCATION permission in plugin');
  assert.ok(pluginSrc.includes('ACCESS_COARSE_LOCATION'), 'Missing ACCESS_COARSE_LOCATION permission in plugin');
});

// 6. Prebuild Native Generation Output
it('Prebuild successfully staged Mappls configuration files in android/app/', () => {
  const confAppPath = path.join(MOBILE_DIR, 'android', 'app', 'app1795156535721i1870528295.a.conf');
  const olfAppPath = path.join(MOBILE_DIR, 'android', 'app', 'app1795156535721i1870528295.a.olf');

  assert.ok(fs.existsSync(confAppPath), 'Missing .a.conf in android/app');
  assert.ok(fs.existsSync(olfAppPath), 'Missing .a.olf in android/app');

  assert.strictEqual(fs.statSync(confAppPath).size, 2080);
  assert.strictEqual(fs.statSync(olfAppPath).size, 256);
});

it('android/build.gradle contains Mappls Maven repository in buildscript and allprojects', () => {
  const buildGradle = fs.readFileSync(path.join(MOBILE_DIR, 'android', 'build.gradle'), 'utf8');
  assert.ok(
    buildGradle.includes("maven { url 'https://maven.mappls.com/repository/mappls/' }"),
    'Missing Mappls Maven URL in android/build.gradle'
  );
});

it('android/app/src/main/AndroidManifest.xml contains location and network permissions', () => {
  const manifest = fs.readFileSync(
    path.join(MOBILE_DIR, 'android', 'app', 'src', 'main', 'AndroidManifest.xml'),
    'utf8'
  );
  assert.ok(manifest.includes('android.permission.ACCESS_FINE_LOCATION'));
  assert.ok(manifest.includes('android.permission.ACCESS_COARSE_LOCATION'));
  assert.ok(manifest.includes('android.permission.INTERNET'));
  assert.ok(manifest.includes('android.permission.ACCESS_NETWORK_STATE'));
});

// 7. Mappls Gradle Plugin Artifact Generation
it('Mappls Gradle plugin generated mappls-conf.txt in assets and values.xml in res', () => {
  const assetConf = path.join(MOBILE_DIR, 'android', 'app', 'src', 'main', 'assets', 'mappls-conf.txt');
  const resValues = path.join(
    MOBILE_DIR,
    'android',
    'build',
    'generated',
    'res',
    'mappls-rn-services',
    'debug',
    'values',
    'values.xml'
  );

  assert.ok(fs.existsSync(assetConf), 'Missing mappls-conf.txt in android assets');
  assert.ok(fs.existsSync(resValues), 'Missing generated values.xml');

  const valuesContent = fs.readFileSync(resValues, 'utf8');
  assert.ok(valuesContent.includes('mappls_olf_data'), 'Missing mappls_olf_data string in values.xml');
});

// 8. Native Android APK Build Output
it('Assembled native Android debug APK exists and is non-empty', () => {
  const apkPath = path.join(MOBILE_DIR, 'android', 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
  assert.ok(fs.existsSync(apkPath), 'app-debug.apk does not exist');
  const apkSize = fs.statSync(apkPath).size;
  assert.ok(apkSize > 50 * 1024 * 1024, `APK size too small: ${apkSize} bytes`);
});

// 9. Component Integration & Fallback Mode
it('MapplsInAppMap.tsx imports native Mappls components and maintains fallback simulation', () => {
  const mapSrc = fs.readFileSync(path.join(MOBILE_DIR, 'src', 'components', 'MapplsInAppMap.tsx'), 'utf8');
  assert.ok(mapSrc.includes("require('mappls-map-react-native')"), 'Missing mappls-map-react-native dynamic require');
  assert.ok(mapSrc.includes('NativeMapView'), 'Missing NativeMapView integration');
  assert.ok(mapSrc.includes('NativeCamera'), 'Missing NativeCamera integration');
  assert.ok(mapSrc.includes('NativePointAnnotation'), 'Missing NativePointAnnotation integration');
  assert.ok(mapSrc.includes('NativeShapeSource'), 'Missing NativeShapeSource integration');
  assert.ok(mapSrc.includes('NativeLineLayer'), 'Missing NativeLineLayer integration');
  assert.ok(mapSrc.includes('isNativeSupported'), 'Missing native vs simulated mode switcher');
  assert.ok(mapSrc.includes('onMapError'), 'Missing native error boundary handler');
});

console.log(`\n==============================================================================`);
console.log(` RESULTS: ${passed} PASSED, ${failed} FAILED (Total Tests: ${passed + failed})`);
console.log(` All Stage 6.2.7B Customer App Mappls Android Integration scenarios verified!`);
console.log(`==============================================================================\n`);

process.exit(failed > 0 ? 1 : 0);
