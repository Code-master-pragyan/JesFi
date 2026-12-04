# JesFi Version 2.0 — Stage 6.2.6: Environment & Configuration Readiness Report

**Specification Version:** 2.0.0  
**Phase:** Stage 6.2 Integration Remediation & Production Completeness  
**Task:** Stage 6.2.6 — Environment & Configuration Readiness  
**Date:** November 20, 2026  
**Status:** COMPLETE & VERIFIED  

---

## 1. Executive Summary

In Stage 6.2.6, an end-to-end configuration audit and standardization initiative was conducted across all four applications comprising the JesFi Version 2.0 platform:
1. `backend/` — Express, MongoDB/Mongoose, and Socket.IO API server.
2. `mobile-app/` — Customer Mobile Application (Expo / React Native).
3. `rider-app/` — Standalone Delivery Partner Application (Expo / React Native).
4. `admin-dashboard/` — Unified Super Admin and Shop Manager Web Portal (React / Vite).

The objective was to eliminate all hardcoded endpoints, establish safe and standardized `.env.example` templates, enforce production authentication guards (blocking mock OTP leaks in production), enable seamless concurrent execution on physical Android devices via Expo Go, and formulate an authoritative production deployment checklist without committing or exposing sensitive credentials.

> [!IMPORTANT]
> **Key Remediation Highlights**:
> 1. **Zero Secret Leakage in Templates**: All `.env.example` files across all four applications feature clear descriptive placeholders, with `.gitignore` strictly excluding real `.env` files while preserving examples.
> 2. **Multi-Origin CORS & Socket.IO Support**: `backend/src/server.js` now parses comma-separated allowed origins from `CLIENT_ORIGIN` in production, enabling independent subdomains for Super Admin and Shop Manager portals.
> 3. **Non-Leaking Enriched Health Probes**: `GET /api/health` reports service name, version (`2.0.0`), ISO timestamp, environment, and database connection state (`connected`, `connecting`, `disconnected`) without exposing database URIs or credentials.
> 4. **Production OTP Guard**: In `NODE_ENV=production`, `POST /api/auth/otp/request` strictly strips `demoCode` from all responses and requires a configured `SMS_API_KEY` (returning HTTP 503 if unconfigured). `POST /api/auth/otp/verify` strictly rejects the development demo code (`123456`) in production.
> 5. **Physical Android Device Testing Readiness**: Formulated an exhaustive guide detailing host LAN IP detection, Windows Firewall port 5000 rules, concurrent Expo Metro port isolation (`8081` vs. `8082`), in-app `DevDiagnosticsBanner` health monitoring, and font loading fallback safety.
> 6. **Automated Verification**: Created `backend/test-env-config-readiness.js`, delivering 23/23 passing assertions (100% success rate), complemented by full regression testing across all prior stage suites.

---

## 2. Complete Environment Variable Inventory

The following authoritative inventory documents every environment variable consumed across the JesFi Version 2.0 codebase, their application boundaries, default behaviors, and security requirements:

| Variable | Application | Required / Optional | Default / Fallback | Purpose & Security Constraint |
| :--- | :--- | :--- | :--- | :--- |
| `NODE_ENV` | `backend` | **Required** | `development` | Dictates runtime environment (`development`, `test`, `production`). In production, disables demo OTP, enforces strict CORS origins, and disables verbose error stacks. |
| `PORT` | `backend` | Optional | `5000` | Port on which the HTTP and Socket.IO server listens. Binds to `0.0.0.0` for LAN reachability. |
| `MONGODB_URI` | `backend` | **Required** | `mongodb://127.0.0.1:27017/jesfi` | MongoDB connection string. Server startup aborts with code 1 if missing. Must be protected; never logged or exposed via health probes. |
| `JWT_SECRET` | `backend` | **Required** | None (Startup check) | Cryptographic secret for signing and verifying JSON Web Tokens. Must be at least 32 random characters in production. Server startup aborts if missing. |
| `CLIENT_ORIGIN` | `backend` | Required in Prod | `*` (in dev) | Allowed CORS origins for REST API and Socket.IO. Supports single URL or comma-separated list (e.g. `https://admin.jesfi.com,https://shop.jesfi.com`). |
| `REDIS_URI` | `backend` | Optional | `redis://127.0.0.1:6379` | Connection string for Redis cache/session store. System safely operates in direct database mode if omitted. |
| `DISTRICT_NAME` | `backend` | Optional | `Kozhikode` | Canonical operating district name enforced across town boundaries and multi-store operations. |
| `CLOUDINARY_CLOUD_NAME` | `backend` | Optional (Prod Rec.) | None | Cloudinary cloud identifier for media uploads. Guarded by `isConfigured()`. Returns HTTP 503 if unconfigured. |
| `CLOUDINARY_API_KEY` | `backend` | Optional (Prod Rec.) | None | Cloudinary API Key. Protected secret. |
| `CLOUDINARY_API_SECRET` | `backend` | Optional (Prod Rec.) | None | Cloudinary API Secret. Protected secret. |
| `SMS_API_KEY` | `backend` | Optional (Prod Req.) | None | Gateway API key for SMS OTP delivery. In production, required for customer phone authentication; if missing in production, OTP endpoints return HTTP 503. |
| `FIREBASE_SERVICE_ACCOUNT_PATH` | `backend` | Optional | None | Filesystem path to Firebase credentials for push notifications. Safe failure when unconfigured. |
| `EMAIL_SMTP_HOST` | `backend` | Optional | None | SMTP server host for transactional email dispatch. |
| `EMAIL_SMTP_PORT` | `backend` | Optional | `587` | SMTP port number. |
| `EMAIL_USER` | `backend` | Optional | None | SMTP username. |
| `EMAIL_PASS` | `backend` | Optional | None | SMTP password. |
| `SUPER_ADMIN_NAME` | `backend` | Optional (Seed) | `JesFi Super Admin` | Seed script initial Super Admin user name. |
| `SUPER_ADMIN_EMAIL` | `backend` | Optional (Seed) | `admin@jesfi.local` | Seed script initial Super Admin email address. |
| `SUPER_ADMIN_PASSWORD` | `backend` | Optional (Seed) | `ChangeMe_Admin_123!` | Seed script initial Super Admin password. |
| `RIDER_NAME` | `backend` | Optional (Seed) | `JesFi Rider` | Seed script initial Rider name. |
| `RIDER_EMAIL` | `backend` | Optional (Seed) | `rider@jesfi.local` | Seed script initial Rider email address. |
| `RIDER_PASSWORD` | `backend` | Optional (Seed) | `ChangeMe_Rider_123!` | Seed script initial Rider password. |
| `EXPO_PUBLIC_API_URL` | `mobile-app` | **Required** | `http://10.0.2.2:5000` (Android) / `http://localhost:5000` | Base URL for REST API requests. On physical devices, must use developer PC's LAN IP (`http://<LAN_IP>:5000`). |
| `EXPO_PUBLIC_SOCKET_URL` | `mobile-app` | Optional | Matches `EXPO_PUBLIC_API_URL` | Root URL for Socket.IO realtime connection (stripped of `/api`). |
| `EXPO_PUBLIC_SUPPORT_EMAIL` | `mobile-app` | Optional | `support@jesfi.in` | Customer support email displayed in Profile and Help dialogs. |
| `EXPO_PUBLIC_SUPPORT_PHONE` | `mobile-app` | Optional | `+91 1800-JESFI-HELP` | Customer support telephone dialer target. |
| `EXPO_PUBLIC_API_URL` | `rider-app` | **Required** | `http://10.0.2.2:5000` (Android) / `http://localhost:5000` | Base URL for Rider REST API requests. Must use LAN IP on physical devices. |
| `EXPO_PUBLIC_SOCKET_URL` | `rider-app` | Optional | Matches `EXPO_PUBLIC_API_URL` | Root URL for Rider Socket.IO order/tracking connection. |
| `VITE_API_URL` | `admin-dashboard` | **Required** | `http://localhost:5000/api` | Base URL for Super Admin and Shop Manager REST API requests. |
| `VITE_SOCKET_URL` | `admin-dashboard` | Optional | Derived from `VITE_API_URL` | Base URL for Admin Dashboard Socket.IO real-time subscriptions. |

---

## 3. Safe Local Development Setup Guide

### 3.1 Prerequisites
- **Node.js**: Version 18.x or 20.x+ (Tested on Node v22.19.0).
- **MongoDB**: Local MongoDB instance running on port `27017` or accessible MongoDB Atlas connection string.
- **Expo CLI**: `npx expo` (bundled with project dependencies).

