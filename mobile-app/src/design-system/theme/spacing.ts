import {
  ButtonHeights,
  ElevationScale,
  IconSizes,
  RadiusScale,
  SpacingScale
} from './types';

/**
 * 4px Baseline Spacing Scale
 */
export const SPACING_SCALE: SpacingScale = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,

  // Semantic layout aliases
  screenHorizontal: 16,
  sectionSpacing: 20,
  componentSpacing: 12,
  cardPadding: 14,
  inputPadding: 12,
  minTouchTarget: 44
};

/**
 * Corner Radius Scale
 */
export const RADIUS_SCALE: RadiusScale = {
  none: 0,
  sm: 6,
  md: 10,
  lg: 14,
  xl: 20,
  full: 9999
};

/**
 * Elevation Scale (iOS Shadow + Android Elevation)
 */
export const ELEVATION_SCALE: ElevationScale = {
  none: {
    shadowColor: 'transparent',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0,
    shadowRadius: 0,
    elevation: 0
  },
  low: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 3,
    elevation: 2
  },
  medium: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 6,
    elevation: 4
  },
  high: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 12,
    elevation: 8
  }
};

/**
 * Centralized Icon Sizes
 */
export const ICON_SIZES: IconSizes = {
  sm: 16,
  md: 20,
  lg: 24,
  xl: 28,
  xxl: 36
};

/**
 * Touch-Friendly Button Heights
 */
export const BUTTON_HEIGHTS: ButtonHeights = {
  sm: 36,
  md: 44,
  lg: 52
};

