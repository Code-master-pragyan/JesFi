const assert = require('assert');
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

// Mock react-native and native Expo modules for Node.js test environment
const mockReactNative = {
  useColorScheme: () => 'light',
  StyleSheet: { create: s => s },
  View: 'View',
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  TextInput: 'TextInput',
  ActivityIndicator: 'ActivityIndicator',
  Image: 'Image',
  StatusBar: 'StatusBar',
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  Platform: { OS: 'android', select: obj => obj.android || obj.default }
};

const mockVectorIcons = {
  Ionicons: { glyphMap: {} }
};

const mockSafeAreaContext = {
  SafeAreaView: 'SafeAreaView',
  SafeAreaProvider: ({ children }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 })
};

// Register on-the-fly TypeScript loader using installed TypeScript package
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

// Pre-fill require.cache for react-native and vector-icons
try {
  const rnPath = require.resolve('react-native');
  require.cache[rnPath] = { id: rnPath, filename: rnPath, loaded: true, exports: mockReactNative };
} catch {}
try {
  const viPath = require.resolve('@expo/vector-icons');
  require.cache[viPath] = { id: viPath, filename: viPath, loaded: true, exports: mockVectorIcons };
} catch {}
try {
  const saPath = require.resolve('react-native-safe-area-context');
  require.cache[saPath] = { id: saPath, filename: saPath, loaded: true, exports: mockSafeAreaContext };
} catch {}
try {
  const ssPath = require.resolve('expo-splash-screen');
  require.cache[ssPath] = {
    id: ssPath,
    filename: ssPath,
    loaded: true,
    exports: {
      preventAutoHideAsync: async () => true,
      hideAsync: async () => true
    }
  };
} catch {}
try {
  const lgPath = require.resolve('expo-linear-gradient');
  require.cache[lgPath] = {
    id: lgPath,
    filename: lgPath,
    loaded: true,
    exports: {
      LinearGradient: 'LinearGradient'
    }
  };
} catch {}

try {
  const asMock = {
    getItem: async () => null,
    setItem: async () => {},
    removeItem: async () => {},
    clear: async () => {},
    default: {
      getItem: async () => null,
      setItem: async () => {},
      removeItem: async () => {},
      clear: async () => {}
    }
  };
  const asPath = require.resolve('@react-native-async-storage/async-storage');
  require.cache[asPath] = {
    id: asPath,
    filename: asPath,
    loaded: true,
    exports: asMock
  };
} catch {}

console.log('=== STARTING JESFI DESIGN SYSTEM VALIDATION SUITE ===\n');

let passCount = 0;
let failCount = 0;

function test(description, fn) {
  try {
    fn();
    console.log(`  [PASS] ${description}`);
    passCount++;
  } catch (err) {
    console.error(`  [FAIL] ${description} -> Error: ${err.message}`);
    failCount++;
  }
}

// 1. BRAND COLORS AUDIT
console.log('--- 1. Brand Color System Validation ---');
const {
  BRAND_COLORS,
  LIGHT_THEME_COLORS,
  DARK_THEME_COLORS,
  LIGHT_SEMANTIC_COLORS,
  DARK_SEMANTIC_COLORS
} = require('./src/design-system/theme/colors.ts');

test('Brand Primary Yellow matches authoritative specification (#FFE500)', () => {
  assert.strictEqual(BRAND_COLORS.yellow.toUpperCase(), '#FFE500');
});

test('Brand Primary Red matches authoritative specification (#E52222)', () => {
  assert.strictEqual(BRAND_COLORS.red.toUpperCase(), '#E52222');
});

test('Brand Charcoal matches authoritative specification (#171717)', () => {
  assert.strictEqual(BRAND_COLORS.charcoal.toUpperCase(), '#171717');
});

test('Brand White matches authoritative specification (#FFFFFF)', () => {
  assert.strictEqual(BRAND_COLORS.white.toUpperCase(), '#FFFFFF');
});

// 2. LIGHT THEME TOKENS
console.log('\n--- 2. Light Theme Tokens ---');
test('Light App Background matches #F7F7F5', () => {
  assert.strictEqual(LIGHT_THEME_COLORS.background.toUpperCase(), '#F7F7F5');
});

test('Light Surface matches #FFFFFF', () => {
  assert.strictEqual(LIGHT_THEME_COLORS.surface.toUpperCase(), '#FFFFFF');
});

test('Light Secondary Surface matches #F1F2F3', () => {
  assert.strictEqual(LIGHT_THEME_COLORS.surfaceSecondary.toUpperCase(), '#F1F2F3');
});

test('Light Primary Text matches #171717', () => {
  assert.strictEqual(LIGHT_THEME_COLORS.textPrimary.toUpperCase(), '#171717');
});

