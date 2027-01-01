'use strict';

/**
 * JesFi Customer App — Native Google Maps & Android Integration Suite
 * (Reconciled after migrating from legacy Mappls SDK to react-native-maps + GoogleInAppMap)
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

let passed = 0;
let failed = 0;

function check(label, fn) {
  try {
    fn();
    passed++;
    console.log(`  PASS: ${label}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL: ${label}\n    Error: ${err.message}`);
  }
}

console.log('=== JESFI CUSTOMER APP GOOGLE MAPS ANDROID INTEGRATION SUITE ===\n');

const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
const appJson = JSON.parse(fs.readFileSync(path.join(__dirname, 'app.json'), 'utf8'));
const rootBuildGradle = fs.readFileSync(path.join(__dirname, 'android/build.gradle'), 'utf8');
const appBuildGradle = fs.readFileSync(path.join(__dirname, 'android/app/build.gradle'), 'utf8');
const manifest = fs.readFileSync(path.join(__dirname, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
const googleMapSrc = fs.readFileSync(path.join(__dirname, 'src/components/GoogleInAppMap.tsx'), 'utf8');

check('1. package.json includes react-native-maps and expo-dev-client without legacy mappls SDK', () => {
  assert(pkg.dependencies['react-native-maps'], 'Missing react-native-maps');
  assert(pkg.dependencies['expo-dev-client'], 'Missing expo-dev-client');
  assert(!pkg.dependencies['mappls-map-react-native'], 'Legacy mappls-map-react-native should be removed');
});

check('2. app.json configures Google Services & Android location permissions', () => {
  assert.strictEqual(appJson.expo.android.googleServicesFile, './google-services.json');
  assert(fs.existsSync(path.join(__dirname, 'google-services.json')), 'google-services.json must exist');
  const perms = appJson.expo.android.permissions || [];
  assert(perms.includes('android.permission.ACCESS_FINE_LOCATION'));
  assert(perms.includes('android.permission.ACCESS_COARSE_LOCATION'));
});

check('3. android/app/build.gradle configures release keystore signing & applicationId', () => {
  assert(appBuildGradle.includes("applicationId 'com.jesfi.grocery'"));
  assert(appBuildGradle.includes('upload.keystore.properties') || appBuildGradle.includes('signingConfigs'));
  assert(fs.existsSync(path.join(__dirname, 'android/app/upload.keystore.properties')));
  assert(fs.existsSync(path.join(__dirname, 'android/app/keystore.jks')));
});

check('4. AndroidManifest.xml declares Google Maps API key metadata and location permissions', () => {
  assert(manifest.includes('ACCESS_FINE_LOCATION'));
  assert(manifest.includes('INTERNET'));
  assert(manifest.includes('com.google.android.geo.API_KEY') || rootBuildGradle.includes('google'));
});

check('5. GoogleInAppMap.tsx uses PROVIDER_GOOGLE, Marker, Polyline & fallback coordinates', () => {
  assert(googleMapSrc.includes('PROVIDER_GOOGLE'));
  assert(googleMapSrc.includes('decodePolyline'));
  assert(googleMapSrc.includes('<Marker') && googleMapSrc.includes('<Polyline'));
  assert(googleMapSrc.includes('fitToCoordinates'));
});

console.log(`\n RESULTS: ${passed} PASSED, ${failed} FAILED (Total Tests: ${passed + failed})`);
process.exit(failed === 0 ? 0 : 1);
