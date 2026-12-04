# Stage 3.1: JesFi Design System & Visual Foundation Report

**Project:** JesFi (ZesFi)  
**Architecture:** Version 2.0 Hyperlocal Multi-Store Architecture  
**Stage:** 3.1 — Customer Mobile App: Design System & Visual Foundation  
**Framework:** React Native 0.81.4 + Expo SDK 54.0.0 (TypeScript Strict)  
**Date:** November 2026  
**Status:** Completed  

---

## 1. Repository Audit Findings

Prior to implementing the design system, an audit of `mobile-app/` was performed:
1. **Existing Structure**: `mobile-app/` contained Expo SDK ~54.0.0, React 19.1.0, React Native 0.81.4, `expo-location`, `expo-image-picker`, and `socket.io-client`.
2. **Existing Styling**: `src/theme/colors.js` contained a rudimentary 11-property color map. Colors were scattered as hardcoded string literals inside inline styles throughout `App.js`.
3. **Typography & Spacing**: No centralized typography scale, elevation, corner radius, or spacing system existed.
4. **Logo Asset Inspection**: No approved logo image asset (`.png`, `.svg`, `.webp`) was located in the repository. As directed by the specification, a reusable logo presentation component was created with a clear asset slot and a high-contrast provisional emblem placeholder.
5. **Icon System**: No centralized icon library was configured in `package.json`. `@expo/vector-icons@^15.1.1` was installed to provide standard, consistent Ionicons vector glyphs without introducing incompatible major framework changes.
6. **TypeScript Configuration**: `mobile-app/` lacked a `tsconfig.json`. A clean configuration extending `expo/tsconfig.base` with strict type checking and `@/*` alias support was added.

---

## 2. Files Created and Modified

