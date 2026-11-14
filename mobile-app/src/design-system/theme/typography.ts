import { TypographyScale } from './types';

/**
 * Standard JesFi Typography Scale
 * Uses system fonts (San Francisco on iOS, Roboto on Android) for maximum native performance,
 * zero layout shift, and clean rendering across devices.
 */
export const TYPOGRAPHY_SCALE: TypographyScale = {
  display: {
    fontSize: 32,
    lineHeight: 38,
    fontWeight: '800',
    letterSpacing: -0.5
  },
  screenHeading: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '800',
    letterSpacing: -0.3
  },
  sectionHeading: {
    fontSize: 19,
    lineHeight: 25,
    fontWeight: '700',
    letterSpacing: -0.2
  },
  cardTitle: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600'
  },
  body: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '400'
  },
  bodyMedium: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '500'
  },
  secondary: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '400'
  },
  caption: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '400'
  },
  button: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
    letterSpacing: 0.2
  },
  price: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '800',
    letterSpacing: -0.3
  },
  priceSmall: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '700'
  },
  metadata: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '500'
  }
};