test('Light Secondary Text matches #707070', () => {
  assert.strictEqual(LIGHT_THEME_COLORS.textSecondary.toUpperCase(), '#707070');
});

test('Light Disabled Text matches #A0A0A0', () => {
  assert.strictEqual(LIGHT_THEME_COLORS.textDisabled.toUpperCase(), '#A0A0A0');
});

test('Light Border matches #E5E5E5', () => {
  assert.strictEqual(LIGHT_THEME_COLORS.border.toUpperCase(), '#E5E5E5');
});

test('Light Input Background matches #F6F6F6', () => {
  assert.strictEqual(LIGHT_THEME_COLORS.inputBackground.toUpperCase(), '#F6F6F6');
});

// 3. DARK THEME TOKENS
console.log('\n--- 3. Dark Theme Tokens ---');
test('Dark App Background matches #121212', () => {
  assert.strictEqual(DARK_THEME_COLORS.background.toUpperCase(), '#121212');
});

test('Dark Surface matches #1C1C1C', () => {
  assert.strictEqual(DARK_THEME_COLORS.surface.toUpperCase(), '#1C1C1C');
});

test('Dark Secondary Surface matches #262626', () => {
  assert.strictEqual(DARK_THEME_COLORS.surfaceSecondary.toUpperCase(), '#262626');
});

test('Dark Primary Text matches #FFFFFF', () => {
  assert.strictEqual(DARK_THEME_COLORS.textPrimary.toUpperCase(), '#FFFFFF');
});

test('Dark Secondary Text matches #B7B7B7', () => {
  assert.strictEqual(DARK_THEME_COLORS.textSecondary.toUpperCase(), '#B7B7B7');
});

test('Dark Disabled Text matches #777777', () => {
  assert.strictEqual(DARK_THEME_COLORS.textDisabled.toUpperCase(), '#777777');
});

test('Dark Border matches #333333', () => {
  assert.strictEqual(DARK_THEME_COLORS.border.toUpperCase(), '#333333');
});

test('Dark Input Background matches #242424', () => {
  assert.strictEqual(DARK_THEME_COLORS.inputBackground.toUpperCase(), '#242424');
});

// 4. SEMANTIC TOKENS
console.log('\n--- 4. Semantic Color Tokens ---');
const semanticKeys = [
  'success', 'successBg',
  'warning', 'warningBg',
  'error', 'errorBg',
  'info', 'infoBg',
  'inStock', 'inStockBg',
  'outOfStock', 'outOfStockBg',
  'active', 'inactive'
];

semanticKeys.forEach(k => {
  test(`Semantic token '${k}' exists in Light theme`, () => {
    assert(typeof LIGHT_SEMANTIC_COLORS[k] === 'string' && LIGHT_SEMANTIC_COLORS[k].startsWith('#'));
  });
  test(`Semantic token '${k}' exists in Dark theme`, () => {
    assert(typeof DARK_SEMANTIC_COLORS[k] === 'string' && DARK_SEMANTIC_COLORS[k].startsWith('#'));
  });
});

// 5. TYPOGRAPHY SCALE
console.log('\n--- 5. Typography Scale Validation ---');
const { TYPOGRAPHY_SCALE } = require('./src/design-system/theme/typography.ts');

const typographyKeys = [
  'display', 'screenHeading', 'sectionHeading',
  'cardTitle', 'body', 'bodyMedium', 'secondary',
  'caption', 'button', 'price', 'priceSmall', 'metadata'
];

typographyKeys.forEach(k => {
  test(`Typography scale has valid token '${k}' with fontSize & lineHeight`, () => {
    const t = TYPOGRAPHY_SCALE[k];
    assert(t !== undefined);
    assert(typeof t.fontSize === 'number' && t.fontSize >= 10);
    assert(typeof t.lineHeight === 'number' && t.lineHeight >= t.fontSize);
    assert(typeof t.fontWeight === 'string');
  });
});

test('Price typography uses prominent bold weighting (800)', () => {
  assert.strictEqual(TYPOGRAPHY_SCALE.price.fontWeight, '800');
});

test('Button typography uses bold weighting (700)', () => {
  assert.strictEqual(TYPOGRAPHY_SCALE.button.fontWeight, '700');
});

// 6. SPACING, RADIUS & ACCESSIBILITY
console.log('\n--- 6. Spacing, Radius & Touch Target Accessibility ---');
const {
  SPACING_SCALE,
  RADIUS_SCALE,
  ELEVATION_SCALE,
  ICON_SIZES,
  BUTTON_HEIGHTS
} = require('./src/design-system/theme/spacing.ts');

test('Minimum touch target conforms to mobile accessibility standards (>= 44px)', () => {
  assert(SPACING_SCALE.minTouchTarget >= 44);
});

