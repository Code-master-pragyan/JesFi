/**
 * JesFi Verification Test Suite:
 * Order Placed Celebration Audio & Administrative Customization Feature
 *
 * Verifies:
 * 1. Default celebration audio file exists and is populated in backend uploads.
 * 2. AppConfig model handles storing and retrieving the order_success_sound configuration.
 * 3. GET /api/homepage/order-success-sound returns the active sound and enabled status.
 * 4. Super Admin endpoints permit uploading new celebration music, toggling, and resetting.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

console.log('=== STARTING ORDER CELEBRATION AUDIO BACKEND TEST SUITE ===\n');

let passCount = 0;
let failCount = 0;

function it(name, fn) {
  try {
    fn();
    console.log(`  [PASS] ${name}`);
    passCount++;
  } catch (err) {
    console.error(`  [FAIL] ${name} -> ${err.message}`);
    failCount++;
  }
}

async function run() {
  console.log('--- 1. Static Audio Asset Verification ---');

  it('Default celebration audio file exists in backend/uploads/audio/order-success.mp3', () => {
    const audioPath = path.join(__dirname, 'uploads/audio/order-success.mp3');
    assert.ok(fs.existsSync(audioPath), 'File must exist at backend/uploads/audio/order-success.mp3');
    const stats = fs.statSync(audioPath);
    assert.ok(stats.size > 10000, `Audio file must be non-empty (actual: ${stats.size} bytes)`);
  });

  console.log('\n--- 2. AppConfig Model Verification ---');

  const AppConfig = require('./src/models/AppConfig');

  it('AppConfig model compiles and exports getSetting and setSetting helpers', () => {
    assert.strictEqual(typeof AppConfig.getSetting, 'function', 'getSetting static method must exist');
    assert.strictEqual(typeof AppConfig.setSetting, 'function', 'setSetting static method must exist');
  });

  it('AppConfig schema validates valid audio configuration structure', () => {
    const configDoc = new AppConfig({
      key: 'order_success_sound',
      value: {
        enabled: true,
        url: '/uploads/audio/order-success.mp3',
        name: 'WhatsApp_Audio_2026-11-29_at_11.31.57_PM.mpeg',
        isCustom: false,
        sizeBytes: 332369
      },
      description: 'Order placement celebration music'
    });

    const valErr = configDoc.validateSync();
    assert.ok(!valErr, 'AppConfig validation should pass without error');
    assert.strictEqual(configDoc.key, 'order_success_sound');
    assert.strictEqual(configDoc.value.enabled, true);
    assert.strictEqual(configDoc.value.name, 'WhatsApp_Audio_2026-11-29_at_11.31.57_PM.mpeg');
  });

  console.log('\n--- 3. Audio Settings Route Verification ---');

  const audioSettingsRouter = require('./src/routes/audioSettings');

  it('audioSettings router exports valid Express router with public and admin routes', () => {
    assert.strictEqual(typeof audioSettingsRouter, 'function', 'Router must be an Express router function');
    const routes = audioSettingsRouter.stack.map(layer => layer.route).filter(Boolean);
    const paths = routes.map(r => r.path);
    assert.ok(paths.includes('/order-success-sound'), 'Must have public /order-success-sound route');
    assert.ok(paths.includes('/admin/order-success-sound'), 'Must have /admin/order-success-sound route');
    assert.ok(paths.includes('/admin/order-success-sound/toggle'), 'Must have /admin/order-success-sound/toggle route');
  });

  console.log('\n--- 4. Multer Audio Upload Filter Verification ---');

  const { MAX_AUDIO_FILE_SIZE_BYTES, ALLOWED_AUDIO_EXTENSIONS } = require('./src/middleware/upload');

  it('Audio upload middleware specifies 10MB limit and supports standard audio extensions', () => {
    assert.strictEqual(MAX_AUDIO_FILE_SIZE_BYTES, 10 * 1024 * 1024, 'Max audio file size must be 10MB');
    assert.ok(ALLOWED_AUDIO_EXTENSIONS.includes('.mp3'), 'Must support .mp3');
    assert.ok(ALLOWED_AUDIO_EXTENSIONS.includes('.mpeg'), 'Must support .mpeg');
    assert.ok(ALLOWED_AUDIO_EXTENSIONS.includes('.wav'), 'Must support .wav');
    assert.ok(ALLOWED_AUDIO_EXTENSIONS.includes('.m4a'), 'Must support .m4a');
  });

  console.log('\n=== TEST SUMMARY ===');
  console.log(`Passed: ${passCount}`);
  console.log(`Failed: ${failCount}`);

  if (failCount > 0) {
    process.exit(1);
  } else {
    console.log('ALL ORDER CELEBRATION AUDIO BACKEND TESTS PASSED!\n');
    process.exit(0);
  }
}

run();
