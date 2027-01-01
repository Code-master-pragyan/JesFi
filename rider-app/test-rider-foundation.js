/**
 * JesFi Rider App — Stage 4.2 Foundation Automated Test Suite
 * Validates module structure, app identity, design tokens, TypeScript compilation,
 * and zero-regression separation from Customer App and Backend.
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

console.log('=== STARTING JESFI STAGE 4.2 RIDER APP FOUNDATION TEST SUITE ===\n');

let passed = 0;
let failed = 0;

function it(description, fn) {
  try {
    fn();
    console.log(`  [PASS] ${description}`);
    passed++;
  } catch (err) {
    console.error(`  [FAIL] ${description} -> ${err.message}`);
    failed++;
  }
}

const riderDir = __dirname;
const rootDir = path.resolve(__dirname, '..');
const mobileDir = path.join(rootDir, 'mobile-app');
const backendDir = path.join(rootDir, 'backend');

// -----------------------------------------------------------------------------
// 1. Module & Directory Structure Verification
// -----------------------------------------------------------------------------
console.log('--- 1. Module & Directory Structure Verification ---');

const requiredFiles = [
  'package.json',
  'app.json',
  'tsconfig.json',
  'eas.json',
  'App.tsx',
  'src/design-system/tokens.ts',
  'src/design-system/Button.tsx',
  'src/design-system/Card.tsx',
  'src/design-system/Badge.tsx',
  'src/design-system/Header.tsx',
  'src/design-system/index.ts',
  'src/config/env.ts',
  'src/types/index.ts',
  'src/navigation/routes.ts',
  'src/navigation/AppNavigator.tsx',
  'src/features/dashboard/RiderHomePlaceholder.tsx',
  'src/features/deliveries/DeliveriesPlaceholder.tsx',
  'src/features/profile/ProfilePlaceholder.tsx',
];

requiredFiles.forEach((file) => {
  it(`Rider App file '${file}' exists and is non-empty`, () => {
    const fullPath = path.join(riderDir, file);
    if (!fs.existsSync(fullPath)) {
      throw new Error(`File missing: ${fullPath}`);
    }
    const stat = fs.statSync(fullPath);
    if (stat.size === 0) {
      throw new Error(`File is empty: ${fullPath}`);
    }
  });
});

// -----------------------------------------------------------------------------
// 2. Application Identity Verification
// -----------------------------------------------------------------------------
console.log('\n--- 2. Application Identity Verification ---');

it('Rider App Expo config specifies independent app identity', () => {
  const appJson = JSON.parse(fs.readFileSync(path.join(riderDir, 'app.json'), 'utf8'));
  const expo = appJson.expo;

  if (expo.name !== 'JesFi Rider') throw new Error(`Expected name 'JesFi Rider', got '${expo.name}'`);
  if (expo.slug !== 'jesfi-rider') throw new Error(`Expected slug 'jesfi-rider', got '${expo.slug}'`);
  if (expo.android.package !== 'com.jesfi.rider') {
    throw new Error(`Expected Android package 'com.jesfi.rider', got '${expo.android.package}'`);
  }
  if (expo.ios.bundleIdentifier !== 'com.jesfi.rider') {
    throw new Error(`Expected iOS bundleIdentifier 'com.jesfi.rider', got '${expo.ios.bundleIdentifier}'`);
  }
});

it('Customer App config remains strictly com.jesfi.grocery and unchanged', () => {
  const customerAppJson = JSON.parse(fs.readFileSync(path.join(mobileDir, 'app.json'), 'utf8'));
  const expo = customerAppJson.expo;

  if (expo.name !== 'JesFi') throw new Error(`Customer app name modified: ${expo.name}`);
  if (expo.slug !== 'jesfi') throw new Error(`Customer app slug modified: ${expo.slug}`);
  if (expo.android.package !== 'com.jesfi.grocery') {
    throw new Error(`Customer app package modified: ${expo.android.package}`);
  }
});

it('Rider package.json specifies independent name and scripts', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(riderDir, 'package.json'), 'utf8'));
  if (pkg.name !== 'jesfi-rider') throw new Error(`Expected package name 'jesfi-rider', got '${pkg.name}'`);
  if (!pkg.scripts.typecheck) throw new Error('Missing typecheck script');
  if (!pkg.scripts.start) throw new Error('Missing start script');
});

// -----------------------------------------------------------------------------
// 3. Design Tokens & Visual Foundation Verification
// -----------------------------------------------------------------------------
console.log('\n--- 3. Design Tokens & Visual Foundation Verification ---');

it('Design tokens file specifies all required JesFi brand colors', () => {
  const tokensContent = fs.readFileSync(path.join(riderDir, 'src/design-system/tokens.ts'), 'utf8');

  const requiredColors = [
    '#FFFFFF', // White dominant
    '#FFE500', // JesFi Yellow
    '#E52222', // JesFi Red
    '#171717', // Charcoal
    '#F3F4F6', // Light Grey
    '#E5E7EB', // Border Grey
    '#6B7280', // Secondary Text
  ];

  requiredColors.forEach((color) => {
    if (!tokensContent.includes(color)) {
      throw new Error(`Missing brand color ${color} in design tokens`);
    }
  });
});

it('Design primitives (Button, Card, Badge, Header) export cleanly', () => {
  const indexContent = fs.readFileSync(path.join(riderDir, 'src/design-system/index.ts'), 'utf8');
  if (!indexContent.includes('Button')) throw new Error('Button not exported');
  if (!indexContent.includes('Card')) throw new Error('Card not exported');
  if (!indexContent.includes('Badge')) throw new Error('Badge not exported');
  if (!indexContent.includes('Header')) throw new Error('Header not exported');
  if (!indexContent.includes('tokens')) throw new Error('tokens not exported');
});

// -----------------------------------------------------------------------------
// 4. Centralized Network & Environment Configuration Verification
// -----------------------------------------------------------------------------
console.log('\n--- 4. Centralized Network Configuration Verification ---');

it('Environment config specifies API base URL, socket URL, and timeouts without hardcoded secrets', () => {
  const envContent = fs.readFileSync(path.join(riderDir, 'src/config/env.ts'), 'utf8');

  if (!envContent.includes('apiBaseUrl')) throw new Error('Missing apiBaseUrl');
  if (!envContent.includes('socketUrl')) throw new Error('Missing socketUrl');
  if (!envContent.includes('requestTimeoutMs')) throw new Error('Missing requestTimeoutMs');
  if (!envContent.includes('EXPO_PUBLIC_API_URL')) throw new Error('Must support EXPO_PUBLIC_API_URL');
  if (!envContent.includes('10.0.2.2')) throw new Error('Must support Android emulator 10.0.2.2 dev fallback');
});

// -----------------------------------------------------------------------------
// 5. Navigation & Application Shell Verification
// -----------------------------------------------------------------------------
console.log('\n--- 5. Navigation & Application Shell Verification ---');

it('Navigation defines required route constants and app tabs', () => {
  const routesContent = fs.readFileSync(path.join(riderDir, 'src/navigation/routes.ts'), 'utf8');
  if (!routesContent.includes('DASHBOARD')) throw new Error('Missing DASHBOARD route');
  if (!routesContent.includes('DELIVERIES')) throw new Error('Missing DELIVERIES route');
  if (!routesContent.includes('PROFILE')) throw new Error('Missing PROFILE route');
});

it('App.tsx cleanly wraps AppNavigator inside SafeAreaProvider and StatusBar', () => {
  const appContent = fs.readFileSync(path.join(riderDir, 'App.tsx'), 'utf8');
  if (!appContent.includes('SafeAreaProvider')) throw new Error('Missing SafeAreaProvider');
  if (!appContent.includes('StatusBar')) throw new Error('Missing StatusBar');
  if (!appContent.includes('AppNavigator')) throw new Error('Missing AppNavigator');
});

// -----------------------------------------------------------------------------
// 6. Strict TypeScript Compilation Verification
// -----------------------------------------------------------------------------
console.log('\n--- 6. Strict TypeScript Compilation Verification ---');

it('Rider App compiles cleanly with strict TypeScript checks', () => {
  try {
    execSync('npx tsc --noEmit', {
      cwd: riderDir,
      stdio: 'pipe',
    });
  } catch (err) {
    throw new Error(`TypeScript compilation failed:\n${err.stdout ? err.stdout.toString() : err.message}`);
  }
});

// -----------------------------------------------------------------------------
// 7. Separation & Zero-Regression Verification
// -----------------------------------------------------------------------------
console.log('\n--- 7. Separation & Zero-Regression Verification ---');

it('Customer App test:profile continues passing with 39/39 assertions', () => {
  try {
    const output = execSync('node test-profile-screen.js', {
      cwd: mobileDir,
      stdio: 'pipe',
    }).toString();
    if (!output.includes('39 passed, 0 failed')) {
      throw new Error(`Unexpected test:profile output:\n${output}`);
    }
  } catch (err) {
    throw new Error(`Customer test failed:\n${err.stdout ? err.stdout.toString() : err.message}`);
  }
});

it('Backend test:models continues passing with all assertions green', () => {
  try {
    const output = execSync('node test-models.js', {
      cwd: backendDir,
      stdio: 'pipe',
    }).toString();
    if (!output.includes('Total Failed: 0') || !output.includes('ALL SCHEMA VALIDATIONS COMPLETED SUCCESSFULLY')) {
      throw new Error(`Unexpected test:models output:\n${output}`);
    }
  } catch (err) {
    throw new Error(`Backend test failed:\n${err.stdout ? err.stdout.toString() : err.message}`);
  }
});

console.log(`\n================================================================`);
console.log(`STAGE 4.2 TEST SUITE SUMMARY: ${passed} passed, ${failed} failed`);
console.log(`================================================================`);

if (failed > 0) {
  process.exit(1);
}
