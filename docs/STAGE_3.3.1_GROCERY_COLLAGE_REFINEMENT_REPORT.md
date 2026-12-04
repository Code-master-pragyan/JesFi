# JesFi — Stage 3.3.1: 4-Row Moving Grocery Carousel & Frosted White Transition Report

**Milestone**: Stage 3.3.1 Horizontal Carousel Marquee & Reference Design Parity (Blinkit Spec)  
**Reference Analyzed**: Modern Quick-Commerce (Blinkit) Onboarding Visual Hierarchy  
**Date**: November 15, 2026  
**Status**: COMPLETED & VERIFIED  

---

## 1. Executive Summary

Based on direct visual reference analysis of the provided Blinkit reference screenshot (`media_1794766369501_8edb9690.jpg`), the upper grocery showcase on the JesFi Customer Welcome / Login screen was refined with:
1. **Pure White Cubes (`#FFFFFF`)**: Reverted cube background to pure white with soft elevation shadows, allowing all product photos (mustard oil, potato, rice, meat, dragon fruit, onion) to blend seamlessly without visible rectangular picture borders.
2. **Larger Cube Size & Spacing**: Increased cube size to `90 * scale` with `GAP = 14 * scale` and `ROW_GAP = 12 * scale`, filling ~3.75 cubes across the screen width exactly matching the reference.
3. **No Empty Top Forehead**: Positioned Row 1 immediately under the status bar with translucent status bar styling and absolute floating `Skip Login` glass pill, eliminating any awkward empty yellow forehead space.
4. **4 Continuous Moving Rows (Right-to-Left Infinite Loop)**: 4 staggered marquee rows moving smoothly right-to-left at independent linear speeds (22s–28s) using native driver (`useNativeDriver: true`) with reduced motion accessibility support.
5. **Upward Frosted White Glassmorphism Transition**: Over Row 4, a multi-stop upward gradient (`rgba(255, 255, 255, 0)` &rarr; `0.08` &rarr; `0.28` &rarr; `0.58` &rarr; `0.85` &rarr; `0.97` &rarr; `#FFFFFF`) gives the illusion that Row 4 is submerging smoothly beneath a frosted white glass layer that connects directly into the solid `#FFFFFF` bottom authentication section without any harsh card boundary or horizontal cut.
6. **Centered Brand Logo Badge Across Transition Line**: The JesFi logo badge sits centered with `marginTop: -32`, straddling the bottom edge of Row 4 where the frosted gradient becomes solid white, exactly matching the placement of the Blinkit logo badge.

---

## 2. Key Architectural & Visual Implementations

### A. 4 Continuous Moving Rows (Right to Left Marquee)
- **Row Structure**: 4 horizontal rows (`flexDirection: 'row'`).
- **Items Per Row**: 6 unique products duplicated across 3 cycles (18 items per row) for seamless infinite looping.
- **Animation Engine**: React Native `Animated.timing` with `Easing.linear` and `useNativeDriver: true` running on the native UI thread at 60fps.
- **Staggered Sequences & Speeds**:
  - **Row 1**: Onion &rarr; Mustard Oil &rarr; Rice &rarr; Dragon Fruit &rarr; Potato &rarr; Meat (24,000ms).
  - **Row 2**: Dragon Fruit &rarr; Potato &rarr; Meat &rarr; Onion &rarr; Mustard Oil &rarr; Rice (28,000ms).
  - **Row 3**: Rice &rarr; Onion &rarr; Potato &rarr; Mustard Oil &rarr; Meat &rarr; Dragon Fruit (22,000ms).
  - **Row 4**: Meat &rarr; Dragon Fruit &rarr; Mustard Oil &rarr; Potato &rarr; Rice &rarr; Onion (26,000ms).
- **Accessibility**: Automatically disables animations when `AccessibilityInfo.isReduceMotionEnabled()` is true.

### B. Cube Specifications
- **Background**: Pure white (`#FFFFFF`).
- **Size**: `90 * scale` width and height.
- **Corner Radius**: `24 * scale` smooth rounded corners.
- **Border**: Subtle border `rgba(0, 0, 0, 0.04)`.
- **Shadow**: `shadowColor: '#000000'`, `shadowOpacity: 0.07`, `shadowRadius: 5`, `elevation: 2`.
- **Spacing**: `GAP = 14 * scale` between cubes; `ROW_GAP = 12 * scale` between rows.

### C. Normalized Image Sizing (Equal Visual Presence)
- **Mustard Oil**: `width: '62%', height: '84%'` (upright bottle properly scaled to match circular items).
- **Rice**: `width: '78%', height: '78%'`.
- **Dragon Fruit**: `width: '76%', height: '76%'`.
- **Potato**: `width: '80%', height: '76%'`.
- **Meat**: `width: '80%', height: '76%'`.
- **Onion**: `width: '76%', height: '76%'`.
- All images use `resizeMode="contain"`.

### D. Upward Frosted White Glassmorphism Transition
- Row 4 enters the lower transition zone.
- A vertical `LinearGradient` spans the bottom 145px:
  - `rgba(255, 255, 255, 0)` (at top of Row 4) &rarr; `0.08` &rarr; `0.28` &rarr; `0.58` &rarr; `0.85` &rarr; `0.97` &rarr; `#FFFFFF` (at base of Row 4).
- The lower halves of Row 4's cubes dissolve smoothly into pure white.
- The bottom section connects directly with `backgroundColor: '#FFFFFF'` and `marginTop: -1`.
- The JesFi brand logo container overlaps the transition line (`marginTop: -32`), mirroring the Blinkit reference design.

---

## 3. Files Modified

1. **[mobile-app/src/features/auth/components/GroceryCollage.tsx](file:///c:/Users/ASUS/Downloads/JesFi-Android-Delivery-Updated/JesFi-Android-Delivery/mobile-app/src/features/auth/components/GroceryCollage.tsx)**:
   - Enlarged cube size to `90 * scale`, gap to `14 * scale`, row gap to `12 * scale`.
   - Reverted cube background to pure white `#FFFFFF`.
   - Multi-stop upward white gradient overlay (145px) over Row 4.
2. **[mobile-app/src/features/auth/WelcomeScreen.tsx](file:///c:/Users/ASUS/Downloads/JesFi-Android-Delivery-Updated/JesFi-Android-Delivery/mobile-app/src/features/auth/WelcomeScreen.tsx)**:
   - Eliminated top gap: Row 1 starts under translucent status bar.
   - Floating frosted `Skip Login` pill button.
   - Solid white bottom section with `marginTop: -1` and logo badge overlapping transition line (`marginTop: -32`).
   - Clean white phone input container with shadow and refined typography.

---

## 4. Verification Results

| Suite | Result |
|---|---|
| `npm --prefix mobile-app run typecheck` | **PASS (0 errors)** |
| `npm --prefix mobile-app run test:welcome-auth` | **23/23 PASS** |
| `npm --prefix mobile-app run test:splash` | **21/21 PASS** |
| `npm --prefix mobile-app run test:design-system` | **100/100 PASS** |
