'use strict';

/**
 * JesFi Customer App — Android Signing & Google Maps Native Config Verification
 * (Reconciled after Mappls removal in favor of Google Maps SDK)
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

console.log('=== JESFI MOBILE-APP SIGNING & NATIVE CONFIG CHECKS ===\n');

const appGradle = fs.readFileSync(path.join(__dirname, 'android/app/build.gradle'), 'utf8');
const propsPath = path.join(__dirname, 'android/app/upload.keystore.properties');
const keystorePath = path.join(__dirname, 'android/app/keystore.jks');
const proguardPath = path.join(__dirname, 'android/app/proguard-rules.pro');

check('1. Upload keystore properties and keystore.jks files exist outside git tracking', () => {
  assert(fs.existsSync(propsPath), 'Missing android/app/upload.keystore.properties');
  assert(fs.existsSync(keystorePath), 'Missing android/app/keystore.jks');
  assert(fs.existsSync(proguardPath), 'Missing android/app/proguard-rules.pro');
  const gitignore = fs.readFileSync(path.join(__dirname, '.gitignore'), 'utf8');
  assert(gitignore.includes('upload.keystore.properties') && gitignore.includes('*.jks'));
});

check('2. android/app/build.gradle loads release signing config dynamically from upload.keystore.properties', () => {
  assert(appGradle.includes('upload.keystore.properties'));
  assert(appGradle.includes('signingConfigs'));
  assert(appGradle.includes('release'));
});

check('3. Stale Mappls plugins/config artifacts are cleanly absent after Google Maps migration', () => {
  assert(!fs.existsSync(path.join(__dirname, 'plugins/withMappls.js')), 'Legacy withMappls plugin should remain removed');
});

console.log(`\n RESULTS: ${passed} PASSED, ${failed} FAILED (Total Tests: ${passed + failed})`);
process.exit(failed === 0 ? 0 : 1);
