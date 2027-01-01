# 12 — Final Handover Checklist

Use this checklist to verify complete technical, operational, and ownership transfer from the outgoing developer to the client and incoming developer.

---

## 1. Source Code & Repository Ownership
- [ ] Private GitHub repository transferred to client's GitHub account/organization.
- [ ] All verified application code (`backend`, `mobile-app`, `rider-app`, `shopkeeper-app`, `admin-dashboard`, `jesfi-web`, `docs/`) committed and pushed to `main`.
- [ ] `.github/workflows/keep-render-awake.yml` verified running under client's repository.

## 2. Environment Files & Secrets (Out-of-Band Transfer)
- [ ] `backend/.env` securely delivered (never via Git).
- [ ] `admin-dashboard/.env` securely delivered.
- [ ] `mobile-app/.env`, `rider-app/.env`, `shopkeeper-app/.env` (if used locally) securely delivered.
- [ ] Super Admin login credentials updated via `backend/scripts/update-super-admin-email.js` / Super Admin portal.

## 3. Android Signing & Distribution
- [ ] Upload keystores (`.jks`/`.keystore`) and `upload.keystore.properties` for all 3 apps (`com.jesfi.grocery`, `com.jesfi.rider`, `com.jesfi.shopkeeper`) securely delivered and backed up offline.
- [ ] Verified local `./gradlew bundleRelease` succeeds with restored keystores.
- [ ] Google Play Console ownership / Admin access granted to client.
- [ ] Expo / EAS organization ownership transferred (or `app.json` `owner` & `projectId` updated to client's Expo account + `GOOGLE_MAPS_ANDROID_API_KEY` set in EAS Secrets).

## 4. Hosting, Database & Domain Access
- [ ] **Domain (`jesfi.in`)**: Registrar account transferred; DNS records for `api.jesfi.in`, `admin.jesfi.in`, `manager.jesfi.in`, `authentication.jesfi.in` verified.
- [ ] **Render**: Backend service (`api.jesfi.in`) transferred to client Render account; Starter (`$7/mo`) or higher plan active.
- [ ] **Vercel**: `admin-dashboard` and `jesfi-web` projects transferred to client Vercel account.
- [ ] **MongoDB Atlas**: Organization/Project ownership transferred; automated backups enabled.

## 5. External Service Accounts & Secret Rotation
- [ ] **Razorpay**: Business account & webhook (`https://api.jesfi.in/api/webhooks/razorpay`) transferred; keys rotated if needed.
- [ ] **Cloudinary**: Account & billing plan transferred; API key/secret rotated after handover.
- [ ] **Google Cloud & Firebase (`jesfi-17e2c`)**: Billing & Owner role transferred; Maps API key restrictions verified (Android package + SHA-1).
- [ ] **Brevo / Resend / SMTP**: Email sender account transferred and API keys rotated.
- [ ] **JWT Secret**: `JWT_SECRET` rotated in Render after transfer (note: invalidates existing sessions).

## 6. Client Verification & Previous Developer Access Removal
- [ ] Incoming developer able to run `backend`, `admin-dashboard`, and build `.aab` for all 3 Android apps independently.
- [ ] Production smoke test passed: Customer login & order, Shop Manager portal login & slip quote, Shopkeeper order bell, Rider login & GPS tracking.
- [ ] Previous developer removed from GitHub, Render, Vercel, MongoDB Atlas, GCP/Firebase, Google Play Console, Expo/EAS, Razorpay, Cloudinary, Brevo/Resend, and Domain Registrar.
