/**
 * JesFi Stage 6.2.2 — Customer Authentication Security Remediation Test Suite
 *
 * Verifies remediation of ISS-02 (Customer Mobile App Mock-Authentication Fallback).
 *
 * 13 Mandated Scenarios:
 *  1. Successful backend OTP verification
 *  2. Genuine backend-issued token persistence
 *  3. Successful /api/auth/me session restoration
 *  4. Missing-token behavior
 *  5. Invalid-token behavior
 *  6. Expired-token behavior
 *  7. OTP verification failure
 *  8. Backend/network unavailable behavior
 *  9. Non-customer role rejection
 * 10. Logout and session cleanup
 * 11. Protected API request authorization
 * 12. No mock-token fallback after backend failure
 * 13. No demo authentication path in production application bundle
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

// Resolve jsonwebtoken from backend node_modules if not directly in mobile-app
let jwt;
try {
  jwt = require('jsonwebtoken');
} catch {
  jwt = require(path.join(__dirname, '..', 'backend', 'node_modules', 'jsonwebtoken'));
}

console.log('================================================================');
console.log(' JESFI v2.0 — STAGE 6.2.2: CUSTOMER AUTH SECURITY REMEDIATION');
console.log(' Verifying Remediation of Audit Finding ISS-02');
console.log('================================================================\n');

let passCount = 0;
let failCount = 0;

function it(desc, fn) {
  try {
    fn();
    console.log(`  [PASS] ${desc}`);
    passCount++;
  } catch (err) {
    console.error(`  [FAIL] ${desc} -> ${err.message}`);
    failCount++;
  }
}

async function itAsync(desc, fn) {
  try {
    await fn();
    console.log(`  [PASS] ${desc}`);
    passCount++;
  } catch (err) {
    console.error(`  [FAIL] ${desc} -> ${err.message}`);
    failCount++;
  }
}

// --------------------------------------------------------------------------
// Test Harness Setup: Mock react-native & in-memory async-storage
// --------------------------------------------------------------------------
const Module = require('module');
const originalRequire = Module.prototype.require;

const mockStorageStore = {};
const mockAsyncStorage = {
  getItem: async (key) => (key in mockStorageStore ? mockStorageStore[key] : null),
  setItem: async (key, val) => { mockStorageStore[key] = String(val); },
  removeItem: async (key) => { delete mockStorageStore[key]; },
  clear: async () => { Object.keys(mockStorageStore).forEach(k => delete mockStorageStore[k]); }
};
mockAsyncStorage.default = mockAsyncStorage;

const mockReactNative = {
  Platform: { OS: 'android', select: obj => obj.android || obj.default },
  AccessibilityInfo: { isReduceMotionEnabled: async () => false }
};

try {
  const rnPath = require.resolve('react-native');
  require.cache[rnPath] = { id: rnPath, filename: rnPath, loaded: true, exports: mockReactNative };
} catch (e) {}

Module.prototype.require = function(request) {
  if (request === 'react-native') {
    return mockReactNative;
  }
  if (request === '@react-native-async-storage/async-storage') {
    return mockAsyncStorage;
  }
  return originalRequire.apply(this, arguments);
};

// Transpile ESM in mobile-app src/*.js
const originalJsLoader = require.extensions['.js'];
require.extensions['.js'] = function(module, filename) {
  if (filename.includes(path.join('mobile-app', 'src'))) {
    const source = fs.readFileSync(filename, 'utf8');
    const compiled = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
      }
    });
    module._compile(compiled.outputText, filename);
  } else {
    originalJsLoader(module, filename);
  }
};

// TypeScript loader
require.extensions['.ts'] = function(module, filename) {
  const source = fs.readFileSync(filename, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.React
    }
  });
  module._compile(compiled.outputText, filename);
};
require.extensions['.tsx'] = require.extensions['.ts'];

const JWT_SECRET = process.env.JWT_SECRET || 'jesfi_test_jwt_secret_remediation_suite_min_32_chars';
process.env.JWT_SECRET = JWT_SECRET;

// Load auth modules
const { authService, TEST_CREDENTIALS, decodeJwtPayload } = require('./src/features/auth/authService');
const { authStorageService } = require('./src/services/authStorageService');
const { auth: backendAuthMiddleware } = require('../backend/src/middleware');

// In-memory backend router simulation matching backend/src/routes/auth.js
function createBackendToken(user) {
  return jwt.sign(
    {
      sub: user.id || user._id,
      role: user.role,
      shop: user.shop || null,
      town: user.town || null
    },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

// Helper to mock global.fetch cleanly
let customFetchHandler = null;
const originalFetch = global.fetch;

global.fetch = async function(url, options = {}) {
  if (customFetchHandler) {
    return customFetchHandler(url, options);
  }

  // Default handler emulating backend/src/routes/auth.js
  const urlStr = String(url);
  const method = (options.method || 'GET').toUpperCase();
  const body = options.body ? JSON.parse(options.body) : {};
  const headers = options.headers || {};
  const authHeader = headers['Authorization'] || headers['authorization'] || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  // 1. POST /api/auth/otp/request
  if (urlStr.includes('/api/auth/otp/request') && method === 'POST') {
    const cleaned = String(body.phone || '').replace(/\D/g, '').slice(-10);
    if (cleaned.length !== 10) {
      return {
        ok: false,
        status: 400,
        json: async () => ({ message: 'Please provide a valid 10-digit mobile number.' })
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        message: `Verification code sent to +91 ${cleaned}. (Demo Code: 123456)`,
        demoCode: '123456'
      })
    };
  }

  // 2. POST /api/auth/otp/verify
  if (urlStr.includes('/api/auth/otp/verify') && method === 'POST') {
    const cleanedPhone = String(body.phone || '').replace(/\D/g, '').slice(-10);
    const cleanedOtp = String(body.otp || '').trim();

    if (cleanedPhone.length !== 10) {
      return {
        ok: false,
        status: 400,
        json: async () => ({ message: 'Please provide a valid 10-digit mobile number.' })
      };
    }
    if (cleanedOtp !== '123456') {
      return {
        ok: false,
        status: 400,
        json: async () => ({ message: 'Invalid verification code. Please enter 123456.' })
      };
    }

    const customerUser = {
      id: `usr_${cleanedPhone}`,
      _id: `usr_${cleanedPhone}`,
      name: cleanedPhone === '9999900000' ? 'JesFi Valued Customer' : `Customer ${cleanedPhone.slice(-4)}`,
      email: `customer_${cleanedPhone}@jesfi.app`,
      phone: cleanedPhone,
      role: 'customer',
      coins: 50,
      addresses: []
    };

    const genuineToken = createBackendToken(customerUser);

    return {
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        message: 'Phone verified successfully.',
        token: genuineToken,
        user: customerUser
      })
    };
  }

  // 3. GET /api/auth/me
  if (urlStr.includes('/api/auth/me') && method === 'GET') {
    if (!token) {
      return {
        ok: false,
        status: 401,
        json: async () => ({ message: 'Authentication required. Missing token.' })
      };
    }
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id: decoded.sub,
          _id: decoded.sub,
          name: 'JesFi Valued Customer',
          email: 'customer_9999900000@jesfi.app',
          phone: '9999900000',
          role: decoded.role,
          coins: 50,
          addresses: []
        })
      };
    } catch (e) {
      return {
        ok: false,
        status: 401,
        json: async () => ({ message: 'Invalid or expired token.' })
      };
    }
  }

  return {
    ok: false,
    status: 404,
    json: async () => ({ message: 'Not found' })
  };
};

// --------------------------------------------------------------------------
// TEST EXECUTION
// --------------------------------------------------------------------------
(async () => {
  try {
    // ========================================================================
    // Scenario 1: Successful backend OTP verification
    // ========================================================================
    console.log('--- 1. Successful Backend OTP Verification ---');
    await itAsync('1.1 verifyOtp returns genuine backend-signed JWT and customer profile', async () => {
      const res = await authService.verifyOtp('9999900000', '123456');
      assert.strictEqual(res.success, true, 'OTP verification must succeed');
      assert(res.token, 'Must return token');
      assert(res.token.split('.').length === 3, 'Token must be a valid 3-part JWT');
      assert.notStrictEqual(res.token, 'jesfi_demo_jwt_token_development_only', 'Token must not be mock string');

      // Verify signature with backend secret
      const decoded = jwt.verify(res.token, JWT_SECRET);
      assert.strictEqual(decoded.role, 'customer', 'Token payload must have role=customer');
      assert(decoded.sub, 'Token payload must have user id in sub');

      assert(res.user, 'Must return user object');
      assert.strictEqual(res.user.role, 'customer', 'User object role must be customer');
      assert.strictEqual(res.user.phone, '9999900000', 'User phone must match verified phone');
    });

    // ========================================================================
    // Scenario 2: Genuine backend-issued token persistence
    // ========================================================================
    console.log('\n--- 2. Genuine Backend-Issued Token Persistence ---');
    await itAsync('2.1 Storing genuine token in authStorageService persists token without corruption', async () => {
      const res = await authService.verifyOtp('9999900000', '123456');
      await authStorageService.saveAuth(res.token, res.user);

      const loaded = await authStorageService.loadAuth();
      assert.strictEqual(loaded.token, res.token, 'Persisted token must match verified token');
      assert.strictEqual(loaded.user.role, 'customer', 'Persisted user must be customer');
      assert(!loaded.token.includes('demo'), 'Stored token must not be demo string');
    });

    // ========================================================================
    // Scenario 3: Successful /api/auth/me session restoration
    // ========================================================================
    console.log('\n--- 3. Successful /api/auth/me Session Restoration ---');
    await itAsync('3.1 restoreSession verifies stored token with /api/auth/me and returns authenticated session', async () => {
      const authRes = await authService.verifyOtp('9999900000', '123456');
      await authStorageService.saveAuth(authRes.token, authRes.user);

      const session = await authService.restoreSession();
      assert.strictEqual(session.authenticated, true, 'Session must be authenticated');
      assert.strictEqual(session.token, authRes.token, 'Restored token must match');
      assert(session.user, 'Restored user must exist');
      assert.strictEqual(session.user.role, 'customer', 'Restored user role must be customer');
      assert.strictEqual(session.isNetworkError, undefined, 'Must not report network error on success');
    });

    // ========================================================================
    // Scenario 4: Missing-token behavior
    // ========================================================================
    console.log('\n--- 4. Missing-Token Behavior ---');
    await itAsync('4.1 Missing token in storage yields unauthenticated state without fabricating token', async () => {
      await authStorageService.clearAuth();

      const session = await authService.restoreSession();
      assert.strictEqual(session.authenticated, false, 'Must not be authenticated when token is missing');
      assert.strictEqual(session.token, null, 'Token must be null');
      assert.strictEqual(session.user, null, 'User must be null');

      // Verify storage remains empty
      const current = await authStorageService.loadAuth();
      assert.strictEqual(current.token, null, 'Storage token must remain null');
    });

    // ========================================================================
    // Scenario 5: Invalid-token behavior
    // ========================================================================
    console.log('\n--- 5. Invalid-Token Behavior ---');
    await itAsync('5.1 Malformed or corrupt token is rejected and purged from storage', async () => {
      await authStorageService.saveAuth('corrupted.jwt.signature_invalid', { name: 'Fake User', role: 'customer', phone: '9999900000' });

      const session = await authService.restoreSession();
      assert.strictEqual(session.authenticated, false, 'Invalid token must result in unauthenticated session');
      assert.strictEqual(session.token, null, 'Returned token must be null');

      // Verify corrupt token was purged from storage
      const stored = await authStorageService.loadAuth();
      assert.strictEqual(stored.token, null, 'Corrupt token must be purged from storage');
    });

    await itAsync('5.2 Legacy mock bypass token (jesfi_demo_jwt_token_development_only) is rejected and purged', async () => {
      await authStorageService.saveAuth('jesfi_demo_jwt_token_development_only', { name: 'Demo Customer', role: 'customer', phone: '9999900000' });

      const session = await authService.restoreSession();
      assert.strictEqual(session.authenticated, false, 'Demo mock token must be rejected');
      assert.strictEqual(session.token, null, 'Token must be cleared');

      const stored = await authStorageService.loadAuth();
      assert.strictEqual(stored.token, null, 'Demo mock token must be purged from storage');
    });

    // ========================================================================
    // Scenario 6: Expired-token behavior
    // ========================================================================
    console.log('\n--- 6. Expired-Token Behavior ---');
    await itAsync('6.1 Expired JWT is detected, rejected, and purged from storage', async () => {
      const expiredToken = jwt.sign(
        { sub: 'usr_expired_1', role: 'customer' },
        JWT_SECRET,
        { expiresIn: '-1h' } // Expired 1 hour ago
      );

      await authStorageService.saveAuth(expiredToken, { name: 'Expired User', role: 'customer', phone: '9999900000' });

      const session = await authService.restoreSession();
      assert.strictEqual(session.authenticated, false, 'Expired session must not be authenticated');
      assert(session.error.includes('expired'), 'Error message must note expiration');

      const stored = await authStorageService.loadAuth();
      assert.strictEqual(stored.token, null, 'Expired token must be purged from storage');
    });

    // ========================================================================
    // Scenario 7: OTP verification failure
    // ========================================================================
    console.log('\n--- 7. OTP Verification Failure ---');
    await itAsync('7.1 Incorrect OTP code fails with explicit error and does not produce session', async () => {
      const res = await authService.verifyOtp('9999900000', '000000');
      assert.strictEqual(res.success, false, 'Verification must fail on incorrect code');
      assert(res.error, 'Must provide error message');
      assert(res.error.includes('Invalid verification code'), 'Error should match backend failure message');
      assert.strictEqual(res.token, undefined, 'Token must be undefined');
      assert.strictEqual(res.user, undefined, 'User must be undefined');
    });

    await itAsync('7.2 Incomplete OTP code (less than 6 digits) is rejected client-side', async () => {
      const res = await authService.verifyOtp('9999900000', '1234');
      assert.strictEqual(res.success, false, 'Incomplete code must fail');
      assert(res.error.includes('6-digit'), 'Must mention 6-digit requirement');
    });

    // ========================================================================
    // Scenario 8: Backend/network unavailable behavior
    // ========================================================================
    console.log('\n--- 8. Backend/Network Unavailable Behavior ---');
    await itAsync('8.1 Network error during requestOtp returns clear error without fallback', async () => {
      customFetchHandler = async () => { throw new Error('Fetch failed: network unreachable'); };
      try {
        const res = await authService.requestOtp('9999900000');
        assert.strictEqual(res.success, false, 'Must fail on network outage');
        assert.strictEqual(res.isNetworkError, true, 'isNetworkError must be true');
        assert(res.error.includes('Unable to connect'), 'Must report connection error');
      } finally {
        customFetchHandler = null;
      }
    });

    await itAsync('8.2 Network error during verifyOtp returns error without substituting mock token', async () => {
      customFetchHandler = async () => { throw new Error('Fetch failed: socket hang up'); };
      try {
        const res = await authService.verifyOtp('9999900000', '123456');
        assert.strictEqual(res.success, false, 'Must fail on network error');
        assert.strictEqual(res.isNetworkError, true, 'Must flag isNetworkError');
        assert.strictEqual(res.token, undefined, 'Must NEVER return mock token');
        assert.strictEqual(res.user, undefined, 'Must NEVER return mock user');
      } finally {
        customFetchHandler = null;
      }
    });

    await itAsync('8.3 Network error during restoreSession preserves stored token for safe retry', async () => {
      // Setup a valid token in storage
      const genuineToken = createBackendToken({ id: 'usr_valid_retry', role: 'customer' });
      await authStorageService.saveAuth(genuineToken, { name: 'Retry User', role: 'customer', phone: '9999900000' });

      // Force network error
      customFetchHandler = async () => { throw new Error('Network offline'); };
      try {
        const session = await authService.restoreSession();
        assert.strictEqual(session.authenticated, false, 'Must not authenticate during network outage');
        assert.strictEqual(session.isNetworkError, true, 'Must report network error');
        assert.strictEqual(session.token, genuineToken, 'Must preserve token in session result for retry');

        // Verify token was NOT purged from storage
        const stored = await authStorageService.loadAuth();
        assert.strictEqual(stored.token, genuineToken, 'Token must remain in storage on network failure');
      } finally {
        customFetchHandler = null;
      }
    });

    // ========================================================================
    // Scenario 9: Non-customer role rejection
    // ========================================================================
    console.log('\n--- 9. Non-Customer Role Rejection ---');
    await itAsync('9.1 Rider token is rejected by validateSession and customer role boundary', async () => {
      const riderToken = jwt.sign(
        { sub: 'usr_rider_1', role: 'rider' },
        JWT_SECRET,
        { expiresIn: '1d' }
      );

      const val = await authService.validateSession(riderToken);
      assert.strictEqual(val.success, false, 'Rider token must not validate in customer app');
      assert.strictEqual(val.status, 403, 'Must return HTTP 403 status code');
      assert(val.error.includes('customers only'), 'Must explain application is for customers only');
    });

    await itAsync('9.2 Shop Manager token stored in storage is rejected and purged on restoreSession', async () => {
      const managerToken = jwt.sign(
        { sub: 'usr_mgr_1', role: 'shop_manager' },
        JWT_SECRET,
        { expiresIn: '1d' }
      );
      await authStorageService.saveAuth(managerToken, { name: 'Manager Bob', role: 'shop_manager', phone: '9999900001' });

      const session = await authService.restoreSession();
      assert.strictEqual(session.authenticated, false, 'Non-customer session must not be authenticated');
      assert(session.error.includes('customers only'), 'Error must specify customer restriction');

      const stored = await authStorageService.loadAuth();
      assert.strictEqual(stored.token, null, 'Non-customer token must be purged from storage');
    });

    await itAsync('9.3 Super Admin token is rejected during OTP verification if role returned is not customer', async () => {
      customFetchHandler = async (url) => {
        if (url.includes('/api/auth/otp/verify')) {
          const adminToken = jwt.sign({ sub: 'admin_1', role: 'super_admin' }, JWT_SECRET, { expiresIn: '1d' });
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              token: adminToken,
              user: { id: 'admin_1', role: 'super_admin', name: 'Super Admin' }
            })
          };
        }
      };
      try {
        const res = await authService.verifyOtp('9999900000', '123456');
        assert.strictEqual(res.success, false, 'Non-customer role must be rejected on verification');
        assert(res.error.includes('customers only'), 'Must state app is for customers only');
        assert.strictEqual(res.token, undefined, 'Must not return token for non-customer');
      } finally {
        customFetchHandler = null;
      }
    });

    // ========================================================================
    // Scenario 10: Logout and session cleanup
    // ========================================================================
    console.log('\n--- 10. Logout and Session Cleanup ---');
    await itAsync('10.1 authService.logout() purges persistent storage and in-memory session', async () => {
      const genuineToken = createBackendToken({ id: 'usr_logout_test', role: 'customer' });
      await authStorageService.saveAuth(genuineToken, { name: 'Logout User', role: 'customer', phone: '9999900000' });

      // Confirm stored
      let check = await authStorageService.loadAuth();
      assert.strictEqual(check.token, genuineToken);

      // Perform logout
      await authService.logout();

      // Verify purged
      check = await authStorageService.loadAuth();
      assert.strictEqual(check.token, null, 'Storage token must be null after logout');
      assert.strictEqual(check.user, null, 'Storage user must be null after logout');

      // Verify restoreSession yields unauthenticated
      const session = await authService.restoreSession();
      assert.strictEqual(session.authenticated, false);
      assert.strictEqual(session.token, null);
    });

    // ========================================================================
    // Scenario 11: Protected API request authorization
    // ========================================================================
    console.log('\n--- 11. Protected API Request Authorization ---');
    await itAsync('11.1 Backend auth middleware accepts genuine customer token and populates req.user', async () => {
      const genuineToken = createBackendToken({ id: 'usr_auth_check', role: 'customer' });
      const req = {
        headers: { authorization: `Bearer ${genuineToken}` },
        user: null
      };
      let nextCalled = false;
      const res = {
        statusCode: 200,
        status(c) { this.statusCode = c; return this; },
        json(d) { this.data = d; return this; }
      };

      const User = require('../backend/src/models/User');
      const origFindById = User.findById;
      User.findById = function(id) {
        return {
          populate: function() {
            return {
              populate: function() {
                return Promise.resolve({
                  _id: id,
                  id: id,
                  role: 'customer',
                  isActive: true
                });
              }
            };
          }
        };
      };

      try {
        // Call actual backend middleware
        await backendAuthMiddleware(req, res, () => { nextCalled = true; });

        assert(nextCalled, 'Next must be called when token is valid');
        assert(req.user, 'req.user must be populated');
        assert.strictEqual(req.user.role, 'customer', 'req.user role must be customer');
      } finally {
        User.findById = origFindById;
      }
    });

    await itAsync('11.2 Backend auth middleware rejects missing or malformed token with 401', async () => {
      const req = { headers: {}, user: null };
      let nextCalled = false;
      const res = {
        statusCode: 200,
        status(c) { this.statusCode = c; return this; },
        json(d) { this.data = d; return this; }
      };

      await backendAuthMiddleware(req, res, () => { nextCalled = true; });
      assert(!nextCalled, 'Next must not be called when token is missing');
      assert.strictEqual(res.statusCode, 401, 'Must return 401 Unauthorized');
    });

    // ========================================================================
    // Scenario 12: No mock-token fallback after backend failure
    // ========================================================================
    console.log('\n--- 12. No Mock-Token Fallback After Backend Failure ---');
    await itAsync('12.1 Backend HTTP 500 error produces explicit failure and zero tokens', async () => {
      customFetchHandler = async () => ({
        ok: false,
        status: 500,
        json: async () => ({ message: 'Internal Server Error' })
      });
      try {
        const res = await authService.verifyOtp('9999900000', '123456');
        assert.strictEqual(res.success, false, 'Must not succeed on 500');
        assert.strictEqual(res.token, undefined, 'Must not return any token');
        assert.strictEqual(res.user, undefined, 'Must not return any user');
        assert(res.error.includes('Internal Server Error') || res.error.includes('Invalid verification code'));
      } finally {
        customFetchHandler = null;
      }
    });

    // ========================================================================
    // Scenario 13: No demo authentication path in production application bundle
    // ========================================================================
    console.log('\n--- 13. Zero Demo Authentication Paths in Bundle ---');
    it('13.1 Zero occurrences of "jesfi_demo_jwt_token_development_only" in mobile-app/src', () => {
      const srcDir = path.join(__dirname, 'src');
      function scanDir(dir) {
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
          const fullPath = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            scanDir(fullPath);
          } else if (entry.isFile() && (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx') || entry.name.endsWith('.js'))) {
            const content = fs.readFileSync(fullPath, 'utf8');
            assert(
              !content.includes('jesfi_demo_jwt_token_development_only'),
              `Found forbidden demo token fallback in ${fullPath}`
            );
          }
        }
      }
      scanDir(srcDir);
    });

    it('13.2 demoAuthService.ts is completely removed from mobile-app/src/features/auth', () => {
      const demoAuthPath = path.join(__dirname, 'src', 'features', 'auth', 'demoAuthService.ts');
      assert(!fs.existsSync(demoAuthPath), 'demoAuthService.ts must not exist in production auth directory');
    });

    it('13.3 mobile-app/App.js imports authService and has zero demoAuth references', () => {
      const appJsPath = path.join(__dirname, 'App.js');
      const appJsContent = fs.readFileSync(appJsPath, 'utf8');
      assert(appJsContent.includes('authService'), 'App.js must import authService');
      assert(!appJsContent.includes('demoAuthService'), 'App.js must not reference demoAuthService');
      assert(!appJsContent.includes('jesfi_demo_jwt_token_development_only'), 'App.js must not reference mock token');
    });

    it('13.4 auth/index.ts exports authService and zero demoAuth references', () => {
      const indexPath = path.join(__dirname, 'src', 'features', 'auth', 'index.ts');
      const indexContent = fs.readFileSync(indexPath, 'utf8');
      assert(indexContent.includes('authService'), 'index.ts must export authService');
      assert(!indexContent.includes('demoAuthService'), 'index.ts must not export demoAuthService');
    });

    // ========================================================================
    // FINAL RESULTS SUMMARY
    // ========================================================================
    console.log('\n================================================================');
    console.log(`TOTAL SCENARIOS RUN: ${passCount + failCount}`);
    console.log(`  PASSED: ${passCount}`);
    console.log(`  FAILED: ${failCount}`);
    if (failCount === 0) {
      console.log('STATUS: ALL 13 AUTHENTICATION REMEDIATION SCENARIOS PASSED (100%)');
    } else {
      console.error('STATUS: REMEDIATION VERIFICATION FAILED! SEE ERRORS ABOVE.');
      process.exit(1);
    }
    console.log('================================================================\n');

  } catch (globalErr) {
    console.error('Fatal execution error in test runner:', globalErr);
    process.exit(1);
  }
})();