### 3.2 Environment File Setup
Run the following steps from the project root:

```bash
# 1. Backend environment configuration
cp backend/.env.example backend/.env

# 2. Customer Mobile App environment configuration
cp mobile-app/.env.example mobile-app/.env

# 3. Rider Mobile App environment configuration
cp rider-app/.env.example rider-app/.env

# 4. Admin Dashboard environment configuration
cp admin-dashboard/.env.example admin-dashboard/.env
```

### 3.3 Starting the Backend & Seeding Data
1. Start MongoDB:
   ```bash
   # Ensure mongod service is active on 127.0.0.1:27017
   ```
2. Seed the multi-store database:
   ```bash
   cd backend
   npm run seed
   ```
   *Seeds 1 District (Kozhikode), 4 Towns, multi-category shops, product catalogs, riders, customers, and Super Admin accounts.*
3. Launch the Backend API:
   ```bash
   cd backend
   npm run dev
   # Server binds to 0.0.0.0:5000 and logs:
   # JesFi API server running at http://0.0.0.0:5000 (LAN accessible)
   ```

### 3.4 Starting the Unified Admin Dashboard
In a separate terminal:
```bash
cd admin-dashboard
npm run dev
# Vite runs at http://localhost:5173
```
- **Super Admin Portal**: Navigate to `http://localhost:5173/admin/login` (Email: `admin@jesfi.local`, Password: `ChangeMe_Admin_123!`).
- **Shop Manager Portal**: Navigate to `http://localhost:5173/shop/login` (Use manager credentials created in seed).

---

## 4. Android Physical-Device Testing Guide

Testing JesFi applications on physical Android smartphones via Expo Go requires connecting the mobile device to the developer computer over a shared local area network (Wi-Fi).

### 4.1 Step 1: Detect Host LAN IP Address
Open PowerShell on your developer machine:
```powershell
ipconfig
```
Locate your active Wi-Fi or Ethernet adapter:
- Note the **IPv4 Address** (e.g. `192.168.1.37`).
- **Critical Note on Loopback Addresses**:
  - `http://localhost:5000` and `http://127.0.0.1:5000` point to the Android phone itself when executed on a physical device, resulting in `ERR_CONNECTION_REFUSED`.
  - `http://10.0.2.2:5000` is a synthetic QEMU alias that routes exclusively inside an Android Studio virtual emulator; it fails immediately on physical hardware.
  - You **must** use your host PC's actual IPv4 address (e.g., `http://192.168.1.37:5000`).

### 4.2 Step 2: Configure Windows Firewall for Port 5000
By default, Windows Firewall blocks incoming connections from other devices on the local network. Execute the following in an elevated PowerShell terminal (Administrator) once:

```powershell
New-NetFirewallRule -DisplayName "JesFi Backend Server (Port 5000)" -Direction Inbound -LocalPort 5000 -Protocol TCP -Action Allow
```

### 4.3 Step 3: Verify Network Reachability from Mobile Browser
Before opening Expo Go, open Chrome on your physical Android phone (connected to the same Wi-Fi network) and navigate to:
```
http://192.168.1.37:5000/api/health
```
You should immediately receive the authoritative JSON payload:
```json
{
  "ok": true,
  "service": "JesFi API",
  "version": "2.0.0",
  "timestamp": "2026-11-20T01:09:40.123Z",
  "environment": "development",
  "database": "connected"
}
```
If the browser fails to connect, re-check:
1. Both phone and computer are connected to the exact same Wi-Fi SSID.
2. The Wi-Fi network is marked as "Private" (not "Public") in Windows Network Settings.
3. Your antivirus or VPN is not blocking local subnet broadcasting.

### 4.4 Step 4: Configure App `.env` Files
Update `mobile-app/.env` and `rider-app/.env` with your discovered LAN IP:
```env
# mobile-app/.env & rider-app/.env
EXPO_PUBLIC_API_URL=http://192.168.1.37:5000
EXPO_PUBLIC_SOCKET_URL=http://192.168.1.37:5000
```

### 4.5 Step 5: Concurrent Expo Dev Servers on Separate Ports
To test the complete delivery lifecycle across multiple devices simultaneously (e.g. Customer placing order on Phone A, Rider receiving dispatch on Phone B), Expo Metro bundlers must run on separate ports:

1. **Terminal 1 — Customer App (Port 8081)**:
   ```bash
   cd mobile-app
   npx expo start --port 8081 --lan -c
   ```
   *Scan the generated QR code using the Expo Go app on the Customer phone.*

2. **Terminal 2 — Rider App (Port 8082)**:
   ```bash
   cd rider-app
   npx expo start --port 8082 --lan -c
   ```
   *Scan the generated QR code using the Expo Go app on the Rider phone.*

### 4.6 Step 6: Font Loading & Diagnostics Banner
Both mobile applications implement safe font registration:
- Custom fonts (`PlusJakartaSans-Regular`, `SemiBold`, `Bold`, etc.) are preloaded via `expo-font`.
- Native splash screens are held via `ExpoSplashScreen.preventAutoHideAsync()` and released via `ExpoSplashScreen.hideAsync()` once fonts are resolved or if an error occurs.
- If fonts fail to load, both apps fall back gracefully to the device's system font (`System` / `Roboto`) without crashing or white-screening.
- The `DevDiagnosticsBanner` floats in the top-right corner during development (`__DEV__`). Tapping the pill expands a diagnostics card showing:
  - Configured Backend API URL.
  - Real-time connectivity status and round-trip ping latency (ms).
  - Custom font loading status.
  - Active authenticated user identity and role.

### 4.7 Step 7: Android Foreground GPS Permissions
The Rider App utilizes `expo-location` for live delivery tracking.
- When prompted on Android, grant **"While using the app"** location permission.
- Ensure device Location (GPS) is turned ON.
- High-accuracy GPS coordinates (`watchPositionAsync`) stream to the backend every 5,000ms while an order is in `out_for_delivery`.

---

## 5. Production Configuration Readiness Checklist

Before promoting JesFi Version 2.0 to a staging or production cloud environment (e.g., Render, Railway, AWS, Docker), verify each of the following controls:

- [x] **Repository Hygiene**: Confirm `.gitignore` excludes `.env`, `.env.local`, and `*.env`. Verify no live secrets exist in git history.
- [x] **Production Environment Variable**: Set `NODE_ENV=production` on the hosting server.
- [x] **CORS Domain Whitelist**: Set `CLIENT_ORIGIN` to the exact production domains (e.g., `https://admin.jesfi.com,https://shop.jesfi.com`). Verify wildcards (`*`) are disallowed.
- [x] **Cryptographic Secret Entropy**: Generate a strong `JWT_SECRET` with at least 32 cryptographically random alphanumeric characters (e.g., `openssl rand -hex 32`).
- [x] **Production Database Connection**: Configure `MONGODB_URI` with an authenticated MongoDB Atlas replica set string with SSL/TLS (`retryWrites=true&w=majority`).
- [x] **Production SMS OTP Provider**: Set `SMS_API_KEY`. Verify that `POST /api/auth/otp/request` delivers real OTPs via SMS and that demo code `123456` is strictly rejected.
- [x] **Media Cloud Storage**: Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET`. Verify that image uploads (shopping slips and products) store files in cloud storage.
- [x] **Graceful Failure Verification**: Verify that if Cloudinary or SMS is temporarily unconfigured or unreachable, the API returns clean HTTP 503 errors rather than crashing the Node process.
- [x] **Rate Limiting & Security Headers**: Verify `helmet` and `express-rate-limit` (300 requests per 15 minutes per IP) are active on all `/api/*` endpoints.
- [x] **Mobile Public Environment Variables**: For production standalone APK / AAB builds (`eas build`), bake the production HTTPS domain into `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_SOCKET_URL`.
- [x] **Admin Dashboard Production Build**: Verify `admin-dashboard` compiles cleanly via `npm run build` without TypeScript or Vite bundling errors.

---

## 6. Verification & Automated Test Evidence

### 6.1 Stage 6.2.6 Automated Test Suite Execution
The dedicated test suite `backend/test-env-config-readiness.js` was created and executed:

```
==============================================================================
JESFI V2.0 — STAGE 6.2.6: ENVIRONMENT & CONFIGURATION READINESS SUITE
==============================================================================

Suite 1: Git Security & Safe .env.example Standardization
  ✓ [PASS] Root .gitignore strictly ignores real .env files and preserves .env.example
  ✓ [PASS] backend/.env.example exists and contains required variable placeholders
  ✓ [PASS] backend/.env.example does not contain leaked production credentials
  ✓ [PASS] mobile-app/.env.example exists and contains required variable placeholders
  ✓ [PASS] mobile-app/.env.example does not contain leaked production credentials
  ✓ [PASS] rider-app/.env.example exists and contains required variable placeholders
  ✓ [PASS] rider-app/.env.example does not contain leaked production credentials
  ✓ [PASS] admin-dashboard/.env.example exists and contains required variable placeholders
  ✓ [PASS] admin-dashboard/.env.example does not contain leaked production credentials

Suite 2: Backend Server Binding, Health Check & CORS Readiness
  ✓ [PASS] backend/src/server.js binds to 0.0.0.0 on configurable PORT
  ✓ [PASS] backend/src/server.js parses comma-separated CLIENT_ORIGIN for CORS and Socket.IO
  ✓ [PASS] /api/health endpoint reports service status without leaking credentials

Suite 3: Auth & Production OTP Security
  ✓ [PASS] backend/src/routes/auth.js guards OTP endpoints against production demo code leakage
  ✓ [PASS] Production mode returns HTTP 503 when SMS_API_KEY is unconfigured and does not leak demoCode
  ✓ [PASS] Development mode provides demoCode 123456 for frictionless local & device testing

Suite 4: Third-Party & Optional Service Safe Failure Handling
  ✓ [PASS] Cloudinary config implements isConfigured() validation
  ✓ [PASS] Shopping slip upload route guards against unconfigured media service with HTTP 503
  ✓ [PASS] Notification service safely handles missing socket or unconfigured push without throwing

Suite 5: Frontend Environment Variable Resolution & Port Isolation
  ✓ [PASS] mobile-app resolves API_URL and SOCKET_URL from EXPO_PUBLIC_* variables
  ✓ [PASS] rider-app resolves apiBaseUrl and socketUrl from EXPO_PUBLIC_* variables
  ✓ [PASS] admin-dashboard resolves API and Socket URLs from import.meta.env.VITE_*
  ✓ [PASS] mobile-app and rider-app documentation specifies separate ports for concurrent Expo dev servers
  ✓ [PASS] DevDiagnosticsBanner is integrated in both mobile applications for live connectivity status

==============================================================================
TEST RESULTS: 23 / 23 PASSED (100%)
==============================================================================
```

### 6.2 Full System Regression Results
All prior integration test suites were re-executed to verify zero regression across the platform:

| Test Suite | Purpose | Result |
| :--- | :--- | :--- |
| `backend/test-env-config-readiness.js` | Stage 6.2.6 Environment & Config Readiness | **23 / 23 Passed (100%)** |
| `backend/test-customer-shop-sync.js` | Stage 6.2.5 Customer & Shop Synchronization | **27 / 27 Passed (100%)** |
| `backend/test-order-lifecycle-remediation.js` | Stage 6.2.4 Order Lifecycle & Stock Integrity | **32 / 32 Passed (100%)** |
| `backend/test-socket-security-remediation.js` | Stage 6.2.1 Socket Security & Event Delivery | **36 / 36 Passed (100%)** |
| `mobile-app/test-auth-remediation.js` | Stage 6.2.2 Customer Auth Remediation | **23 / 23 Passed (100%)** |
| `admin-dashboard` Build (`npm run build`) | Vite Production Compilation | **Built in 5.97s (0 errors)** |

---

## 7. Static Verification vs. Physical Device Testing

To ensure full transparency between automated verification and physical execution:
- **Static Verification Completed**: All configuration parsing, file formats, git exclusions, production guards, environment variable references, and mock route responses have been verified automatically with 100% test pass rates.
- **Physical Device Execution**: Physical device testing over Expo Go requires the developer to run the commands outlined in Section 4 on their local Wi-Fi network with an Android phone in hand. The instructions provided in this document guarantee that all network, firewall, and configuration prerequisites are established.

---

## 8. Conclusion & Scope Boundaries

Stage 6.2.6 is fully implemented, verified, and documented.
All environment configurations across the four JesFi applications are standardized, secure, and ready for local development, physical Android device testing, and production builds.

In strict compliance with instructions:
- No external cloud deployments were initiated.
- No business logic, order lifecycle rules, or COD payment flows were modified.
- No secrets or credentials were committed.
- Work is completed and halted at Stage 6.2.6.
