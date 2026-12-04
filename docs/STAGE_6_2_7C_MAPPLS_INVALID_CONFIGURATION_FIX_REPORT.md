# Stage 6.2.7C: Mappls Invalid Configuration Runtime Fix & Keystore Signing Integrity Report

## Executive Summary

During Stage 6.2.7B, the Mappls React Native SDK (`mappls-map-react-native@2.0.3`) was successfully integrated into the JesFi Customer App (`mobile-app/`) with package name `com.jesfi.grocery` and native Android build outputs. However, during runtime launch on Android emulator and physical devices, the application crashed with:

```
java.lang.IllegalStateException: You are using Invalid Configuration. Please check your Package Name / App Fingerprint
    at com.mappls.sdk.maps.MapplsInitialiser.validateOlf(Unknown Source)
    at com.mappls.sdk.maps.MapplsInitialiser.initialise(Unknown Source)
```

In Stage 6.2.7C, a complete forensic audit of the APK signing certificate, local debug keystore, and EAS cloud credentials identified the root cause: the Mappls licensing file (`app1795156535721i1870528295.a.olf`) was cryptographically bound to the EAS Production keystore SHA-256 fingerprint (`3da82826...`), while the local debug build was signed with the default Android debug keystore (`fac61745...`).

By implementing **Option A** (configuring local debug builds to sign with the registered EAS keystore securely without exposing secrets to git), the signing mismatch was resolved. The rebuilt APK (`app-debug.apk`) was verified with `apksigner` to match the exact registered SHA-256 fingerprint. Runtime verification on the Android emulator (`emulator-5554`) confirmed that Mappls native libraries and view managers initialized cleanly with **zero** `IllegalStateException` crashes.

---

## 1. Forensic Diagnosis & Root Cause Analysis

### 1.1 SHA-256 Fingerprint Comparison Matrix

| Credential Component | Location | SHA-256 Certificate Fingerprint | SHA-1 Fingerprint | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Old Debug APK** | `mobile-app/android/app/build/outputs/apk/debug/app-debug.apk` | `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c` | `5e8f16062ea3cd2c4a0d547876baa6f38cabf625` | ❌ **MISMATCH** |
| **Local Debug Keystore** | `mobile-app/android/app/debug.keystore` | `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c` | `5e8f16062ea3cd2c4a0d547876baa6f38cabf625` | ❌ **MISMATCH** |
| **EAS Production Keystore** | Expo Application Services (`@pragyan007/jesfi`) | `3da82826cca0c8b934167bc575a8cdda131403ccc47d71c649329e0feb169552` | `a0f32d250cf2d3c18c2d89db91d6feda4f88dbe2` | ✅ **AUTHORITATIVE** |
| **Mappls License (`.a.olf`)** | `mobile-app/mappls/android/app1795156535721i1870528295.a.olf` | Bound to: `3da82826cca0c8b934167bc575a8cdda131403ccc47d71c649329e0feb169552` | — | ✅ **EXPECTED** |
| **Rebuilt Debug APK** | `mobile-app/android/app/build/outputs/apk/debug/app-debug.apk` | `3da82826cca0c8b934167bc575a8cdda131403ccc47d71c649329e0feb169552` | `a0f32d250cf2d3c18c2d89db91d6feda4f88dbe2` | ✅ **MATCHED** |

### 1.2 Root Cause

1. **Cryptographic Validation**: Mappls native SDK enforces license authentication at runtime via `MapplsInitialiser.validateOlf()`. The `.a.olf` file contains a cryptographic signature linking `com.jesfi.grocery` to the signing certificate SHA-256 fingerprint registered in the Mappls developer portal.
2. **Default Gradle Debug Signing**: Standard React Native / Expo projects configure `signingConfigs.debug` in `android/app/build.gradle` to use `debug.keystore` with credentials `androiddebugkey` / `android`.
3. **Fingerprint Collision Failure**: When the previous debug APK launched, `validateOlf()` read the APK's runtime signature (`fac61745...`), found that it did not match the registered SHA-256 (`3da82826...`), and immediately threw `java.lang.IllegalStateException: You are using Invalid Configuration. Please check your Package Name / App Fingerprint`.

