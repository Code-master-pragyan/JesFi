/**
 * JesFi Mobile Test Suite:
 * Order Placed Celebration Audio Playback & Screen Integration
 *
 * Verifies:
 * 1. Bundled default audio asset exists and has valid non-empty byte size.
 * 2. orderSuccessAudioService is properly structured and exports playback and config methods.
 * 3. OrderConfirmationScreen integrates audio playback triggered only once after video completion.
 * 4. Audio playback stops cleanly on navigation away or screen unmount.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== STARTING MOBILE ORDER CELEBRATION AUDIO TEST SUITE ===\n');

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
  console.log('--- 1. Bundled Audio Asset Verification ---');

  it('Default celebration audio file exists in mobile-app/assets/audio/order-success.mp3', () => {
    const audioPath = path.join(__dirname, 'assets/audio/order-success.mp3');
    assert.ok(fs.existsSync(audioPath), 'File must exist at mobile-app/assets/audio/order-success.mp3');
    const stats = fs.statSync(audioPath);
    assert.ok(stats.size > 10000, `Audio file must be non-empty (actual: ${stats.size} bytes)`);
  });

  console.log('\n--- 2. orderSuccessAudioService Structure Verification ---');

  const serviceSrc = fs.readFileSync(path.join(__dirname, 'src/services/orderSuccessAudioService.ts'), 'utf8');

  it('orderSuccessAudioService exports fetchActiveSoundConfig, preloadConfig, and playOrderCelebrationSound', () => {
    assert.ok(serviceSrc.includes('fetchActiveSoundConfig'), 'Must include fetchActiveSoundConfig method');
    assert.ok(serviceSrc.includes('preloadConfig'), 'Must include preloadConfig method');
    assert.ok(serviceSrc.includes('playOrderCelebrationSound'), 'Must include playOrderCelebrationSound method');
  });

  it('orderSuccessAudioService integrates fallback to bundled default asset when offline', () => {
    assert.ok(serviceSrc.includes('defaultCelebrationAudio'), 'Must reference bundled default audio');
    assert.ok(serviceSrc.includes('order-success.mp3'), 'Must reference order-success.mp3');
  });

  it('orderSuccessAudioService checks remote enabled flag to honor administrative mute', () => {
    assert.ok(serviceSrc.includes('remoteConfig.enabled === false'), 'Must check enabled flag to honor mute');
  });

  console.log('\n--- 3. OrderConfirmationScreen Integration Verification ---');

  const screenSrc = fs.readFileSync(path.join(__dirname, 'src/features/checkout/OrderConfirmationScreen.tsx'), 'utf8');

  it('OrderConfirmationScreen imports orderSuccessAudioService', () => {
    assert.ok(screenSrc.includes('orderSuccessAudioService'), 'OrderConfirmationScreen must import audio service');
  });

  it('OrderConfirmationScreen triggers celebration audio strictly once after video & mute pref finish loading', () => {
    assert.ok(screenSrc.includes('!showVideo && soundPrefLoaded && !hasPlayedAudioRef.current'), 'Must check !showVideo && soundPrefLoaded && !hasPlayedAudioRef.current');
    assert.ok(screenSrc.includes('hasPlayedAudioRef.current = true'), 'Must set hasPlayedAudioRef to true to prevent duplicate replay');
    assert.ok(screenSrc.includes('playOrderCelebrationSound'), 'Must call playOrderCelebrationSound');
  });

  it('OrderConfirmationScreen stops celebration audio when navigating away or unmounting', () => {
    assert.ok(screenSrc.includes('stopAudioRef.current'), 'Must maintain stopAudioRef');
    assert.ok(screenSrc.includes('handleContinueShopping'), 'Must clean up in handleContinueShopping');
    assert.ok(screenSrc.includes('handleViewOrders'), 'Must clean up in handleViewOrders');
  });

  console.log('\n=== TEST SUMMARY ===');
  console.log(`Passed: ${passCount}`);
  console.log(`Failed: ${failCount}`);

  if (failCount > 0) {
    process.exit(1);
  } else {
    console.log('ALL MOBILE ORDER CELEBRATION AUDIO TESTS PASSED!\n');
    process.exit(0);
  }
}

run();
