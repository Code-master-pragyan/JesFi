# 09 — Android Release Guide

## 1. Android Application Identifiers & Versions

| App | Directory | Android Package | Current `version` | Current `versionCode` | EAS `projectId` |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **JesFi (Customer)** | `mobile-app/` | `com.jesfi.grocery` | `1.0.17` | `18` | `3ad9c18e-6a7c-4c92-b914-3dbdc3d795d9` |
| **JesFi Rider** | `rider-app/` | `com.jesfi.rider` | `1.0.5` | `6` | `4bd527dd-b6a0-4f7c-8b75-a18fc9adea7a` |
| **JesFi Shopkeeper** | `shopkeeper-app/` | `com.jesfi.shopkeeper` | `1.0.3` | `4` | `55e42204-a986-4900-9086-62cd97414af3` |

---

## 2. Expo & EAS Configuration

- **Expo SDK**: `~54.0.0` (`newArchEnabled: false` across all 3 apps).
- **EAS Profiles (`eas.json`)**:
  - `development`: Dev client APK (`internal`).
  - `preview`: Release-like APK (`internal`).
  - `production`: Android App Bundle (`.aab`), injects `EXPO_PUBLIC_API_URL=https://api.jesfi.in` and `EXPO_PUBLIC_SOCKET_URL=https://api.jesfi.in`.
- **Owner & Project ID Transfer**:
  - `rider-app/app.json` and `shopkeeper-app/app.json` currently specify `"owner": "pragyan007"`.
  - When transferring to a new Expo organization/account, update `owner` and `extra.eas.projectId` in `app.json` (or run `eas init` under the new account), and configure `GOOGLE_MAPS_ANDROID_API_KEY` in EAS Secrets for `mobile-app` and `rider-app` (`app.config.js` reads it at build time).

---

## 3. Local Android Build Instructions (`.aab` & `.apk`)

Before running local Gradle builds, ensure:
1. `android/local.properties` exists with `sdk.dir=<path-to-Android-SDK>`.
2. `google-services.json` is present in both the app root and `android/app/`.
3. `android/app/upload.keystore.properties` and the corresponding `.jks`/`.keystore` file are restored (see Section 6).
4. `GOOGLE_MAPS_ANDROID_API_KEY` is exported in your shell for `mobile-app` and `rider-app`.

```bash
# Build Production Release AAB (example: mobile-app)
cd mobile-app/android
./gradlew bundleRelease
# Output: android/app/build/outputs/bundle/release/app-release.aab

# Build Release APK (for direct device testing)
./gradlew assembleRelease
# Output: android/app/build/outputs/apk/release/app-release.apk
```

Or via EAS Cloud Build:
```bash
eas build --platform android --profile production
```

---

## 4. Version Code & Version Name Management

- **`mobile-app` & `rider-app`** (`appVersionSource: "local"`): Increment `expo.version` and `expo.android.versionCode` in `app.json`, **and** keep `android/app/build.gradle` `versionCode` / `versionName` synchronized before building.
- **`shopkeeper-app`** (`appVersionSource: "remote"` with `autoIncrement: true` on `production` in `eas.json`): EAS auto-increments remote `versionCode` on EAS builds; for local Gradle builds, increment `versionCode` and `versionName` in `android/app/build.gradle` and `app.json`.

---

## 5. Google Play Console Release Procedure

1. Build signed `app-release.aab` with an incremented `versionCode`.
2. Verify `.aab` is signed with the registered upload key (SHA-1 matches Play Console → *App integrity*).
3. Upload `.aab` in Google Play Console → *Production* (or *Internal testing* first) → *Create new release*.
4. **Rider App Compliance Note**: `rider-app` includes `ACCESS_BACKGROUND_LOCATION`. Keep `BackgroundLocationDisclosureModal.tsx` enabled on the main Deliveries screen (including empty state) so Play Store reviewers always see the Prominent Disclosure before the OS permission prompt.

---

## 6. Firebase Push Notifications & Signing Credential Restoration

- **FCM (`google-services.json`)**: All 3 apps use Firebase project `jesfi-17e2c` for FCM token generation via `expo-notifications`. Notification channels use `order_ring.wav` in `rider-app` and `shopkeeper-app`.
- **Restoring Signing Credentials (`upload.keystore.properties`)**:
  All 3 `android/app/build.gradle` files read `android/app/upload.keystore.properties` (git-ignored) or `MYAPP_UPLOAD_*` Gradle properties:
  ```properties
  MYAPP_UPLOAD_STORE_FILE=<keystore-filename.jks>
  MYAPP_UPLOAD_KEY_ALIAS=<key-alias>
  MYAPP_UPLOAD_STORE_PASSWORD=<store-password>
  MYAPP_UPLOAD_KEY_PASSWORD=<key-password>
  ```
  Place the `.jks`/`.keystore` file in `android/app/` (matching `MYAPP_UPLOAD_STORE_FILE`) and `upload.keystore.properties` in `android/app/`. *(Note: `shopkeeper-app/android/app/build.gradle` falls back to `debug.keystore` if `upload.keystore.properties` is missing — never upload a debug-signed AAB to Play Console.)*