test('Default button heights satisfy touch target accessibility (md >= 44px, lg >= 48px)', () => {
  assert(BUTTON_HEIGHTS.md >= 44);
  assert(BUTTON_HEIGHTS.lg >= 48);
});

test('Screen horizontal padding is 16px', () => {
  assert.strictEqual(SPACING_SCALE.screenHorizontal, 16);
});

test('Corner radius scale defines none, sm, md, lg, xl, and full', () => {
  assert.strictEqual(RADIUS_SCALE.none, 0);
  assert.strictEqual(RADIUS_SCALE.sm, 6);
  assert.strictEqual(RADIUS_SCALE.md, 10);
  assert.strictEqual(RADIUS_SCALE.lg, 14);
  assert.strictEqual(RADIUS_SCALE.xl, 20);
  assert.strictEqual(RADIUS_SCALE.full, 9999);
});

test('Elevation scale provides iOS shadow and Android elevation definitions', () => {
  ['none', 'low', 'medium', 'high'].forEach(level => {
    assert(ELEVATION_SCALE[level] !== undefined);
    assert(typeof ELEVATION_SCALE[level].elevation === 'number');
    assert(typeof ELEVATION_SCALE[level].shadowOpacity === 'number');
  });
});

// 7. THEME FACTORY & SWITCHING
console.log('\n--- 7. Theme Factory & Mode Resolution ---');
const { buildTheme, lightTheme, darkTheme } = require('./src/design-system/theme/ThemeContext.tsx');

test('buildTheme("light") returns valid light theme with isDark === false', () => {
  const theme = buildTheme('light');
  assert.strictEqual(theme.mode, 'light');
  assert.strictEqual(theme.isDark, false);
  assert.strictEqual(theme.colors.background, '#F7F7F5');
});

test('buildTheme("dark") returns valid dark theme with isDark === true', () => {
  const theme = buildTheme('dark');
  assert.strictEqual(theme.mode, 'dark');
  assert.strictEqual(theme.isDark, true);
  assert.strictEqual(theme.colors.background, '#121212');
});

test('Default exported lightTheme is immutable light mode', () => {
  assert.strictEqual(lightTheme.isDark, false);
});

test('Default exported darkTheme is immutable dark mode', () => {
  assert.strictEqual(darkTheme.isDark, true);
});

// 8. REUSABLE COMPONENTS EXPORT AUDIT
console.log('\n--- 8. Reusable Component Exports Audit ---');
const designSystemIndex = require('./src/design-system/index.ts');

const requiredComponents = [
  'Button',
  'TextInput',
  'SearchInput',
  'PhoneInput',
  'OtpInput',
  'Card',
  'ProductCard',
  'ShopCard',
  'SectionHeader',
  'Divider',
  'Badge',
  'StatusIndicator',
  'LoadingIndicator',
  'EmptyState',
  'ErrorState',
  'SuccessState',
  'Icon',
  'Header',
  'BackButton',
  'BottomNavItem',
  'JesFiLogo',
  'Wordmark',
  'BrandHeader',
  'ThemeProvider',
  'useTheme',
  'useThemeColors'
];

requiredComponents.forEach(comp => {
  test(`Component / export '${comp}' is present in public design-system barrel`, () => {
    assert(designSystemIndex[comp] !== undefined, `Missing export: ${comp}`);
  });
});

// 9. TYPESCRIPT COMPILATION
console.log('\n--- 9. TypeScript Compilation Verification ---');
test('Design system compiles strictly with zero TypeScript errors', () => {
  try {
    execSync('npm run typecheck', { stdio: 'pipe' });
  } catch (err) {
    throw new Error(`TypeScript compilation failed: ${err.stderr ? err.stderr.toString() : err.message}`);
  }
});

// 10. EXISTING CODEBASE COMPATIBILITY
console.log('\n--- 10. Existing Codebase Compatibility ---');
test('Existing App.js imports and syntax remain valid', () => {
  const appContent = fs.readFileSync('./App.js', 'utf8');
  assert(appContent.includes('export default function App'));
});

test('Existing src/services/api.js remains intact', () => {
  assert(fs.existsSync('./src/services/api.js'));
});

// SUMMARY
console.log('\n======================================================');
console.log(`TOTAL TESTS PASSED: ${passCount}`);
console.log(`TOTAL TESTS FAILED: ${failCount}`);
if (failCount === 0) {
  console.log('ALL JESFI DESIGN SYSTEM FOUNDATION TESTS PASSED!');
  console.log('======================================================\n');
  process.exit(0);
} else {
  console.error('SOME DESIGN SYSTEM TESTS FAILED! CHECK LOGS.');
  console.log('======================================================\n');
  process.exit(1);
}
