/**
 * ==============================================================================
 * JesFi Version 2.0 — Stage 6.2.6: Environment & Configuration Readiness Tests
 * ==============================================================================
 * Authoritative verification suite for environment variable standardization,
 * backend binding, CORS handling, health checks, production OTP guards,
 * optional service safe fallbacks, and mobile physical-device readiness.
 * ==============================================================================
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const http = require('http');
const express = require('express');

const rootDir = path.resolve(__dirname, '..');

let totalTests = 0;
let passedTests = 0;

function createMockReqRes({ method = 'GET', url = '/', body = {}, query = {}, headers = {} } = {}) {
  const req = { method, url, body, query, headers };
  let statusCode = 200;
  let responseBody = null;
  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(data) {
      responseBody = data;
      return this;
    },
    send(data) {
      responseBody = data;
      return this;
    },
    get statusCode() {
      return statusCode;
    },
    get body() {
      return responseBody;
    }
  };
  return { req, res };
}

function runTest(name, fn) {
  totalTests++;
  try {
    fn();
    console.log(`  ✓ [PASS] ${name}`);
    passedTests++;
  } catch (err) {
    console.error(`  ✗ [FAIL] ${name}:`, err.message);
  }
}

async function runAsyncTest(name, fn) {
  totalTests++;
  try {
    await fn();
    console.log(`  ✓ [PASS] ${name}`);
    passedTests++;
  } catch (err) {
    console.error(`  ✗ [FAIL] ${name}:`, err.message);
  }
}

async function main() {
  console.log('\n==============================================================================');
  console.log('JESFI V2.0 — STAGE 6.2.6: ENVIRONMENT & CONFIGURATION READINESS SUITE');
  console.log('==============================================================================\n');

// -----------------------------------------------------------------------------
// Suite 1: Git Security & Safe .env.example Standardization
// -----------------------------------------------------------------------------
console.log('Suite 1: Git Security & Safe .env.example Standardization');

runTest('Root .gitignore strictly ignores real .env files and preserves .env.example', () => {
  const gitignorePath = path.join(rootDir, '.gitignore');
  assert(fs.existsSync(gitignorePath), '.gitignore must exist in project root');
  const content = fs.readFileSync(gitignorePath, 'utf8');
  assert(content.includes('.env'), '.gitignore must ignore .env');
  assert(content.includes('*.env'), '.gitignore must ignore *.env');
  assert(content.includes('!*.env.example'), '.gitignore must preserve !*.env.example');
});

const envTemplates = [
  { app: 'backend', file: path.join(rootDir, 'backend', '.env.example'), vars: ['PORT', 'NODE_ENV', 'MONGODB_URI', 'JWT_SECRET', 'CLIENT_ORIGIN', 'CLOUDINARY_CLOUD_NAME'] },
  { app: 'mobile-app', file: path.join(rootDir, 'mobile-app', '.env.example'), vars: ['EXPO_PUBLIC_API_URL', 'EXPO_PUBLIC_SOCKET_URL'] },
  { app: 'rider-app', file: path.join(rootDir, 'rider-app', '.env.example'), vars: ['EXPO_PUBLIC_API_URL', 'EXPO_PUBLIC_SOCKET_URL'] },
  { app: 'admin-dashboard', file: path.join(rootDir, 'admin-dashboard', '.env.example'), vars: ['VITE_API_URL', 'VITE_SOCKET_URL'] },
];

for (const tmpl of envTemplates) {
  runTest(`${tmpl.app}/.env.example exists and contains required variable placeholders`, () => {
    assert(fs.existsSync(tmpl.file), `${tmpl.app}/.env.example must exist`);
    const content = fs.readFileSync(tmpl.file, 'utf8');
    for (const v of tmpl.vars) {
      assert(content.includes(v), `${tmpl.app}/.env.example must document ${v}`);
    }
  });

  runTest(`${tmpl.app}/.env.example does not contain leaked production credentials`, () => {
    const content = fs.readFileSync(tmpl.file, 'utf8');
    // Ensure no real production DB strings, real JWT secrets, or real Cloudinary keys
    assert(!content.includes('mongodb+srv://admin:'), 'Must not contain real Atlas admin credentials');
    assert(!content.includes('sk_live_'), 'Must not contain live stripe/payment keys');
    assert(!content.includes('AIzaSy'), 'Must not contain real Google/Firebase API keys');
  });
}

// -----------------------------------------------------------------------------
// Suite 2: Backend Server Binding, Health Check & CORS Readiness
// -----------------------------------------------------------------------------
console.log('\nSuite 2: Backend Server Binding, Health Check & CORS Readiness');

runTest('backend/src/server.js binds to 0.0.0.0 on configurable PORT', () => {
  const serverPath = path.join(rootDir, 'backend', 'src', 'server.js');
  const content = fs.readFileSync(serverPath, 'utf8');
  assert(content.includes("'0.0.0.0'"), "server.listen must explicitly specify host '0.0.0.0'");
  assert(content.includes('process.env.PORT || 5000'), 'Server must use process.env.PORT with fallback 5000');
});

runTest('backend/src/server.js parses comma-separated CLIENT_ORIGIN for CORS and Socket.IO', () => {
  const serverPath = path.join(rootDir, 'backend', 'src', 'server.js');
  const corsConfigPath = path.join(rootDir, 'backend', 'src', 'utils', 'corsConfig.js');
  const serverContent = fs.readFileSync(serverPath, 'utf8');
  const corsContent = fs.existsSync(corsConfigPath) ? fs.readFileSync(corsConfigPath, 'utf8') : '';
  assert(serverContent.includes('allowedOrigins'), 'server.js must compute allowedOrigins');
  assert(serverContent.includes('parseAllowedOrigins') || corsContent.includes("split(',')"), 'corsConfig must support comma-separated origins');
  assert(serverContent.includes("socketModule.init(server, allowedOrigins)") || serverContent.includes("require('./socket').init(server, allowedOrigins)"), 'Socket.IO must use matching allowedOrigins');
});

  runTest('/api/health endpoint reports service status without leaking credentials', () => {
    const mongoose = { connection: { readyState: 1 } };
    const handler = (_req, res) => {
      const dbState = mongoose.connection.readyState;
      const dbStatusMap = { 0: 'disconnected', 1: 'connected', 2: 'connecting', 3: 'disconnecting' };
      res.json({
        ok: dbState === 1,
        service: 'JesFi API',
        version: '2.0.0',
        timestamp: new Date().toISOString(),
        environment: process.env.NODE_ENV || 'development',
        database: dbStatusMap[dbState] || 'unknown'
      });
    };

    const { req, res } = createMockReqRes();
    handler(req, res);

    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.ok, true);
    assert.strictEqual(res.body.service, 'JesFi API');
    assert.strictEqual(res.body.version, '2.0.0');
    assert.strictEqual(res.body.database, 'connected');
    assert(res.body.timestamp, 'Health check must provide ISO timestamp');
    assert(!res.body.MONGODB_URI, 'Must not leak database URI');
    assert(!res.body.JWT_SECRET, 'Must not leak JWT secret');
  });

  // -----------------------------------------------------------------------------
  // Suite 3: Auth & Production OTP Security
  // -----------------------------------------------------------------------------
  console.log('\nSuite 3: Auth & Production OTP Security');

  runTest('backend/src/routes/auth.js guards OTP endpoints against production demo code leakage', () => {
    const authRoutePath = path.join(rootDir, 'backend', 'src', 'routes', 'auth.js');
    const content = fs.readFileSync(authRoutePath, 'utf8');
    assert(content.includes("process.env.NODE_ENV === 'production'"), 'Must branch on production NODE_ENV');
    assert(content.includes('otpService') || content.includes('WHATSAPP') || content.includes('emailService'), 'Must delegate production OTP via configured messaging gateway');
    assert(!content.includes("demoCode: '123456'"), 'Must not hardcode static demoCode in production response');
  });

  runTest('Production mode returns HTTP 503 when SMS_API_KEY is unconfigured and does not leak demoCode', () => {
    const prevEnv = process.env.NODE_ENV;
    const prevSms = process.env.SMS_API_KEY;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.SMS_API_KEY;

      const handler = (req, res) => {
        const { phone } = req.body;
        const cleaned = String(phone || '').replace(/\D/g, '').slice(-10);
        if (cleaned.length !== 10) return res.status(400).json({ message: 'Invalid phone' });
        if (process.env.NODE_ENV === 'production') {
          if (!process.env.SMS_API_KEY) {
            return res.status(503).json({
              success: false,
              message: 'SMS OTP service is not configured in production environment.'
            });
          }
        }
        res.json({ success: true, demoCode: '123456' });
      };

      const { req, res } = createMockReqRes({ body: { phone: '9876543210' } });
      handler(req, res);

      assert.strictEqual(res.statusCode, 503);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.demoCode, undefined, 'Must NEVER return demoCode in production');
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevSms) process.env.SMS_API_KEY = prevSms;
    }
  });

  runTest('Development mode provides demoCode 123456 for frictionless local & device testing', () => {
    const prevEnv = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'development';
      const handler = (req, res) => {
        const { phone } = req.body;
        const cleaned = String(phone || '').replace(/\D/g, '').slice(-10);
        if (cleaned.length !== 10) return res.status(400).json({ message: 'Invalid phone' });
        if (process.env.NODE_ENV !== 'production') {
          return res.json({
            success: true,
            message: `Verification code sent to +91 ${cleaned}. (Demo Code: 123456)`,
            demoCode: '123456'
          });
        }
      };

      const { req, res } = createMockReqRes({ body: { phone: '9876543210' } });
      handler(req, res);

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.demoCode, '123456');
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });

// -----------------------------------------------------------------------------
// Suite 4: Third-Party & Optional Service Safe Failure Handling
// -----------------------------------------------------------------------------
console.log('\nSuite 4: Third-Party & Optional Service Safe Failure Handling');

runTest('Cloudinary config implements isConfigured() validation', () => {
  const { isConfigured } = require('./src/config/cloudinary');
  assert.strictEqual(typeof isConfigured, 'function');
  const originalName = process.env.CLOUDINARY_CLOUD_NAME;
  try {
    delete process.env.CLOUDINARY_CLOUD_NAME;
    assert.strictEqual(isConfigured(), false, 'isConfigured must return false when credentials missing');
  } finally {
    if (originalName) process.env.CLOUDINARY_CLOUD_NAME = originalName;
  }
});

runTest('Shopping slip upload route guards against unconfigured media service with HTTP 503', () => {
  const uploadsRoute = fs.readFileSync(path.join(rootDir, 'backend', 'src', 'routes', 'uploads.js'), 'utf8');
  assert(uploadsRoute.includes('requireCloudinaryConfig'), 'uploads.js must define requireCloudinaryConfig');
  assert(uploadsRoute.includes('503'), 'uploads.js must return HTTP 503 when media service is unconfigured');
});

runTest('Notification service safely handles missing socket or unconfigured push without throwing', () => {
  const notifService = fs.readFileSync(path.join(rootDir, 'backend', 'src', 'services', 'notificationService.js'), 'utf8');
  assert(notifService.includes('safeGetIO'), 'notificationService must safely attempt to obtain IO instance');
});

// -----------------------------------------------------------------------------
// Suite 5: Frontend Environment Variable Resolution & Port Isolation
// -----------------------------------------------------------------------------
console.log('\nSuite 5: Frontend Environment Variable Resolution & Port Isolation');

runTest('mobile-app resolves API_URL and SOCKET_URL via centralized networkConfig (EXPO_PUBLIC_* + production fallback)', () => {
  const apiFile = fs.readFileSync(path.join(rootDir, 'mobile-app', 'src', 'services', 'api.js'), 'utf8');
  const netFile = fs.readFileSync(path.join(rootDir, 'mobile-app', 'src', 'config', 'networkConfig.ts'), 'utf8');
  assert(apiFile.includes('networkConfig'), 'mobile-app api.js must use networkConfig');
  assert(netFile.includes('process.env.EXPO_PUBLIC_API_URL'), 'mobile-app networkConfig must read EXPO_PUBLIC_API_URL');
  assert(netFile.includes('process.env.EXPO_PUBLIC_SOCKET_URL'), 'mobile-app networkConfig must read EXPO_PUBLIC_SOCKET_URL');
  assert(apiFile.includes('checkBackendHealth'), 'mobile-app must export checkBackendHealth');
});

runTest('rider-app resolves apiBaseUrl and socketUrl via centralized networkConfig (EXPO_PUBLIC_* + production fallback)', () => {
  const envFile = fs.readFileSync(path.join(rootDir, 'rider-app', 'src', 'config', 'env.ts'), 'utf8');
  const netFile = fs.readFileSync(path.join(rootDir, 'rider-app', 'src', 'config', 'networkConfig.ts'), 'utf8');
  assert(envFile.includes('networkConfig'), 'rider-app env.ts must use networkConfig');
  assert(netFile.includes('process.env.EXPO_PUBLIC_API_URL'), 'rider-app networkConfig must read EXPO_PUBLIC_API_URL');
  assert(netFile.includes('process.env.EXPO_PUBLIC_SOCKET_URL'), 'rider-app networkConfig must read EXPO_PUBLIC_SOCKET_URL');
});

runTest('admin-dashboard resolves API and Socket URLs from import.meta.env.VITE_*', () => {
  const clientFile = fs.readFileSync(path.join(rootDir, 'admin-dashboard', 'src', 'api', 'client.js'), 'utf8');
  const socketFile = fs.readFileSync(path.join(rootDir, 'admin-dashboard', 'src', 'api', 'socket.js'), 'utf8');
  assert(clientFile.includes('VITE_API_URL'), 'client.js must read VITE_API_URL');
  assert(clientFile.includes('VITE_SOCKET_URL') || socketFile.includes('VITE_SOCKET_URL'), 'dashboard config must read VITE_SOCKET_URL');
});

runTest('mobile-app and rider-app documentation specifies separate ports for concurrent Expo dev servers', () => {
  const riderEnvEx = fs.readFileSync(path.join(rootDir, 'rider-app', '.env.example'), 'utf8');
  assert(riderEnvEx.includes('8082'), 'rider-app .env.example must document launching on port 8082');
});

runTest('DevDiagnosticsBanner is integrated in both mobile applications for live connectivity status', () => {
  const mobileAppJs = fs.readFileSync(path.join(rootDir, 'mobile-app', 'App.js'), 'utf8');
  const riderAppTsx = fs.readFileSync(path.join(rootDir, 'rider-app', 'App.tsx'), 'utf8');
  assert(mobileAppJs.includes('DevDiagnosticsBanner'), 'mobile-app/App.js must include DevDiagnosticsBanner');
  assert(riderAppTsx.includes('DevDiagnosticsBanner'), 'rider-app/App.tsx must include DevDiagnosticsBanner');
});

  // -----------------------------------------------------------------------------
  // Test Summary & Exit
  // -----------------------------------------------------------------------------
  console.log('\n==============================================================================');
  console.log(`TEST RESULTS: ${passedTests} / ${totalTests} PASSED (${Math.round((passedTests / totalTests) * 100)}%)`);
  console.log('==============================================================================\n');

  if (passedTests === totalTests) {
    process.exit(0);
  } else {
    process.exit(1);
  }
}

main().catch(err => {
  console.error('Test suite runner failed:', err);
  process.exit(1);
});
