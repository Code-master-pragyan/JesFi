/**
 * JesFi Rider App — Centralized Design Tokens
 * Follows JesFi brand identity with a clean, high-contrast, white-dominant aesthetic
 * optimized for delivery partners in outdoor daylight and dark environments.
 */

import { FONT_FAMILIES } from './fonts';

export const colors = {
  // Brand Anchors
  white: '#FFFFFF',
  primaryYellow: '#FFE500',
  primaryRed: '#E52222',
  charcoal: '#171717',

  // Surfaces & Borders
  lightGrey: '#F3F4F6',
  borderGrey: '#E5E7EB',
  surfaceCard: '#FFFFFF',
  surfaceSubtle: '#F9FAFB',

  // Typography
  textPrimary: '#171717',
  textSecondary: '#6B7280',
  textMuted: '#9CA3AF',
  textInverse: '#FFFFFF',

  // Delivery Status Badges
  statusPending: '#F59E0B',
  statusReady: '#FFE500',
  statusOutForDelivery: '#2563EB',
  statusDelivered: '#16A34A',
  statusCancelled: '#E52222',

  // Payment (COD)
  codBadgeBackground: '#FEF3C7',
  codBadgeText: '#92400E',
  successGreen: '#16A34A',
  successBackground: '#DCFCE7',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const typography = {
  fonts: FONT_FAMILIES,
  sizes: {
    xs: 12,
    sm: 14,
    md: 16,
    lg: 18,
    xl: 20,
    xxl: 24,
    hero: 28,
  },
  weights: {
    regular: '400' as const,
    medium: '500' as const,
    semibold: '600' as const,
    bold: '700' as const,
    heavy: '900' as const,
  },
  lineHeights: {
    tight: 1.2,
    normal: 1.4,
    relaxed: 1.6,
  },
} as const;

export const radii = {
  sm: 6,
  md: 10,
  lg: 14,
  xl: 18,
  pill: 9999,
} as const;

export const shadows = {
  subtle: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  card: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
} as const;

export const tokens = {
  colors,
  spacing,
  typography,
  radii,
  shadows,
} as const;

export default tokens;
