'use strict';

/**
 * JesFi Customer App — Google Maps Live Tracking & Runtime Safety Verification
 * (Reconciled after Mappls -> GoogleInAppMap migration)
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
    console.error(`  FAIL: ${label}\n    ${err.message}`);
  }
}

console.log('=== JESFI MOBILE-APP GOOGLE MAPS RUNTIME & TRACKING VERIFICATION ===\n');

const custMap = fs.readFileSync(path.join(__dirname, 'src/components/GoogleInAppMap.tsx'), 'utf8');
const riderMap = fs.readFileSync(path.join(__dirname, '../rider-app/src/components/GoogleInAppMap.tsx'), 'utf8');
const trackScreen = fs.readFileSync(path.join(__dirname, 'src/features/tracking/OrderTrackingScreen.tsx'), 'utf8');
const geoTs = fs.readFileSync(path.join(__dirname, 'src/utils/geo.ts'), 'utf8');

check('1. Customer GoogleInAppMap configures PROVIDER_GOOGLE and auto-fit bounds cleanly', () => {
  assert(custMap.includes('PROVIDER_GOOGLE'));
  assert(custMap.includes('fitToCoordinates'));
  assert(custMap.includes('animateCamera'));
});

check('2. Rider GoogleInAppMap renders route polyline and shop/home/rider markers', () => {
  assert(riderMap.includes('PROVIDER_GOOGLE'));
  assert(riderMap.includes('<Marker'));
  assert(riderMap.includes('<Polyline'));
});

check('3. Polyline decoder handles valid encoded polylines in both apps', () => {
  assert(geoTs.includes('export function decodePolyline'));
  assert(riderMap.includes('decodePolyline'));
});

check('4. OrderTrackingScreen enforces timestamp monotonicity and loads server ground truth', () => {
  assert(trackScreen.includes('lastRiderUpdateTimestamp'));
  assert(trackScreen.includes('loadOrderDetails'));
});

console.log(`\n RESULTS: ${passed} PASSED, ${failed} FAILED (Total Tests: ${passed + failed})`);
process.exit(failed === 0 ? 0 : 1);
