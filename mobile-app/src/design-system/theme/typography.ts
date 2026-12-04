import { TypographyScale } from './types';
import { FONT_FAMILIES } from './fonts';

/**
 * Standard JesFi Typography Scale
 * Uses brand font Plus Jakarta Sans across all scale tiers.
 * Guarantees consistent brand identity, high legibility, and premium grocery commerce aesthetics.
 */
export const TYPOGRAPHY_SCALE: TypographyScale = {
  display: {
    fontSize: 32,
    lineHeight: 38,
    fontWeight: '800',
    fontFamily: FONT_FAMILIES.extraBold,
    letterSpacing: -0.5
  },
  screenHeading: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '800',
    fontFamily: FONT_FAMILIES.extraBold,
    letterSpacing: -0.3
  },
  sectionHeading: {
    fontSize: 19,
    lineHeight: 25,
    fontWeight: '700',
    fontFamily: FONT_FAMILIES.bold,
    letterSpacing: -0.2
  },
  cardTitle: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
    fontFamily: FONT_FAMILIES.semiBold
  },
  body: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '400',
    fontFamily: FONT_FAMILIES.regular
  },
  bodyMedium: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '500',
    fontFamily: FONT_FAMILIES.medium
  },
  secondary: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '400',
    fontFamily: FONT_FAMILIES.regular
  },
  caption: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '400',
    fontFamily: FONT_FAMILIES.regular
  },
  button: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
    fontFamily: FONT_FAMILIES.bold,
    letterSpacing: 0.2
  },
  price: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '800',
    fontFamily: FONT_FAMILIES.extraBold,
    letterSpacing: -0.3
  },
  priceSmall: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '700',
    fontFamily: FONT_FAMILIES.bold
  },
  metadata: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '500',
    fontFamily: FONT_FAMILIES.medium
  }
};
