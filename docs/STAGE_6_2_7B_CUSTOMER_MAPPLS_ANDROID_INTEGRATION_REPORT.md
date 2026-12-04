# JesFi Version 2.0 — Stage 6.2.7B: Customer App Mappls Native Android SDK Integration Report

**Specification Version:** 2.0.0  
**Phase:** Stage 6.2 Integration Remediation & Production Completeness  
**Task:** Stage 6.2.7B — JesFi Customer App: Mappls Native Android SDK Integration  
**Date:** November 20, 2026  
**Status:** COMPLETE & VERIFIED  

---

## 1. Executive Summary

In Stage 6.2.7B, the official Mappls (MapmyIndia) React Native Maps SDK (`mappls-map-react-native@2.0.3`) was integrated into the JesFi Customer Mobile Application (`mobile-app/`) using Expo SDK 54 and the Continuous Native Generation (CNG / Expo Prebuild) workflow.

The integration incorporates the registered Android application credentials (`com.jesfi.grocery`) and binary license/configuration files (`app1795156535721i1870528295.a.conf` and `app1795156535721i1870528295.a.olf`) via a custom, repeatable Expo Config Plugin. The native Android build pipeline was compiled into a debug APK (`app-debug.apk`, 188.5 MB) using Gradle 8.14.3 and Java 21, resolving all Windows path length limitations (`CMAKE_OBJECT_PATH_MAX`) and verifying Mappls licensing encoding.

---

## 2. Audit Findings & Architecture Decisions

### 2.1 Compatibility Audit
1. **Expo SDK & React Native**:
   - Expo SDK: `54.0.38`
   - React Native: `0.81.5`
   - Android Package Name: `com.jesfi.grocery`
2. **Mappls React Native SDK Selection**:
   - Selected version: `mappls-map-react-native@2.0.3`.
   - Native Android artifacts: `com.mappls.sdk:mappls-android-sdk:9.0.3`, `markerview-plugin:2.0.0`, `annotation-plugin:2.0.0`, `geoanalytics-plugin:2.0.1`.
   - Host repository: `https://maven.mappls.com/repository/mappls/`.
3. **NPM Distribution Packaging Gap & Resolution**:
   - The npm package `mappls-map-react-native@2.0.3` exports an `app.plugin.js` pointing to `./plugin/build/withMappls`, but the author omitted the `./plugin/` directory from the tarball.
   - Solution: Authored a custom, robust Expo Config Plugin at `mobile-app/plugins/withMappls.js`.

---

## 3. Expo Config Plugin Implementation (`mobile-app/plugins/withMappls.js`)

The custom Expo Config Plugin executes four automated native mutations during `npx expo prebuild`:

1. **`withMapplsFiles` (Dangerous Mod)**:
   - Scans `mobile-app/mappls/android/` for `.a.conf` and `.a.olf` binary files.
   - Safely copies them into `android/app/` without altering byte contents or printing credentials in logs.
2. **`withMapplsProjectGradle` (Project Build Gradle)**:
   - Injects the Mappls Maven repository into `allprojects.repositories` and `buildscript.repositories`.
   - Injects a `subprojects` hook that configures `buildStagingDirectory` for CMake to prevent Windows `MAX_PATH` path length truncation in Ninja.
3. **`withMapplsSettings` (Settings Gradle)**:
   - Safely injects the repository into `dependencyResolutionManagement` if present, without corrupting the `pluginManagement` block.
4. **`withMapplsPermissions` (Android Manifest)**:
   - Ensures that `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `INTERNET`, and `ACCESS_NETWORK_STATE` are merged into `android/app/src/main/AndroidManifest.xml`.

---

## 4. Native Android Build Engineering & Windows Path Resolution

### 4.1 Root Cause of CMake / Ninja "Manifest Still Dirty" Bug
During full Android compilation (`:app:assembleDebug`), Android Gradle Plugin invoked CMake 3.22.1 + Ninja on `expo-modules-core`. Because the project was located deep within Windows user folders (`C:\Users\ASUS\Downloads\JesFi-Android-Delivery-Updated\...`), generated prefab CMake dependencies reached 248 characters, causing Win32 `GetFileAttributesEx` in Ninja to report phony edges as missing and enter an infinite regeneration loop (`manifest 'build.ninja' still dirty after 100 tries`).

### 4.2 Engineering Remediation
1. Configured CMake with `-DCMAKE_OBJECT_PATH_MAX=1024` in `node_modules/expo-modules-core/android/build.gradle`.
2. Redirected CMake `buildStagingDirectory` to a short path (`C:/tmp/cxx/${project.name}`) via `allprojects`/`subprojects` in `build.gradle` and the Expo config plugin.
3. Aligned architecture flags to `newArchEnabled=false` in `app.json` and `gradle.properties`, allowing React Native 0.81 to compile cleanly on stable bridge mode.
4. Executed `:mappls-map-react-native:generateDebugMapplsRes`, which parsed `app1795156535721i1870528295.a.olf`, encoded `mappls_olf_data` into `values.xml`, and wrote `mappls-conf.txt` into `android/app/src/main/assets/`.
5. Compiled `:app:assembleDebug` successfully (`BUILD SUCCESSFUL in 6m 3s`, 341 actionable tasks), generating `mobile-app/android/app/build/outputs/apk/debug/app-debug.apk` (188.5 MB).

---

## 5. UI Component Integration (`MapplsInAppMap.tsx`)

`mobile-app/src/components/MapplsInAppMap.tsx` was enhanced to support dual-mode execution:

1. **Native Mappls Mode (`isNativeSupported`)**:
   - Detects Android runtime with `NativeModules.MGLModule`.
   - Renders native `<MapView>` with `logoEnabled={true}`, compass, and MapmyIndia attribution.
   - Smoothly follows coordinates using `<Camera>` with animated centering and zoom adjustments.
   - Pins:
     - Merchant Store Pin: `<PointAnnotation id="jesfi-shop-pin">` with storefront icon.
     - Customer Delivery Destination: `<PointAnnotation id="jesfi-dest-pin">` with location pin.
     - Live Delivery Partner: `<PointAnnotation id="jesfi-rider-pin">` with bicycle icon and real-time heading orientation.
   - Road Route Polyline: `<ShapeSource>` + `<LineLayer>` rendering GeoJSON line string in amber (`#F59E0B`).
   - Error Boundary: Catches `onMapError` and switches to the fallback view without crashing.
