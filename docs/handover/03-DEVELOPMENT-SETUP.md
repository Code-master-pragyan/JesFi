# 03 — Development Setup

## 1. Required Software & Versions

| Tool | Requirement | Used By |
| :--- | :--- | :--- |
| **Node.js** | `>= 20` (`package.json` `engines.node`) | All apps & backend |
| **npm** | Bundled with Node 20+ (uses `package-lock.json`) | All apps & backend |
| **Git** | Latest stable | Source control |
| **MongoDB** | MongoDB Atlas (recommended for replica-set transactions) or local MongoDB with replica set | `backend` |
| **Java JDK** | JDK 17 (recommended for Expo SDK 54 / Gradle) | Android local builds |
| **Android Studio / SDK** | Android SDK + Platform Tools (`adb`) + Build Tools | Android local builds & emulator |
| **Expo CLI / EAS CLI** | `npx expo` (local) / `npm install -g eas-cli` | Mobile apps & cloud builds |

---

## 2. Installation Commands

Run `npm install` in each component directory:

```bash
# Backend
cd backend && npm install

# Admin & Manager Dashboard
cd admin-dashboard && npm install

# Mobile Apps (Expo SDK ~54.0.0)
cd mobile-app && npm install
cd rider-app && npm install
cd shopkeeper-app && npm install
```

*(Note: `jesfi-web/` is pure static HTML/CSS and requires no `npm install`.)*

---

## 3. Environment Variables

### Backend (`backend/.env` — template: `backend/.env.example`)
| Variable | Purpose |
| :--- | :--- |
| `NODE_ENV` | `development`, `test`, or `production` |
| `PORT` | HTTP/Socket.IO port (default `5000`, binds `0.0.0.0`) |
| `MONGODB_URI` | MongoDB connection string (Atlas SRV in production) |
| `JWT_SECRET` | Random secret (`>= 32` chars) for JWT signing |
| `JWT_EXPIRES_IN` | Optional JWT expiry override |
| `CLIENT_ORIGIN` | Comma-separated allowed CORS origins in production |
| `DISTRICT_NAME` / `STATE_NAME` | Canonical operating district (`Darrang`, `Assam`) |
| `GOOGLE_ROUTES_API_KEY` | Server-side Google Routes API v2 key for road distance & polylines |
| `GOOGLE_ROUTES_DAILY_CAP` | Daily Google Routes API call cap (default `2000`) |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Media upload for shopping slips, shops, products, showcase |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Razorpay UPI orders, QR codes, and webhook HMAC verification |
| `BREVO_API_KEY`, `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_FROM_ADDRESS` | Transactional email APIs for OTPs and password resets |
| `EMAIL_SMTP_HOST`, `EMAIL_SMTP_PORT`, `EMAIL_SMTP_SECURE`, `EMAIL_USER`, `EMAIL_PASS` (or `SMTP_*`) | Fallback SMTP email configuration |
| `WHATSAPP_AUTH_ENABLED` | `true` / `false` feature flag for WhatsApp OTP login |
| `REVIEWER_TEST_EMAIL`, `REVIEWER_TEST_PHONE`, `REVIEWER_TEST_OTP` | Optional Play Store reviewer bypass account |
| `EXPO_ACCESS_TOKEN` | Optional Expo push access token |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Web Push VAPID keys for Shop Manager browser alerts |
| `ADVANCED_SEARCH_V2_ENABLED` | `true` / `false` (default `false`) for Search V2 engine |
| `RATE_LIMIT_MAX`, `OTP_HOURLY_LIMIT`, `MAX_CONCURRENT_SLIP_UPLOADS` | Rate & concurrency tuning |
| `MONGO_MAX_POOL_SIZE`, `MONGO_MIN_POOL_SIZE` | Mongoose connection pool tuning (default `20` / `2`) |
| `SUPER_ADMIN_NAME`, `SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_PASSWORD` | Initial seed / `create:super-admin` script |
| `RIDER_NAME`, `RIDER_EMAIL`, `RIDER_PASSWORD` | Initial sample rider seed (`npm run seed`) |

