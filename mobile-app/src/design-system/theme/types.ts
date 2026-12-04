export type ThemeMode = 'light' | 'dark';
export type ThemePreference = 'light' | 'dark' | 'system';

export interface BrandColors {
  yellow: string;
  yellowDark: string;
  red: string;
  redDark: string;
  charcoal: string;
  white: string;
}

export interface SemanticColors {
  success: string;
  successBg: string;
  warning: string;
  warningBg: string;
  error: string;
  errorBg: string;
  info: string;
  infoBg: string;
  inStock: string;
  inStockBg: string;
  outOfStock: string;
  outOfStockBg: string;
  active: string;
  inactive: string;
}

export interface ThemeColors {
  // Brand Anchors
  brandPrimary: string;
  brandPrimaryDark: string;
  brandAccent: string;
  brandCharcoal: string;

  // Surfaces & Backgrounds
  background: string;
  surface: string;
  surfaceSecondary: string;
  surfaceElevated: string;
  inputBackground: string;

  // Text
  textPrimary: string;
  textSecondary: string;
  textDisabled: string;
  textInverse: string;
  textOnBrand: string;

  // Borders & Dividers
  border: string;
  borderFocus: string;
  divider: string;

  // Semantic Tokens
  semantic: SemanticColors;
}

export interface TypographyToken {
  fontSize: number;
  lineHeight: number;
  fontWeight: '400' | '500' | '600' | '700' | '800' | '900';
  fontFamily?: string;
  letterSpacing?: number;
}

export interface TypographyScale {
  display: TypographyToken;
  screenHeading: TypographyToken;
  sectionHeading: TypographyToken;
  cardTitle: TypographyToken;
  body: TypographyToken;
  bodyMedium: TypographyToken;
  secondary: TypographyToken;
  caption: TypographyToken;
  button: TypographyToken;
  price: TypographyToken;
  priceSmall: TypographyToken;
  metadata: TypographyToken;
}

export interface SpacingScale {
  xxs: number;
  xs: number;
  sm: number;
  md: number;
  lg: number;
  xl: number;
  xxl: number;
  xxxl: number;

  // Layout-specific aliases
  screenHorizontal: number;
  sectionSpacing: number;
  componentSpacing: number;
  cardPadding: number;
  inputPadding: number;
  minTouchTarget: number;
}

export interface RadiusScale {
  none: number;
  sm: number;
  md: number;
  lg: number;
  xl: number;
  full: number;
}

export interface ElevationStyle {
  shadowColor: string;
  shadowOffset: { width: number; height: number };
  shadowOpacity: number;
  shadowRadius: number;
  elevation: number;
}

export interface ElevationScale {
  none: ElevationStyle;
  low: ElevationStyle;
  medium: ElevationStyle;
  high: ElevationStyle;
}

export interface IconSizes {
  sm: number;
  md: number;
  lg: number;
  xl: number;
  xxl: number;
}

export interface ButtonHeights {
  sm: number;
  md: number;
  lg: number;
}

export interface JesFiTheme {
  mode: ThemeMode;
  isDark: boolean;
  colors: ThemeColors;
  typography: TypographyScale;
  spacing: SpacingScale;
  radius: RadiusScale;
  elevation: ElevationScale;
  icons: IconSizes;
  buttonHeight: ButtonHeights;
}