### Created Files
- `mobile-app/tsconfig.json`: TypeScript configuration extending `expo/tsconfig.base` with strict mode enabled.
- `mobile-app/src/design-system/index.ts`: Public design system barrel export.
- `mobile-app/src/design-system/theme/types.ts`: Type-safe TypeScript interfaces for theme tokens, typography, spacing, radii, elevations, and semantic states.
- `mobile-app/src/design-system/theme/colors.ts`: Canonical brand colors (`#FFE500`, `#E52222`, `#171717`, `#FFFFFF`), balanced Light and Dark theme palettes, and semantic color tokens.
- `mobile-app/src/design-system/theme/typography.ts`: Standard 4px-aligned typography scale (display, screen heading, section heading, card title, body, caption, button, price, metadata).
- `mobile-app/src/design-system/theme/spacing.ts`: 4px baseline spacing scale, corner radii, iOS/Android elevations, icon sizes, and minimum touch target (`44px`).
- `mobile-app/src/design-system/theme/ThemeContext.tsx`: `ThemeProvider`, `useTheme()`, `useThemeColors()`, `buildTheme()`, supporting `light`, `dark`, and `system` preferences (defaulting strictly to Light theme).
- `mobile-app/src/design-system/components/Navigation/Icon.tsx`: Unified icon wrapper enforcing consistent sizing, alignment, and theme color inheritance.
- `mobile-app/src/design-system/components/Button/Button.tsx`: Accessible buttons supporting `primary`, `secondary`, `outline`, `destructive` variants with `disabled` and `loading` states.
- `mobile-app/src/design-system/components/Input/TextInput.tsx`: Form input supporting labels, placeholder, helper text, error text with icon, and clear button.
- `mobile-app/src/design-system/components/Input/SearchInput.tsx`: Pill-style grocery search input with leading search icon and trailing clear button.
- `mobile-app/src/design-system/components/Input/PhoneInput.tsx`: Phone input with `+91` Indian country code badge, flag indicator, and numeric keyboard restriction.
- `mobile-app/src/design-system/components/Input/OtpInput.tsx`: Multi-digit verification code input boxes with active/error highlight borders.
- `mobile-app/src/design-system/components/Surface/Card.tsx`: Standard card container supporting `elevated`, `outlined`, and `flat` variants.
- `mobile-app/src/design-system/components/Surface/ProductCard.tsx`: Product item foundation with image container, discount badge, pricing, original price strike-through, and cart stepper button.
- `mobile-app/src/design-system/components/Surface/ShopCard.tsx`: Store card foundation with category badge, distance tag, operating hours, and active status indicator.
- `mobile-app/src/design-system/components/Surface/SectionHeader.tsx`: Title, subtitle, and action link header.
- `mobile-app/src/design-system/components/Surface/Divider.tsx`: Themed horizontal/vertical rule.
- `mobile-app/src/design-system/components/Surface/Badge.tsx`: Pill badge for brand, success, warning, error, info, and neutral tags.
- `mobile-app/src/design-system/components/Surface/StatusIndicator.tsx`: Status dot and label for store and delivery stages.
- `mobile-app/src/design-system/components/Feedback/LoadingIndicator.tsx`: Themed brand spinner with optional loading message.
- `mobile-app/src/design-system/components/Feedback/EmptyState.tsx`: Icon, title, description, and primary action button.
- `mobile-app/src/design-system/components/Feedback/ErrorState.tsx`: Error icon, message, and retry action button.
- `mobile-app/src/design-system/components/Feedback/SuccessState.tsx`: Success checkmark, title, description, and confirmation action button.
- `mobile-app/src/design-system/components/Navigation/Header.tsx`: Standard header foundation with back button and right action slot.
- `mobile-app/src/design-system/components/Navigation/BackButton.tsx`: Touch-friendly chevron back button (`>= 44px`).
- `mobile-app/src/design-system/components/Navigation/BottomNavItem.tsx`: Bottom navigation item foundation with active/inactive state and badge counter.
- `mobile-app/src/design-system/components/Branding/JesFiLogo.tsx`: Reusable logo presentation component with asset slot and provisional emblem placeholder.
- `mobile-app/src/design-system/components/Branding/Wordmark.tsx`: Typographic wordmark ("JesFi") with yellow/red lightning accent.
- `mobile-app/src/design-system/components/Branding/BrandHeader.tsx`: Branded top strip featuring the wordmark, town location selector pill, and cart badge.
- `mobile-app/src/design-system/showcase/DesignSystemShowcase.tsx`: Interactive preview screen rendering all components in both Light and Dark themes.
- `mobile-app/test-design-system.js`: Automated design system test suite (100 tests).

### Modified Files
- `mobile-app/package.json`: Added `@expo/vector-icons@^15.1.1` to `dependencies`, added `"typecheck"` and `"test:design-system"` scripts.
- `mobile-app/src/theme/colors.js`: Preserved backward compatibility by re-exporting canonical brand tokens as `COLORS`.
- `mobile-app/App.js`: Wrapped with `ThemeProvider` and added a toggle button to preview the live design system showcase.

---

## 3. Final Colour Palette

### 3.1 Primary Brand Palette
| Name | Hex Value | Role & Usage |
| :--- | :--- | :--- |
| **Primary Yellow** | `#FFE500` | Core brand recognition, primary CTA buttons, active accents |
| **Primary Red** | `#E52222` | Brand accent spark, destructive actions, discount badges, critical alerts |
| **Charcoal** | `#171717` | High-contrast brand headers, text primary in light theme, card contrast |
| **White** | `#FFFFFF` | Core surface neutral, clean background for primary shopping |

### 3.2 Light Theme (Default)
| Token | Hex Value | Description |
| :--- | :--- | :--- |
| `background` | `#F7F7F5` | Neutral soft background for main browsing |
| `surface` | `#FFFFFF` | Cards, product tiles, search bars, sheets |
| `surfaceSecondary` | `#F1F2F3` | Subtle containers, inactive pills, chips |
| `textPrimary` | `#171717` | High-contrast headers, titles, and body |
| `textSecondary` | `#707070` | Subtitles, units, operating hours |
| `textDisabled` | `#A0A0A0` | Placeholders and disabled states |
| `border` | `#E5E5E5` | Clean card outlines and input borders |
| `inputBackground` | `#F6F6F6` | Form input and search fields |