### Admin Dashboard (`admin-dashboard/.env` — template: `admin-dashboard/.env.example`)
| Variable | Purpose |
| :--- | :--- |
| `VITE_API_URL` | Backend REST base URL (e.g. `http://localhost:5000/api`) |
| `VITE_SOCKET_URL` | Backend Socket.IO URL (e.g. `http://localhost:5000`) |
| `VITE_GOOGLE_MAPS_API_KEY` | Google Maps JS API key for `ShopLocationPickerMap` |

### Mobile Apps (`mobile-app`, `rider-app`, `shopkeeper-app`)
| Variable | Apps | Purpose |
| :--- | :--- | :--- |
| `EXPO_PUBLIC_API_URL` | All 3 | Override API base URL (production `eas.json` sets `https://api.jesfi.in`) |
| `EXPO_PUBLIC_SOCKET_URL` | All 3 | Override Socket.IO URL (production `eas.json` sets `https://api.jesfi.in`) |
| `EXPO_PUBLIC_ENABLE_WHATSAPP_AUTH` | `mobile-app` | Enable WhatsApp OTP primary UI |
| `EXPO_PUBLIC_SUPPORT_EMAIL`, `EXPO_PUBLIC_SUPPORT_PHONE` | `mobile-app` | Customer support contact overrides |
| `GOOGLE_MAPS_ANDROID_API_KEY`, `GOOGLE_MAPS_IOS_API_KEY` | `mobile-app`, `rider-app` | Read by `app.config.js` during Expo prebuild / EAS build |

---

## 4. Local Development Instructions

1. **Start Backend**:
   ```bash
   cd backend
   npm run dev
   # Optional: seed initial data (refuses default ChangeMe passwords)
   npm run seed
   ```
2. **Start Admin Dashboard**:
   ```bash
   cd admin-dashboard
   npm run dev
   ```
   Locally, both portals are accessible on `http://localhost:5173/admin` and `http://localhost:5173/shop`.
3. **Start Mobile Apps**:
   ```bash
   cd mobile-app   # or rider-app / shopkeeper-app
   npx expo start
   ```
   - On Windows, `backend/scripts/setup-dev-network.ps1` (`npm run network:setup`) configures ADB reverse / firewall rules for physical devices over USB/LAN.
   - `mobile-app` and `rider-app` `networkConfig.ts` support `lan`, `adb` (`127.0.0.1:5000`), `emulator` (`10.0.2.2:5000`), `manual`, and `production` modes.

---

## 5. Android SDK, Java & Gradle Requirements

- **Local `android/local.properties`**: Each app's `android/` folder expects `sdk.dir=<path-to-Android-Sdk>` (git-ignored; created automatically by Android Studio or manually).
- **New Architecture**: Disabled (`newArchEnabled=false`) in `app.json` and `android/gradle.properties` across all 3 apps.
- **Google Services**: `google-services.json` must exist in each app's root and `android/app/` for Firebase/FCM push notifications and Gradle builds.

---

## 6. Testing Commands

### Backend (`backend/`)
```bash
npm run check                  # Local environment sanity check
npm run test:models            # Mongoose schema & index tests
npm run test:auth              # Auth, OTP, RBAC tests
npm run test:orders            # Order creation & lifecycle tests
npm run test:pricing           # Delivery fee calculation tests
npm run test:lifecycle         # Full order lifecycle remediation tests
npm run test:socket            # Socket.IO room & event tests
npm run test:admin             # Super admin & manager operations tests
npm run test:uploads           # Cloudinary upload validation tests
npm run test:discovery         # Shops, towns, and product discovery tests
```

### Mobile & Dashboard
```bash
# mobile-app
cd mobile-app && npm run typecheck && node test-customer-journeys.js

# rider-app
cd rider-app && npm run typecheck && npm test

# shopkeeper-app
cd shopkeeper-app && npm run typecheck && node test-shopkeeper-contract.js

# admin-dashboard
cd admin-dashboard && node test-admin-foundation.js
```
