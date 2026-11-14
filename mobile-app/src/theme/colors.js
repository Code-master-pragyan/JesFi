import { BRAND_COLORS, LIGHT_THEME_COLORS } from '../design-system/theme/colors';

// Backward compatibility alias for legacy imports
export const COLORS = {
  yellow: BRAND_COLORS.yellow,
  yellowDark: BRAND_COLORS.yellowDark,
  black: BRAND_COLORS.charcoal,
  cardBg: LIGHT_THEME_COLORS.surface,
  bg: LIGHT_THEME_COLORS.background,
  red: BRAND_COLORS.red,
  green: LIGHT_THEME_COLORS.semantic.success,
  text: LIGHT_THEME_COLORS.textPrimary,
  muted: LIGHT_THEME_COLORS.textSecondary,
  border: LIGHT_THEME_COLORS.border
};

export default COLORS;