### 3.3 Dark Theme
| Token | Hex Value | Description |
| :--- | :--- | :--- |
| `background` | `#121212` | True dark background |
| `surface` | `#1C1C1C` | Dark card surface |
| `surfaceSecondary` | `#262626` | Elevated cards, chip backgrounds |
| `textPrimary` | `#FFFFFF` | Pure white text |
| `textSecondary` | `#B7B7B7` | Muted secondary copy |
| `textDisabled` | `#777777` | Inactive captions and placeholders |
| `border` | `#333333` | Subtle dark borders |
| `inputBackground` | `#242424` | Form inputs in dark mode |

### 3.4 Semantic Tokens
| Semantic Role | Light Hex | Dark Hex | Role |
| :--- | :--- | :--- | :--- |
| `success` | `#16834A` | `#22C55E` | Order confirmed, delivered, in-stock |
| `successBg` | `#EAF7EE` | `#133820` | Success badge background |
| `warning` | `#D97706` | `#F59E0B` | Low stock, pending confirmation |
| `warningBg` | `#FEF3C7` | `#3B2B11` | Warning badge background |
| `error` | `#E52222` | `#EF4444` | Form errors, out of stock, cancelled |
| `errorBg` | `#FEE2E2` | `#3B1818` | Error card background |
| `info` | `#2563EB` | `#3B82F6` | Dispatch notifications, tips |
| `infoBg` | `#EFF6FF` | `#172554` | Info badge background |
| `active` | `#16834A` | `#22C55E` | Open stores, online riders |
| `inactive` | `#9CA3AF` | `#6B7280` | Closed stores, offline riders |

---

## 4. Typography Decisions

Uses native system fonts (`San Francisco` on iOS, `Roboto` on Android) to guarantee instant zero-layout-shift rendering, native accessibility, and full compatibility with system font-size scaling.

| Token | Size | Line Height | Weight | Usage |
| :--- | :--- | :--- | :--- | :--- |
| `display` | 32px | 38px | 800 | Onboarding hero, promotional banners |
| `screenHeading` | 24px | 30px | 800 | Top-level screen titles |
| `sectionHeading` | 19px | 25px | 700 | Category titles, shop names |
| `cardTitle` | 16px | 22px | 600 | Product names, address labels |
| `body` | 15px | 22px | 400 | Standard descriptive text, inputs |
| `bodyMedium` | 15px | 22px | 500 | Form labels, bold descriptions |
| `secondary` | 13px | 18px | 400 | Shop addresses, secondary metadata |
| `caption` | 12px | 16px | 400 | Units, timestamps, helper text |
| `button` | 15px | 20px | 700 | Primary and secondary button text |
| `price` | 18px | 24px | 800 | Product retail price (prominent) |
| `priceSmall` | 14px | 18px | 700 | Compact cart and list pricing |
| `metadata` | 11px | 14px | 500 | Badges, micro tags |

---

## 5. Spacing, Radius and Elevation Tokens

- **4px Baseline Spacing**: `xxs: 2`, `xs: 4`, `sm: 8`, `md: 12`, `lg: 16`, `xl: 20`, `xxl: 24`, `xxxl: 32`.
- **Layout Aliases**: `screenHorizontal: 16`, `sectionSpacing: 20`, `componentSpacing: 12`, `cardPadding: 14`, `inputPadding: 12`.
- **Touch Target Accessibility**: Minimum touch target of `44px` enforced across all buttons, inputs, back buttons, and tab bar items.
- **Corner Radii**: `sm: 6`, `md: 10`, `lg: 14`, `xl: 20`, `full: 9999` (for pill badges and search bars).
- **Elevation**: Dual-platform support with native Android `elevation` and iOS `shadowOffset` / `shadowOpacity` / `shadowRadius`.

