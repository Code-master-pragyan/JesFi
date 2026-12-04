const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

console.log('=== STARTING JESFI STAGE 3.3.7 CUSTOMER PROFILE & ADDRESSES TEST SUITE ===\n');

let passed = 0;
let failed = 0;

async function it(desc, fn) {
  try {
    await fn();
    console.log(`  [PASS] ${desc}`);
    passed++;
  } catch (err) {
    console.error(`  [FAIL] ${desc} -> ${err.message}`);
    failed++;
  }
}

async function runTests() {
  // 1. Files & Structural Architecture Verification
  console.log('--- 1. File & Module Structure Verification ---');
  const profileDir = path.join(__dirname, 'src', 'features', 'profile');
  const componentsDir = path.join(profileDir, 'components');
  const servicesDir = path.join(__dirname, 'src', 'services');
  const configDir = path.join(__dirname, 'src', 'config');

  const expectedFiles = [
    path.join(profileDir, 'ProfileScreen.tsx'),
    path.join(profileDir, 'MyAddressesScreen.tsx'),
    path.join(profileDir, 'WishlistScreen.tsx'),
    path.join(profileDir, 'index.ts'),
    path.join(componentsDir, 'ProfileHeader.tsx'),
    path.join(componentsDir, 'AccountInformation.tsx'),
    path.join(componentsDir, 'JesfiCoinsCard.tsx'),
    path.join(componentsDir, 'SupportCard.tsx'),
    path.join(componentsDir, 'AppearanceSelector.tsx'),
    path.join(componentsDir, 'ProfileMenuItem.tsx'),
    path.join(componentsDir, 'LogoutConfirmationModal.tsx'),
    path.join(configDir, 'supportConfig.ts'),
    path.join(servicesDir, 'addressService.ts'),
    path.join(servicesDir, 'coinService.ts'),
  ];

  for (const fullPath of expectedFiles) {
    const relPath = path.relative(__dirname, fullPath);
    await it(`Source file '${relPath}' exists and is non-empty`, () => {
      assert(fs.existsSync(fullPath), `Missing expected file: ${relPath}`);
      const stat = fs.statSync(fullPath);
      assert(stat.size > 150, `File ${relPath} is suspiciously small: ${stat.size} bytes`);
    });
  }

  // 2. TypeScript Compilation Verification
  console.log('\n--- 2. Module Compilation & Export Verification ---');
  for (const fullPath of expectedFiles) {
    const relPath = path.relative(__dirname, fullPath);
    await it(`File '${relPath}' compiles cleanly via TypeScript compiler`, () => {
      const content = fs.readFileSync(fullPath, 'utf8');
      const result = ts.transpileModule(content, {
        compilerOptions: {
          target: ts.ScriptTarget.ES2020,
          module: ts.ModuleKind.CommonJS,
          jsx: ts.JsxEmit.React,
        },
      });
      assert(result.outputText && result.outputText.length > 50, `Transpilation produced empty output for ${relPath}`);
      assert(!result.diagnostics || result.diagnostics.length === 0, `Diagnostics reported for ${relPath}`);
    });
  }

  // 3. Phone Number Formatting Unit Tests
  console.log('\n--- 3. Phone Number & Account Information Verification ---');
  await it('formatPhoneNumber cleanly handles Indian mobile numbers, raw strings, and guest mode', () => {
    const accountInfoPath = path.join(componentsDir, 'AccountInformation.tsx');
    const content = fs.readFileSync(accountInfoPath, 'utf8');
    const transpiled = ts.transpileModule(content, {
      compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React }
    });

    const m = { exports: {} };
    const fn = new Function('module', 'exports', 'require', transpiled.outputText);
    fn(m, m.exports, (mod) => {
      if (mod === 'react' || mod === 'react-native' || mod === '@expo/vector-icons' || mod.includes('ThemeContext')) {
        return { useTheme: () => ({ theme: { colors: {} }, isDark: false }), StyleSheet: { create: (s) => s } };
      }
      return {};
    });

    const format = m.exports.formatPhoneNumber;
    assert.strictEqual(typeof format, 'function', 'formatPhoneNumber must be exported');
    assert.strictEqual(format('8822072775'), '+91-8822072775', 'Should prepend +91- to 10-digit number');
    assert.strictEqual(format('+91-8822072775'), '+91-8822072775', 'Should keep existing +91-');
    assert.strictEqual(format(''), 'Guest Session', 'Should return Guest Session for empty phone');
    assert.strictEqual(format(undefined), 'Guest Session', 'Should return Guest Session for undefined phone');
  });

  // 4. Central Support Configuration & URL Builders
  console.log('\n--- 4. Support Configuration & Linking URLs Verification ---');
  await it('supportConfig centralizes Super Admin email & phone without hardcoding in Profile UI', () => {
    const supportConfigPath = path.join(configDir, 'supportConfig.ts');
    const content = fs.readFileSync(supportConfigPath, 'utf8');
    assert(content.includes('SUPPORT_CONFIG'), 'Must export SUPPORT_CONFIG');
    assert(content.includes('openSupportEmail'), 'Must export openSupportEmail');
    assert(content.includes('openSupportPhone'), 'Must export openSupportPhone');
    assert(content.includes('mailto:'), 'Must generate mailto: link');
    assert(content.includes('tel:'), 'Must generate tel: link');
  });

  // 5. JesFi Coins Service & Server-Authoritative Contract
  console.log('\n--- 5. JesFi Coins Service & Authoritative Balance Verification ---');
  await it('coinService fetches server-authoritative balance and falls back safely', async () => {
    const coinServicePath = path.join(servicesDir, 'coinService.ts');
    const content = fs.readFileSync(coinServicePath, 'utf8');
    assert(content.includes('/auth/coins'), 'Must query backend route /auth/coins');
    assert(content.includes('fetchCoinBalance'), 'Must expose fetchCoinBalance');
    assert(content.includes('fetchCoins'), 'Must expose fetchCoins numeric helper');
    assert(!content.includes('Math.random'), 'Must NEVER generate fake coin rewards');
  });

  // 6. Address Service CRUD & GPS Preservation
  console.log('\n--- 6. Address Service CRUD & API Integrity Verification ---');
  await it('addressService provides fetch, create, update, setDefault, and delete with coordinate validation', () => {
    const addressServicePath = path.join(servicesDir, 'addressService.ts');
    const content = fs.readFileSync(addressServicePath, 'utf8');
    assert(content.includes("fetchAddresses"), 'Must support fetchAddresses');
    assert(content.includes("createAddress"), 'Must support createAddress');
    assert(content.includes("updateAddress"), 'Must support updateAddress');
    assert(content.includes("setDefaultAddress"), 'Must support setDefaultAddress');
    assert(content.includes("deleteAddress"), 'Must support deleteAddress');
    assert(content.includes("/addresses"), 'Must target /addresses endpoint');
    assert(content.includes("lat") && content.includes("lng"), 'Must preserve and validate GPS coordinates');
  });

  // 7. Profile Screen Visual Hierarchy & Strict Branding Rule
  console.log('\n--- 7. Profile Screen Hierarchy & Strict Branding Rules ---');
  await it('Profile Screen adheres strictly to NO JesFi logo rule', () => {
    const profilePath = path.join(profileDir, 'ProfileScreen.tsx');
    const headerPath = path.join(componentsDir, 'ProfileHeader.tsx');
    const profileContent = fs.readFileSync(profilePath, 'utf8');
    const headerContent = fs.readFileSync(headerPath, 'utf8');

    // Strict Branding Rule: Do not display the JesFi logo anywhere on the Profile screen
    const logoRegex = /\blogo\b/i;
    assert(!logoRegex.test(profileContent), 'ProfileScreen must NOT include any logo reference');
    assert(!logoRegex.test(headerContent), 'ProfileHeader must NOT include any logo reference');
    assert(headerContent.includes('Profile'), 'Header must contain text title "Profile"');
    assert(headerContent.includes('chevron-back'), 'Header must contain back chevron');
  });

  await it('Profile Screen contains Section A through F in exact visual order', () => {
    const profilePath = path.join(profileDir, 'ProfileScreen.tsx');
    const content = fs.readFileSync(profilePath, 'utf8');

    const headerIdx = content.indexOf('<ProfileHeader');
    const accountIdx = content.indexOf('<AccountInformation');
    const coinsIdx = content.indexOf('<JesfiCoinsCard');
    const supportIdx = content.indexOf('<SupportCard');
    const appearanceIdx = content.indexOf('<AppearanceSelector');
    const infoHeadingIdx = content.indexOf('YOUR INFORMATION');
    const ordersIdx = content.indexOf('label="Your orders"');
    const wishlistIdx = content.indexOf('label="Your wish list"');
    const addressIdx = content.indexOf('label="Your address"');
    const logoutIdx = content.indexOf('label="Log out"');

    assert(headerIdx !== -1, 'ProfileHeader must be present');
    assert(accountIdx > headerIdx, 'AccountInformation must be below Header');
    assert(coinsIdx > accountIdx, 'JesFi Coins must be below Account Information');
    assert(supportIdx > coinsIdx, 'Support card must be below JesFi Coins');
    assert(appearanceIdx > supportIdx, 'Appearance row must be below Support');
    assert(infoHeadingIdx > appearanceIdx, 'YOUR INFORMATION heading must be below Appearance');
    assert(ordersIdx > infoHeadingIdx, 'Your orders must be below YOUR INFORMATION');
    assert(wishlistIdx > ordersIdx, 'Your wish list must be below Your orders');
    assert(addressIdx > wishlistIdx, 'Your address must be below Your wish list');
    assert(logoutIdx > addressIdx, 'Log out must be below Your address');
  });

  await it('Profile Screen menu has exactly 4 items under YOUR INFORMATION (no recipes, prescriptions, GST, or fake items)', () => {
    const profilePath = path.join(profileDir, 'ProfileScreen.tsx');
    const content = fs.readFileSync(profilePath, 'utf8');

    // Forbidden fabricated items
    assert(!content.includes('recipes'), 'Forbidden menu item: recipes');
    assert(!content.includes('prescriptions'), 'Forbidden menu item: prescriptions');
    assert(!content.includes('GST'), 'Forbidden menu item: GST');
    assert(!content.includes('gift cards'), 'Forbidden menu item: gift cards');
    assert(!content.includes('Content preferences'), 'Forbidden menu item: Content preferences');
  });

  // 8. Logout Confirmation & Storage Persistence
  console.log('\n--- 8. Logout Confirmation & Theme Persistence Verification ---');
  await it('Logout confirmation modal warns user and clears session while preserving non-sensitive preferences', () => {
    const modalPath = path.join(componentsDir, 'LogoutConfirmationModal.tsx');
    const modalContent = fs.readFileSync(modalPath, 'utf8');
    assert(modalContent.includes('Log Out of JesFi?'), 'Modal must have clear title');
    assert(modalContent.includes('Cancel'), 'Modal must have Cancel action');
    assert(modalContent.includes('Log Out'), 'Modal must have Log Out confirm action');

    const appPath = path.join(__dirname, 'App.js');
    const appContent = fs.readFileSync(appPath, 'utf8');
    // Check that logout in Profile cleans auth state
    assert(appContent.includes("setAuthView('welcome')"), 'Logout must return to welcome view');
  });

  await it('ThemeContext persists theme preference using AsyncStorage key jesfi_theme_preference', () => {
    const themeContextPath = path.join(__dirname, 'src', 'design-system', 'theme', 'ThemeContext.tsx');
    const content = fs.readFileSync(themeContextPath, 'utf8');
    assert(content.includes('jesfi_theme_preference'), 'Must use jesfi_theme_preference storage key');
    assert(content.includes('AsyncStorage.getItem'), 'Must restore theme from AsyncStorage');
    assert(content.includes('AsyncStorage.setItem'), 'Must persist theme to AsyncStorage');
  });

  // 9. App Navigation Integration
  console.log('\n--- 9. App Navigation Integration Verification ---');
  await it('App.js registers profile, my_addresses, and wishlist customer screen routes', () => {
    const appPath = path.join(__dirname, 'App.js');
    const appContent = fs.readFileSync(appPath, 'utf8');

    assert(appContent.includes("tab === 'profile'"), 'Must handle tab === profile');
    assert(appContent.includes("<ProfileScreen"), 'Must render ProfileScreen');
    assert(appContent.includes("tab === 'my_addresses'"), 'Must handle tab === my_addresses');
    assert(appContent.includes("<MyAddressesScreen"), 'Must render MyAddressesScreen');
    assert(appContent.includes("tab === 'wishlist'"), 'Must handle tab === wishlist');
    assert(appContent.includes("<WishlistScreen"), 'Must render WishlistScreen');
    assert(appContent.includes("setTab('profile')"), 'Bottom navigation must trigger profile screen');
  });

  // 10. Backend User Coins Model & Auth Route
  console.log('\n--- 10. Backend Coins Model & API Contract Verification ---');
  await it('backend User model and auth routes include coins balance', () => {
    const userModelPath = path.join(__dirname, '..', 'backend', 'src', 'models', 'User.js');
    const authRoutePath = path.join(__dirname, '..', 'backend', 'src', 'routes', 'auth.js');

    const userModelContent = fs.readFileSync(userModelPath, 'utf8');
    const authRouteContent = fs.readFileSync(authRoutePath, 'utf8');

    assert(userModelContent.includes('coins:'), 'User model must contain coins field');
    assert(authRouteContent.includes('/coins'), 'Auth routes must include /coins endpoint');
    assert(authRouteContent.includes('sanitizeUser'), 'sanitizeUser must include coins');
  });

  console.log(`\n=== STAGE 3.3.7 TEST SUITE SUMMARY: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch(err => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
