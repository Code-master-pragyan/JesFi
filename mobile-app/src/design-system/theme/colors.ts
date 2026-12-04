import { BrandColors, SemanticColors, ThemeColors } from './types';

/**
 * Authoritative JesFi Brand Color System
 */
export const BRAND_COLORS: BrandColors = {
  yellow: '#FFE500',      // Primary vibrant brand yellow
  yellowDark: '#E5BD19',  // Darker yellow for pressed / high contrast
  red: '#E52222',         // Primary active brand red
  redDark: '#C41818',     // Deep brand red for pressed / focused state
  charcoal: '#171717',    // Deep charcoal brand neutral
  white: '#FFFFFF'        // Pure white
};

/**
 * Light Semantic Tokens
 */
export const LIGHT_SEMANTIC_COLORS: SemanticColors = {
  success: '#16834A',
  successBg: '#EAF7EE',
  warning: '#D97706',
  warningBg: '#FEF3C7',
  error: '#E52222',
  errorBg: '#FEE2E2',
  info: '#2563EB',
  infoBg: '#EFF6FF',
  inStock: '#16834A',
  inStockBg: '#EAF7EE',
  outOfStock: '#DC2626',
  outOfStockBg: '#FEE2E2',
  active: '#16834A',
  inactive: '#9CA3AF'
};

/**
 * Dark Semantic Tokens
 */
export const DARK_SEMANTIC_COLORS: SemanticColors = {
  success: '#22C55E',
  successBg: '#133820',
  warning: '#F59E0B',
  warningBg: '#3B2B11',
  error: '#EF4444',
  errorBg: '#3B1818',
  info: '#3B82F6',
  infoBg: '#172554',
  inStock: '#22C55E',
  inStockBg: '#133820',
  outOfStock: '#EF4444',
  outOfStockBg: '#3B1818',
  active: '#22C55E',
  inactive: '#6B7280'
};

/**
 * Light Theme Colors Palette
 */
export const LIGHT_THEME_COLORS: ThemeColors = {
  brandPrimary: BRAND_COLORS.yellow,
  brandPrimaryDark: BRAND_COLORS.yellowDark,
  brandAccent: BRAND_COLORS.red,
  brandCharcoal: BRAND_COLORS.charcoal,

  background: '#F7F7F5',
  surface: '#FFFFFF',
  surfaceSecondary: '#F1F2F3',
  surfaceElevated: '#FFFFFF',
  inputBackground: '#F6F6F6',

  textPrimary: '#171717',
  textSecondary: '#707070',
  textDisabled: '#A0A0A0',
  textInverse: '#FFFFFF',
  textOnBrand: '#171717',

  border: '#E5E5E5',
  borderFocus: '#171717',
  divider: '#EBEBEB',

  semantic: LIGHT_SEMANTIC_COLORS
};

/**
 * Dark Theme Colors Palette
 */
export const DARK_THEME_COLORS: ThemeColors = {
  brandPrimary: BRAND_COLORS.yellow,
  brandPrimaryDark: BRAND_COLORS.yellowDark,
  brandAccent: BRAND_COLORS.red,
  brandCharcoal: BRAND_COLORS.charcoal,

  background: '#121212',
  surface: '#1C1C1C',
  surfaceSecondary: '#262626',
  surfaceElevated: '#2A2A2A',
  inputBackground: '#242424',

  textPrimary: '#FFFFFF',
  textSecondary: '#B7B7B7',
  textDisabled: '#777777',
  textInverse: '#171717',
  textOnBrand: '#171717',

  border: '#333333',
  borderFocus: BRAND_COLORS.yellow,
  divider: '#2B2B2B',

  semantic: DARK_SEMANTIC_COLORS
};