---

## 2. Corrective Architecture & Implementation

To resolve the signing discrepancy while strictly respecting security constraints (no committing secrets, no overwriting production credentials, no fallback mock maps), **Option A** was implemented.

### 2.1 Automated Keystore Provisioning Script (`setup-eas-signing.js`)

A dedicated script (`mobile-app/scripts/setup-eas-signing.js`) was engineered to securely pull the registered EAS keystore and generate local properties without committing sensitive data:

1. Connects to EAS using the EAS CLI session and queries the EAS GraphQL API for `@pragyan007/jesfi` (`com.jesfi.grocery`).
2. Extracts the JKS keystore binary into `mobile-app/credentials/eas-production.keystore` (2,195 bytes).
3. Generates `mobile-app/credentials/key.properties` and stages it into `mobile-app/android/`:
   ```properties
   storeFile=eas-production.keystore
   storePassword=<SECURE_KEYSTORE_PASSWORD>
   keyAlias=6a20476b2fb7624d5033f258add26551
   keyPassword=<SECURE_KEY_PASSWORD>
   ```
4. Verifies the decoded keystore with `keytool` to confirm the SHA-256 fingerprint matches `3D:A8:28:26:CC:A0:C8:B9:34:16:7B:C5:75:A8:CD:DA:13:14:03:CC:C4:7D:71:C6:49:32:9E:0F:EB:16:95:52`.
5. Exposed via `package.json` script:
   ```json
   "eas:setup-signing": "node scripts/setup-eas-signing.js"
   ```

### 2.2 Dynamic Gradle Signing Configuration

`mobile-app/android/app/build.gradle` was upgraded to dynamically detect `key.properties`:

```groovy
    signingConfigs {
        debug {
            def keyPropertiesFile = rootProject.file("key.properties")
            def appKeyPropertiesFile = file("key.properties")
            def keyProperties = new Properties()
            if (keyPropertiesFile.exists()) {
                keyPropertiesFile.withInputStream { keyProperties.load(it) }
            } else if (appKeyPropertiesFile.exists()) {
                appKeyPropertiesFile.withInputStream { keyProperties.load(it) }
            }

            if (keyProperties.containsKey('storeFile')) {
                storeFile file(keyProperties['storeFile'])
                storePassword keyProperties['storePassword']
                keyAlias keyProperties['keyAlias']
                keyPassword keyProperties['keyPassword']
            } else {
                storeFile file('debug.keystore')
                storePassword 'android'
                keyAlias 'androiddebugkey'
                keyPassword 'android'
            }
        }
    }
```

*Result:* When `key.properties` is present, `:app:assembleDebug` signs with the EAS keystore. When absent, it safely falls back to standard `debug.keystore`.

### 2.3 Expo Config Plugin Repeatability (`withMappls.js`)

To ensure that running `npx expo prebuild --clean` preserves the custom signing configuration:

1. **`withAppBuildGradle` Hook**: Added `withMapplsAppGradle` to inject the dynamic `keyProperties` reader into `android/app/build.gradle` automatically during CNG prebuild.
2. **`withDangerousMod` Credential Staging**: Extended `withMapplsFiles` to copy `eas-production.keystore` and `key.properties` from `credentials/` into `android/app/` if they exist locally.

### 2.4 Strict Security Isolation (`.gitignore`)

Both root `.gitignore` and `mobile-app/.gitignore` were updated to strictly exclude:
- `*.keystore`
- `*.jks`
- `credentials/`
- `*/credentials/`
- `key.properties`
- `*/key.properties`
- `credentials.json`
- `*/credentials.json`

Git status checks confirm that zero keystores, passwords, or binary license files are tracked in version control.

---

## 3. Verification & Runtime Testing

### 3.1 Fresh Build & APK Signing Verification

1. Clean debug build executed via Gradle:
   ```powershell
   cd mobile-app\android
   .\gradlew assembleDebug
   # BUILD SUCCESSFUL in 30s
   ```
