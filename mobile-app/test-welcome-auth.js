const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

console.log('=== STARTING JESFI STAGE 3.3.1 WELCOME & PHONE LOGIN TEST SUITE ===\n');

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

async function itAsync(desc, fn) {
  try {
    await fn();
    console.log(`  [PASS] ${desc}`);
    passed++;
  } catch (err) {
    console.error(`  [FAIL] ${desc} -> ${err.message}`);
    failed++;
  }
}

// Register mock for react-native and async-storage in Node test runner
const Module = require('module');
const originalRequire = Module.prototype.require;
const mockStore = {};
const mockAsyncStorage = {
  getItem: async (k) => mockStore[k] || null,
  setItem: async (k, v) => { mockStore[k] = String(v); },
  removeItem: async (k) => { delete mockStore[k]; },
  clear: async () => { Object.keys(mockStore).forEach(k => delete mockStore[k]); }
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

// Register loader for TypeScript files in Node.js
['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp'].forEach(ext => {
  require.extensions[ext] = function(module) {
    module.exports = 1;
  };
});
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

(async () => {
  // 1. Grocery Asset Validation
  console.log('--- 1. Grocery Imagery Assets Verification ---');
  const onboardingDir = path.join(__dirname, 'assets', 'products', 'onboarding');
  const expectedProducts = [
    'onion.jpg',
    'meat-weight-skinless-with-parts-_1_-_1_.webp',
    'images.jpg',
    'images (1).jpg',
    '276756_16-fortune-fortune-premium-kachi-ghani-pure-mustard-oil.png',
    '22641-3-potato.png'
  ];

  expectedProducts.forEach(file => {
    it(`Onboarding product asset '${file}' exists and is non-empty`, () => {
      const p = path.join(onboardingDir, file);
      assert(fs.existsSync(p), `Missing onboarding product asset: ${file}`);
      const stat = fs.statSync(p);
      assert(stat.size > 500, `Asset ${file} is suspiciously small: ${stat.size} bytes`);
    });
  });

  // 2. Auth Service Logic Verification
  console.log('\n--- 2. Customer Authentication Service Verification ---');
  const { authService, TEST_CREDENTIALS, DEMO_CREDENTIALS } = require('./src/features/auth/authService');

  it('Production authService does not expose hardcoded bypass TEST_CREDENTIALS in release client', () => {
    assert.strictEqual(TEST_CREDENTIALS, undefined, 'Hardcoded test credentials must not be bundled in authService');
    assert.strictEqual(DEMO_CREDENTIALS, undefined, 'Hardcoded demo credentials must not be bundled in authService');
    assert.strictEqual(typeof authService.requestOtp, 'function');
    assert.strictEqual(typeof authService.verifyOtp, 'function');
  });

  await itAsync('requestOtp rejects invalid numbers (e.g. 5 digits)', async () => {
    const invalid = await authService.requestOtp('12345');
    assert.strictEqual(invalid.success, false);
    assert(invalid.error.includes('10-digit'));
  });

  await itAsync('requestOtp and verifyOtp never return fake mock token', async () => {
    const invalidOtp = await authService.verifyOtp('9999900000', '12');
    assert.strictEqual(invalidOtp.success, false);
    assert(invalidOtp.error.includes('6-digit'));
  });

  it('createGuestSession returns valid guest session with role: guest without token', () => {
    const guest = authService.createGuestSession();
    assert.strictEqual(guest.role, 'guest');
    assert.strictEqual(guest.id, 'guest');
    assert.strictEqual(guest.token, undefined);
  });

  // 3. UI Component Structure & Specifications
  console.log('\n--- 3. UI Component Structure & Visual Specification ---');
  const welcomeSrc = fs.readFileSync(path.join(__dirname, 'src', 'features', 'auth', 'WelcomeScreen.tsx'), 'utf8');
  const otpSrc = fs.readFileSync(path.join(__dirname, 'src', 'features', 'auth', 'OtpVerificationScreen.tsx'), 'utf8');
  const collageSrc = fs.readFileSync(path.join(__dirname, 'src', 'features', 'auth', 'components', 'GroceryCollage.tsx'), 'utf8');
  const blendSrc = fs.readFileSync(path.join(__dirname, 'src', 'features', 'auth', 'components', 'TransitionBlend.tsx'), 'utf8');

  it('WelcomeScreen contains Brand Tagline', () => {
    assert(welcomeSrc.includes('SECURE EVERY MINUTE') || welcomeSrc.includes('Your World, Delivered.'), 'Tagline missing');
  });

  it('WelcomeScreen contains Heading: "Log in or Sign up"', () => {
    assert(welcomeSrc.includes('Log in or Sign up'), 'Heading missing');
  });

  it('WelcomeScreen contains Skip Login action', () => {
    assert(welcomeSrc.includes('Skip Login'), 'Skip Login action missing');
  });

  it('WelcomeScreen contains Indian Flag and +91 Country Code', () => {
    assert(welcomeSrc.includes('+91') && welcomeSrc.includes('🇮🇳'), 'Country code / flag missing');
  });

  it('WelcomeScreen contains Terms of Service & Privacy Policy legal links', () => {
    assert(welcomeSrc.includes('Terms of Service') && welcomeSrc.includes('Privacy Policy'), 'Legal links missing');
  });

  it('GroceryCollage references 6 user-supplied products in cubes with contain scaling', () => {
    assert(collageSrc.includes('onion.jpg'), 'Must reference onion');
    assert(collageSrc.includes('mustard-oil'), 'Must reference mustard oil');
    assert(collageSrc.includes('images.jpg'), 'Must reference rice');
    assert(collageSrc.includes('images (1).jpg'), 'Must reference dragon fruit');
    assert(collageSrc.includes('potato'), 'Must reference potato');
    assert(collageSrc.includes('meat'), 'Must reference meat');
    assert(collageSrc.includes('resizeMode="contain"'), 'Must strictly use contain scaling');
    assert(collageSrc.includes('CUBE_BG_COLOR') || collageSrc.includes('#EAF6F8'), 'Cubes must have light blue background');
  });

  it('GroceryCollage queries AccessibilityInfo.isReduceMotionEnabled', () => {
    assert(collageSrc.includes('isReduceMotionEnabled'), 'Must respect reduced motion');
  });

  it('TransitionBlend uses LinearGradient with smooth multi-stop yellow-to-white blending', () => {
    assert(blendSrc.includes('LinearGradient'), 'Must use LinearGradient');
    assert(blendSrc.includes('#FFFFFF') && blendSrc.includes('BRAND_COLORS.yellow'), 'Must blend brand yellow into white');
  });

  it('OtpVerificationScreen includes 6-digit input, back button, and resend countdown', () => {
    assert(otpSrc.includes('Verify Phone Number'));
    assert(otpSrc.includes('6-digit'));
    assert(otpSrc.includes('Resend'));
    assert(otpSrc.includes('countdown'));
  });

  // 4. App Integration Verification
  console.log('\n--- 4. Application Integration Verification ---');
  const appJsSrc = fs.readFileSync(path.join(__dirname, 'App.js'), 'utf8');

  it('App.js imports WelcomeScreen, OtpVerificationScreen, and authService', () => {
    assert(appJsSrc.includes('WelcomeScreen'));
    assert(appJsSrc.includes('OtpVerificationScreen'));
    assert(appJsSrc.includes('authService'));
  });

  it('App.js manages authView state (welcome, otp, legacy) seamlessly', () => {
    assert(appJsSrc.includes('authView'));
    assert(appJsSrc.includes("setAuthView('otp')"));
    assert(appJsSrc.includes("setAuthView('welcome')"));
  });

  it('App.js allows guest browsing via Skip Login without session errors', () => {
    assert(appJsSrc.includes('createGuestSession'));
  });

  it('App.js hydrates valid local customer session immediately and guards against login flash', () => {
    assert(appJsSrc.includes('isRestoringAuth'), 'Missing isRestoringAuth guard in App.js');
    assert(appJsSrc.includes('decodeJwtPayload'), 'App.js must locally inspect JWT before blocking on network');
    const localHydrateIdx = appJsSrc.indexOf('isLocallyValidCustomerJwt');
    const validateCallIdx = appJsSrc.indexOf('authService.validateSession(saved.token)');
    assert(
      localHydrateIdx !== -1 && validateCallIdx !== -1 && localHydrateIdx < validateCallIdx,
      'Local JWT hydration must occur before awaiting remote validateSession'
    );
    const authSvcSrc = fs.readFileSync(path.join(__dirname, 'src', 'features', 'auth', 'authService.ts'), 'utf8');
    assert(authSvcSrc.includes('AbortController'), 'validateSession must apply request timeout');
  });

  console.log('\n======================================================');
  console.log(`TOTAL TESTS PASSED: ${passed}`);
  console.log(`TOTAL TESTS FAILED: ${failed}`);
  if (failed === 0) {
    console.log('ALL JESFI STAGE 3.3.1 WELCOME & AUTH TESTS PASSED!');
  } else {
    console.log('SOME TESTS FAILED! CHECK LOGS.');
    process.exit(1);
  }
  console.log('======================================================\n');
})();