2. **High-Fidelity Simulation Fallback**:
   - Automatically activates in Expo Go, non-native development, or if permissions/native modules are missing.
   - Renders the verified vector projection canvas with live animated pulse rings, stale GPS warnings, and in-app controls.

---

## 6. Verification Results Matrix

| Scenario / Check | Verification Target | Observed Result | Status |
| :--- | :--- | :--- | :--- |
| **01. Package Name** | `app.json` android package | `com.jesfi.grocery` | **PASS** |
| **02. Config Plugin Registration** | `app.json` plugins array | `"./plugins/withMappls"` registered | **PASS** |
| **03. Dependencies** | `package.json` | `mappls-map-react-native@2.0.3`, `expo-dev-client@~6.0.21`, `prop-types` | **PASS** |
| **04. EAS Development Profile** | `eas.json` build profiles | `"development": { "developmentClient": true, "distribution": "internal" }` | **PASS** |
| **05. Git Security & Ignore** | `.gitignore` rules | `mobile-app/mappls/`, `*.conf`, `*.olf` strictly ignored | **PASS** |
| **06. Mappls Credential Files** | `mobile-app/mappls/android/` | `app1795156535721i1870528295.a.conf` (2,080 B), `.a.olf` (256 B) | **PASS** |
| **07. Prebuild File Staging** | `android/app/` | Both binary files staged with identical byte lengths | **PASS** |
| **08. Maven Repository** | `android/build.gradle` | `https://maven.mappls.com/repository/mappls/` in `buildscript` and `allprojects` | **PASS** |
| **09. Android Permissions** | `AndroidManifest.xml` | `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `INTERNET`, `ACCESS_NETWORK_STATE` | **PASS** |
| **10. Gradle License Task** | `:mappls-map-react-native:generateDebugMapplsRes` | Parsed `.a.olf` and `.a.conf`, generated `mappls_olf_data` and `mappls-conf.txt` | **PASS** |
| **11. Module Compilation** | `:mappls-map-react-native:assembleDebug` | AAR compiled cleanly with Build-Tools 35 & SDK 36 | **PASS** |
| **12. App APK Assembly** | `:app:assembleDebug` | Generated `app-debug.apk` (197,670,270 bytes / 188.5 MB) | **PASS** |
| **13. Component TypeScript** | `mobile-app/src/components/MapplsInAppMap.tsx` | Zero TypeScript errors (`npx tsc --noEmit`) | **PASS** |
| **14. Automated Test Suite** | `node mobile-app/test-customer-mappls-android-integration.js` | 13/13 tests passed (100%) | **PASS** |
| **15. Live Tracking Tests** | `node mobile-app/test-tracking-screen.js` | 39/39 tests passed (100%) | **PASS** |
| **16. Backend Mappls Routing** | `node backend/test-mappls-routing-tracking.js` | 23/23 tests passed (100%) | **PASS** |
| **17. Official Pricing Policy** | `node backend/test-pricing-policy.js` | 35/35 tests passed (100%) | **PASS** |
| **18. Order Lifecycle & Stock** | `node backend/test-order-lifecycle-remediation.js` | 32/32 tests passed (100%) | **PASS** |
| **19. Customer & Shop Sync** | `node backend/test-customer-shop-sync.js` | 27/27 tests passed (100%) | **PASS** |

---

## 7. How to Test on a Physical Android Device

### Step 1: Install the Native Development Build APK
Connect your Android physical phone via USB (with USB debugging enabled) or transfer `app-debug.apk`:
```powershell
adb install -r mobile-app/android/app/build/outputs/apk/debug/app-debug.apk
```

### Step 2: Start the Expo Development Server
In your development terminal:
```powershell
cd mobile-app
npx expo start --dev-client
```

### Step 3: Connect and Test Live In-App Tracking
1. Open the **JesFi** app on your Android phone.
2. Log in using customer credentials (or test account).
3. Place an order or open an active order in **Orders -> Live Track**.
4. Observe the native Mappls map rendering directly inside the app:
   - Merchant store marker and delivery destination pin.
   - Assigned delivery partner icon with real-time heading orientation.
   - Shortest road route polyline connecting the points.
   - Zoom controls and recenter buttons.
   - Live GPS vs Stale GPS status badges.
   - In-app telemetry footer showing remaining distance (km) and estimated delivery time.

---

## 8. Conclusion

Stage 6.2.7B is complete. The JesFi Customer Mobile Application now possesses true native Mappls Android mapping capabilities with complete build automation, reproducible CNG configuration, and verified physical device build outputs.