---

## 6. Theme Architecture & Consumer API

```tsx
import { ThemeProvider, useTheme, useThemeColors, Button, ProductCard } from '@/design-system';

export function MyComponent() {
  const { theme, isDark, toggleTheme } = useTheme();
  const colors = useThemeColors();

  return (
    <View style={{ backgroundColor: colors.background }}>
      <Button label="Toggle Theme" variant="primary" onPress={toggleTheme} />
    </View>
  );
}
```

- **Type-Safe**: `useTheme()` returns full `JesFiTheme` object with IntelliSense auto-completion for colors, spacing, typography, and elevations.
- **Theme Selection**: Supports `'light'`, `'dark'`, and `'system'` preferences with light theme as the initial default.
- **No Hardcoded Values**: Components consume `theme.colors` directly, ensuring zero visual regressions when switching themes.

---

## 7. Reusable Component Library

| Category | Component | Key Features |
| :--- | :--- | :--- |
| **Buttons** | `Button` | Variants (`primary`, `secondary`, `outline`, `destructive`), sizes (`sm`, `md`, `lg`), `loading` spinner, `disabled` opacity, left/right icons, `>= 44px` touch target. |
| **Inputs** | `TextInput` | Themed border, active focus border, label, helper text, error state with icon, and clear button. |
| | `SearchInput` | Pill-shaped grocery search input with leading search icon and trailing clear button. |
| | `PhoneInput` | Indian `+91` flag badge, number formatting, numeric keypad restriction. |
| | `OtpInput` | Multi-digit verification boxes with active box highlight and error border. |
| **Surfaces** | `Card` | Outlined, elevated, and flat variants with customizable press behavior. |
| | `ProductCard` | Image slot, discount tag, title, unit, price, original price strike-through, out-of-stock badge, and add/stepper button. |
| | `ShopCard` | Category badge, distance indicator (`km`), operating hours, active badge. |
| | `SectionHeader` | Title, subtitle, and "See All" chevron action button. |
| | `Divider` | Horizontal and vertical dividers. |
| | `Badge` | Pill badges for brand, success, warning, error, info, neutral tags. |
| | `StatusIndicator` | Status dot and text label (`active`, `pending`, `inactive`, `error`). |
| **Feedback** | `LoadingIndicator` | Themed spinner with optional loading message. |
| | `EmptyState` | Empty icon illustration, title, description, and action button. |
| | `ErrorState` | Error icon, title, description, and retry action button. |
| | `SuccessState` | Checkmark icon, title, description, and continue button. |
| **Navigation** | `Icon` | Unified Ionicons wrapper with theme color inheritance and sizing. |
| | `Header` | Screen header with back button and right action slot. |
| | `BackButton` | Accessible back button (`>= 44px` touch target). |
| | `BottomNavItem` | Bottom tab bar item with active state, label, and badge counter. |
| **Branding** | `JesFiLogo` | Reusable logo component with asset slot and provisional emblem placeholder. |
| | `Wordmark` | Distinctive "JesFi" wordmark with brand lightning accent. |
| | `BrandHeader` | Branded top strip with wordmark, town selector pill, and cart badge. |

---

## 8. Test Execution Results