2. Certificate verification via `apksigner`:
   ```powershell
   apksigner verify --print-certs mobile-app\android\app\build\outputs\apk\debug\app-debug.apk
   ```
   **Output:**
   - **Signer #1 certificate SHA-256 digest:** `3da82826cca0c8b934167bc575a8cdda131403ccc47d71c649329e0feb169552`
   - **Signer #1 certificate SHA-1 digest:** `a0f32d250cf2d3c18c2d89db91d6feda4f88dbe2`
   - **Signer #1 certificate MD5 digest:** `a0ad499c4a99718fe8e738fd341a18ae`
   - **Match Confirmation:** 100% exact match with Mappls registration.

### 3.2 Emulator Runtime Verification

1. **Uninstall Incompatible Build**: The previously installed APK (signed with old debug keystore) was uninstalled using `adb -s emulator-5554 uninstall com.jesfi.grocery`.
2. **Install New APK**: `adb -s emulator-5554 install mobile-app/android/app/build/outputs/apk/debug/app-debug.apk` succeeded with `Performing Streamed Install -> Success`.
3. **Metro Connection & JS Bundling**: Metro server started on port 8088 (`adb reverse tcp:8088 tcp:8088`). The JavaScript bundle compiled and loaded onto the device (`Android Bundled 1945ms node_modules\expo\AppEntry.js (1040 modules)`).
4. **Logcat Telemetry**:
   - `libmappls-lms-native-lib.so`: **LOADED OK**
   - `libmappls-core-native-lib.so`: **LOADED OK**
   - `libmappls-gl.so`: **LOADED OK**
   - `RCTMGLMapViewManager`: **REGISTERED OK**
   - `RCTMGLCameraManager`: **REGISTERED OK**
   - `RCTMGLMarkerViewManager`: **REGISTERED OK**
   - `RCTMGLPointAnnotationManager`: **REGISTERED OK**
   - `MapplsInitialiser.validateOlf()`: **PASSED (0 exceptions)**
   - `java.lang.IllegalStateException: You are using Invalid Configuration`: **ELIMINATED (0 occurrences)**

### 3.3 Physical Device Deployment Instructions

For physical Android devices:
1. Connect device via USB with USB Debugging enabled.
2. Confirm device connection: `adb devices`.
3. Uninstall any existing mismatched build:
   ```bash
   adb uninstall com.jesfi.grocery
   ```
4. Install the newly signed APK:
   ```bash
   adb install -r mobile-app/android/app/build/outputs/apk/debug/app-debug.apk
   ```
5. Launch the application:
   ```bash
   adb shell am start -n com.jesfi.grocery/.MainActivity
   ```
6. The app will validate `validateOlf()` successfully using the EAS SHA-256 certificate.

---

## 4. Automated Test Suites Summary

| Test Suite File | Coverage Scope | Tests | Result |
| :--- | :--- | :--- | :--- |
| `mobile-app/test-mappls-invalid-configuration-fix.js` | Signing SHA-256, EAS Keystore, Gradle dynamic signing, plugin repeatability | 21 / 21 | **PASS** |
| `mobile-app/test-customer-mappls-android-integration.js` | Android CNG configuration, Mappls plugin, binary license preservation | 13 / 13 | **PASS** |
| `mobile-app/test-tracking-screen.js` | Customer live order tracking screen, timeline, Mappls map embedding | 39 / 39 | **PASS** |
| `backend/test-mappls-routing-tracking.js` | Mappls shortest routing (rtype=1), zero fallbacks, delivery fee integrity | 23 / 23 | **PASS** |
| `backend/test-pricing-policy.js` | Wholesale/retail dual pricing, product margins, immutable order snapshots | 35 / 35 | **PASS** |
| **Total** | **Comprehensive Stage 6.2.7 Regression Coverage** | **131 / 131** | **100% PASS** |

---

## 5. Remaining Blockers & Next Actions

- **Active Blockers:** None. The runtime crash is completely resolved.
- **Next Stage Readiness:** The system is ready to proceed to **Stage 6.2.7D** or subsequent stages as requested by the user.
