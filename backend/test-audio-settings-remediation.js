/**
 * JesFi Backend Audio Settings & Browser Playback Remediation Test Suite
 *
 * Verifies:
 * 1. Express route matching for GET, POST, PATCH, and DELETE on /api/admin/settings/order-success-sound
 * 2. Static /uploads middleware config: Cross-Origin-Resource-Policy and Access-Control-Allow-Origin
 * 3. Helmet security config: crossOriginResourcePolicy set to 'cross-origin'
 * 4. Audio upload multer filter: supports mp3, mpeg, wav, m4a, aac, ogg, webm, and startsWith('audio/')
 * 5. Extension normalization (.mpeg -> .mp3) for universal browser HTML5 <audio> support
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== STARTING AUDIO SETTINGS & BROWSER PLAYBACK REMEDIATION TEST SUITE ===\n');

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

// 1. Router Route Matching Verification
console.log('--- 1. Audio Settings Router Endpoints ---');

const express = require('./node_modules/express');
const audioRouter = require('./src/routes/audioSettings');
const app = express();
app.use('/api/admin/settings', audioRouter);
app.use('/api/admin', audioRouter);
app.use('/api/homepage', audioRouter);

function findMatchingRoute(app, method, url) {
  let matched = false;
  // Use Express router match simulation
  for (const layer of app._router.stack) {
    if (layer.name === 'router') {
      const prefix = layer.regexp.source
        .replace('^\\', '')
        .replace('\\/?(?=\\/|$)', '')
        .replace(/\\\//g, '/');
      
      if (url.startsWith(prefix)) {
        const subPath = url.slice(prefix.length) || '/';
        for (const subLayer of layer.handle.stack) {
          if (subLayer.route) {
            const routeMethods = subLayer.route.methods;
            const routePath = subLayer.route.path;
            const pathMatches = Array.isArray(routePath)
              ? routePath.includes(subPath)
              : routePath === subPath;
            if (routeMethods[method.toLowerCase()] && pathMatches) {
              matched = true;
              break;
            }
          }
        }
      }
    }
  }
  return matched;
}

it('Matches GET /api/admin/settings/order-success-sound', () => {
  assert.ok(findMatchingRoute(app, 'GET', '/api/admin/settings/order-success-sound'), 'Must match GET /order-success-sound under /api/admin/settings');
});

it('Matches POST /api/admin/settings/order-success-sound (Adding new music from dashboard)', () => {
  assert.ok(findMatchingRoute(app, 'POST', '/api/admin/settings/order-success-sound'), 'Must match POST /order-success-sound under /api/admin/settings');
});

it('Matches PATCH /api/admin/settings/order-success-sound/toggle (Toggling mute/active)', () => {
  assert.ok(findMatchingRoute(app, 'PATCH', '/api/admin/settings/order-success-sound/toggle'), 'Must match PATCH /order-success-sound/toggle under /api/admin/settings');
});

it('Matches DELETE /api/admin/settings/order-success-sound (Resetting to default track)', () => {
  assert.ok(findMatchingRoute(app, 'DELETE', '/api/admin/settings/order-success-sound'), 'Must match DELETE /order-success-sound under /api/admin/settings');
});

it('Matches public GET /api/homepage/order-success-sound for customer app', () => {
  assert.ok(findMatchingRoute(app, 'GET', '/api/homepage/order-success-sound'), 'Must match GET /order-success-sound under /api/homepage');
});

// 2. Helmet & CORS Verification
console.log('\n--- 2. Server Helmet & Static /uploads Security Headers ---');

const serverSrc = fs.readFileSync(path.join(__dirname, 'src/server.js'), 'utf8');

it('Server configures Helmet with crossOriginResourcePolicy: { policy: "cross-origin" }', () => {
  assert.ok(serverSrc.includes("crossOriginResourcePolicy: { policy: 'cross-origin' }") || serverSrc.includes('crossOriginResourcePolicy: { policy: "cross-origin" }'), 'Must set cross-origin CORP in Helmet');
});

it('Server /uploads endpoint explicitly sets Cross-Origin-Resource-Policy and Access-Control-Allow-Origin', () => {
  assert.ok(serverSrc.includes("res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin')"), 'Must set Cross-Origin-Resource-Policy on /uploads');
  assert.ok(serverSrc.includes("res.setHeader('Access-Control-Allow-Origin', '*')"), 'Must set Access-Control-Allow-Origin on /uploads');
  assert.ok(serverSrc.includes("res.setHeader('Accept-Ranges', 'bytes')"), 'Must set Accept-Ranges: bytes for audio streaming');
});

// 3. Audio Multer Middleware Verification
console.log('\n--- 3. Audio Upload Middleware & Format Normalization ---');

const uploadSrc = fs.readFileSync(path.join(__dirname, 'src/middleware/upload.js'), 'utf8');

it('upload middleware supports .webm and startsWith("audio/") MIME types', () => {
  assert.ok(uploadSrc.includes("file.mimetype.startsWith('audio/')"), 'Must accept any standard audio MIME type');
  assert.ok(uploadSrc.includes('.webm'), 'Must support webm audio');
});

const audioRouteSrc = fs.readFileSync(path.join(__dirname, 'src/routes/audioSettings.js'), 'utf8');

it('audioSettings route normalizes .mpeg audio to .mp3 so browsers natively stream as audio/mpeg', () => {
  assert.ok(audioRouteSrc.includes("if (ext === '.mpeg') ext = '.mp3';"), 'Must normalize .mpeg to .mp3');
});

// 4. Admin Dashboard Audio Player Component Verification
console.log('\n--- 4. Admin Dashboard Audio Player Component ---');

const componentSrc = fs.readFileSync(
  path.join(__dirname, '../admin-dashboard/src/components/settings/OrderSuccessAudioSettingsCard.jsx'),
  'utf8'
);

it('OrderSuccessAudioSettingsCard renders native <audio controls> player for in-browser listening', () => {
  assert.ok(componentSrc.includes('<audio'), 'Must contain <audio element');
  assert.ok(componentSrc.includes('controls'), 'Must include native controls attribute');
  assert.ok(componentSrc.includes('audioRef.current.load()'), 'Must call audio.load() on URL update');
});

it('OrderSuccessAudioSettingsCard handles audio playback error codes for actionable feedback', () => {
  assert.ok(componentSrc.includes('mediaErr.code'), 'Must inspect media error codes');
  assert.ok(componentSrc.includes('Audio aborted by browser'), 'Must have user-friendly message mappings');
});

console.log(`\n=== TEST SUMMARY ===`);
console.log(`Passed: ${passCount}`);
console.log(`Failed: ${failCount}`);

if (failCount > 0) {
  process.exit(1);
} else {
  console.log('ALL AUDIO SETTINGS & BROWSER PLAYBACK REMEDIATION TESTS PASSED!\n');
}