Executed automated test suite `npm run test:design-system` (`mobile-app/test-design-system.js`):
```text
=== STARTING JESFI DESIGN SYSTEM VALIDATION SUITE ===

--- 1. Brand Color System Validation ---
  [PASS] Brand Primary Yellow matches authoritative specification (#FFE500)
  [PASS] Brand Primary Red matches authoritative specification (#E52222)
  [PASS] Brand Charcoal matches authoritative specification (#171717)
  [PASS] Brand White matches authoritative specification (#FFFFFF)

--- 2. Light Theme Tokens ---
  [PASS] Light App Background matches #F7F7F5
  [PASS] Light Surface matches #FFFFFF
  [PASS] Light Secondary Surface matches #F1F2F3
  [PASS] Light Primary Text matches #171717
  [PASS] Light Secondary Text matches #707070
  [PASS] Light Disabled Text matches #A0A0A0
  [PASS] Light Border matches #E5E5E5
  [PASS] Light Input Background matches #F6F6F6

--- 3. Dark Theme Tokens ---
  [PASS] Dark App Background matches #121212
  [PASS] Dark Surface matches #1C1C1C
  [PASS] Dark Secondary Surface matches #262626
  [PASS] Dark Primary Text matches #FFFFFF
  [PASS] Dark Secondary Text matches #B7B7B7
  [PASS] Dark Disabled Text matches #777777
  [PASS] Dark Border matches #333333
  [PASS] Dark Input Background matches #242424

--- 4. Semantic Color Tokens ---
  [PASS] Semantic token 'success' exists in Light theme
  [PASS] Semantic token 'success' exists in Dark theme
  [PASS] Semantic token 'successBg' exists in Light theme
  [PASS] Semantic token 'successBg' exists in Dark theme
  [PASS] Semantic token 'warning' exists in Light theme
  [PASS] Semantic token 'warning' exists in Dark theme
  [PASS] Semantic token 'warningBg' exists in Light theme
  [PASS] Semantic token 'warningBg' exists in Dark theme
  [PASS] Semantic token 'error' exists in Light theme
  [PASS] Semantic token 'error' exists in Dark theme
  [PASS] Semantic token 'errorBg' exists in Light theme
  [PASS] Semantic token 'errorBg' exists in Dark theme
  [PASS] Semantic token 'info' exists in Light theme
  [PASS] Semantic token 'info' exists in Dark theme
  [PASS] Semantic token 'infoBg' exists in Light theme
  [PASS] Semantic token 'infoBg' exists in Dark theme
  [PASS] Semantic token 'inStock' exists in Light theme
  [PASS] Semantic token 'inStock' exists in Dark theme
  [PASS] Semantic token 'inStockBg' exists in Light theme
  [PASS] Semantic token 'inStockBg' exists in Dark theme
  [PASS] Semantic token 'outOfStock' exists in Light theme
  [PASS] Semantic token 'outOfStock' exists in Dark theme
  [PASS] Semantic token 'outOfStockBg' exists in Light theme
  [PASS] Semantic token 'outOfStockBg' exists in Dark theme
  [PASS] Semantic token 'active' exists in Light theme
  [PASS] Semantic token 'active' exists in Dark theme
  [PASS] Semantic token 'inactive' exists in Light theme
  [PASS] Semantic token 'inactive' exists in Dark theme

--- 5. Typography Scale Validation ---
  [PASS] Typography scale has valid token 'display' with fontSize & lineHeight
  [PASS] Typography scale has valid token 'screenHeading' with fontSize & lineHeight
  [PASS] Typography scale has valid token 'sectionHeading' with fontSize & lineHeight
  [PASS] Typography scale has valid token 'cardTitle' with fontSize & lineHeight
  [PASS] Typography scale has valid token 'body' with fontSize & lineHeight
  [PASS] Typography scale has valid token 'bodyMedium' with fontSize & lineHeight
  [PASS] Typography scale has valid token 'secondary' with fontSize & lineHeight
  [PASS] Typography scale has valid token 'caption' with fontSize & lineHeight
  [PASS] Typography scale has valid token 'button' with fontSize & lineHeight
  [PASS] Typography scale has valid token 'price' with fontSize & lineHeight
  [PASS] Typography scale has valid token 'priceSmall' with fontSize & lineHeight
  [PASS] Typography scale has valid token 'metadata' with fontSize & lineHeight
  [PASS] Price typography uses prominent bold weighting (800)
  [PASS] Button typography uses bold weighting (700)

--- 6. Spacing, Radius & Touch Target Accessibility ---
  [PASS] Minimum touch target conforms to mobile accessibility standards (>= 44px)
  [PASS] Default button heights satisfy touch target accessibility (md >= 44px, lg >= 48px)
  [PASS] Screen horizontal padding is 16px
  [PASS] Corner radius scale defines none, sm, md, lg, xl, and full
  [PASS] Elevation scale provides iOS shadow and Android elevation definitions

--- 7. Theme Factory & Mode Resolution ---
  [PASS] buildTheme("light") returns valid light theme with isDark === false
  [PASS] buildTheme("dark") returns valid dark theme with isDark === true
  [PASS] Default exported lightTheme is immutable light mode
  [PASS] Default exported darkTheme is immutable dark mode

--- 8. Reusable Component Exports Audit ---
  [PASS] Component / export 'Button' is present in public design-system barrel
  [PASS] Component / export 'TextInput' is present in public design-system barrel
  [PASS] Component / export 'SearchInput' is present in public design-system barrel
  [PASS] Component / export 'PhoneInput' is present in public design-system barrel
  [PASS] Component / export 'OtpInput' is present in public design-system barrel
  [PASS] Component / export 'Card' is present in public design-system barrel
  [PASS] Component / export 'ProductCard' is present in public design-system barrel
  [PASS] Component / export 'ShopCard' is present in public design-system barrel
  [PASS] Component / export 'SectionHeader' is present in public design-system barrel
  [PASS] Component / export 'Divider' is present in public design-system barrel
  [PASS] Component / export 'Badge' is present in public design-system barrel
  [PASS] Component / export 'StatusIndicator' is present in public design-system barrel
  [PASS] Component / export 'LoadingIndicator' is present in public design-system barrel
  [PASS] Component / export 'EmptyState' is present in public design-system barrel
  [PASS] Component / export 'ErrorState' is present in public design-system barrel
  [PASS] Component / export 'SuccessState' is present in public design-system barrel
  [PASS] Component / export 'Icon' is present in public design-system barrel
  [PASS] Component / export 'Header' is present in public design-system barrel
  [PASS] Component / export 'BackButton' is present in public design-system barrel
  [PASS] Component / export 'BottomNavItem' is present in public design-system barrel
  [PASS] Component / export 'JesFiLogo' is present in public design-system barrel
  [PASS] Component / export 'Wordmark' is present in public design-system barrel
  [PASS] Component / export 'BrandHeader' is present in public design-system barrel
  [PASS] Component / export 'ThemeProvider' is present in public design-system barrel
  [PASS] Component / export 'useTheme' is present in public design-system barrel
  [PASS] Component / export 'useThemeColors' is present in public design-system barrel

--- 9. TypeScript Compilation Verification ---
  [PASS] Design system compiles strictly with zero TypeScript errors

--- 10. Existing Codebase Compatibility ---
  [PASS] Existing App.js imports and syntax remain valid
  [PASS] Existing src/services/api.js remains intact

======================================================
TOTAL TESTS PASSED: 100
TOTAL TESTS FAILED: 0
ALL JESFI DESIGN SYSTEM FOUNDATION TESTS PASSED!
======================================================
```

---

## 9. Known Limitations & Unresolved Decisions

1. **Provisional Logo Asset**: A finalized, approved brand logo file has not yet been delivered by the design team. The `JesFiLogo` component is architected with an asset slot (`source?: ImageSourcePropType`) so the final image can be dropped in without refactoring consuming screens.
2. **Custom Brand Fonts**: In accordance with the requirement to avoid unnecessary external dependencies, native system fonts are utilized. Custom brand web-fonts (e.g. Poppins, Plus Jakarta Sans) can be integrated in future phases if desired.
3. **No Screen Logic Built**: In strict adherence to Stage 3.1 boundaries, no full screen workflows (Auth, Cart, Checkout, Tracking) were modified or built.

