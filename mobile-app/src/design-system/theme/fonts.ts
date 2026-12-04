/**
 * JesFi Brand Font Configuration
 * Plus Jakarta Sans — geometric sans-serif tailored for modern hyperlocal commerce.
 */

// Safe fallback for Node.js test execution environments
if (typeof require !== 'undefined' && (require as any).extensions && !(require as any).extensions['.ttf']) {
  (require as any).extensions['.ttf'] = () => ({});
}

export const FONT_FAMILIES = {
  regular: 'PlusJakartaSans-Regular',
  medium: 'PlusJakartaSans-Medium',
  semiBold: 'PlusJakartaSans-SemiBold',
  bold: 'PlusJakartaSans-Bold',
  extraBold: 'PlusJakartaSans-ExtraBold',
} as const;

export type FontFamilyKey = keyof typeof FONT_FAMILIES;

/**
 * Expo Font loader map
 * Pass directly to useFonts(CUSTOM_FONT_MAP) or Font.loadAsync(CUSTOM_FONT_MAP)
 */
export const CUSTOM_FONT_MAP = {
  'PlusJakartaSans-Regular': require('../../../assets/fonts/PlusJakartaSans-Regular.ttf'),
  'PlusJakartaSans-Medium': require('../../../assets/fonts/PlusJakartaSans-Medium.ttf'),
  'PlusJakartaSans-SemiBold': require('../../../assets/fonts/PlusJakartaSans-SemiBold.ttf'),
  'PlusJakartaSans-Bold': require('../../../assets/fonts/PlusJakartaSans-Bold.ttf'),
  'PlusJakartaSans-ExtraBold': require('../../../assets/fonts/PlusJakartaSans-ExtraBold.ttf'),
};
