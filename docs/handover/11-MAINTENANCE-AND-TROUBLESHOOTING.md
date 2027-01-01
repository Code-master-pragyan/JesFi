# 11 — Maintenance and Troubleshooting

## 1. Common Errors & Solutions

| Symptom | Likely Cause | Resolution |
| :--- | :--- | :--- |
| **Customer app stuck on Login / 10s delay on launch** | Render free-tier cold start or slow `GET /api/auth/me` | Run Render on Starter (`$7/mo`) or higher; verify `.github/workflows/keep-render-awake.yml` is green. |
| **Product/shop images not loading** | Cloudinary monthly credit limit exceeded or invalid credentials | Check Cloudinary Usage dashboard; verify `CLOUDINARY_*` env vars on Render. |
| **Delivery fee shows flat ₹10 instead of per-KM** | Category override is OFF in Admin Settings (`category_fixed_delivery_fees`) | In Super Admin → *Settings*, enable per-category override and set per-KM rate (or fixed rate for `Others`). |
| **Distance falls back to straight-line** | `GOOGLE_ROUTES_API_KEY` missing, quota exceeded, or `GOOGLE_ROUTES_DAILY_CAP` reached | Check Render logs for `googleRoutesService` warnings and verify GCP billing/quota. |
| **Admin Dashboard 401 loop on production** | `CLIENT_ORIGIN` mismatch or cross-domain cookie blocked | Ensure `CLIENT_ORIGIN` includes `admin.jesfi.in`, `manager.jesfi.in`, `authentication.jesfi.in` over HTTPS. |
| **Local checkout fails with transaction error** | Local MongoDB running as standalone instead of replica set | Use MongoDB Atlas for dev/staging or enable `--replSet` locally. |

---

## 2. Payment & Webhook Troubleshooting

- **Razorpay Webhook Signature Failure**: `/api/webhooks` **must** remain mounted before `express.json()` in `backend/src/server.js` so `express.raw` preserves raw bytes for `X-Razorpay-Signature` HMAC verification. Verify `RAZORPAY_WEBHOOK_SECRET` matches the Razorpay Dashboard webhook secret.
- **Unpaid `awaiting_payment` Orders**: `checkoutExpiryService.js` runs every 60s to cancel expired UPI drafts (>15 min) and restore stock/coins/coupons.
- **Late Payments**: If a customer's UPI payment arrives after order cancellation/expiry, `razorpayWebhookProcessor.js` flags `requiresRefund` / `refundStatus: 'pending_manual'` in `Order` / `PaymentAttempt` for manual refund in Razorpay Dashboard.

---

## 3. Android Build Troubleshooting

- **`google-services.json` missing**: Clean-clone builds of `mobile-app` and `rider-app` fail Gradle (`apply plugin: 'com.google.gms.google-services'`). Restore `google-services.json` to app root and `android/app/`.
- **Google Maps blank screen**: Ensure `GOOGLE_MAPS_ANDROID_API_KEY` is set in EAS Secrets / shell before `expo prebuild` or Gradle build, and that the key's Android restriction matches the app's package name + SHA-1.
- **`shopkeeper-app` debug signing**: `shopkeeper-app/android/app/build.gradle` falls back to `debug.keystore` if `upload.keystore.properties` is missing — always verify `upload.keystore.properties` is present before building a Play Store `.aab`.

---

## 4. Database Maintenance

- **Automatic TTL Cleanup**: `Otp` (`expiresAt`), `WebhookEvent` (60 days), and `Notification` (90 days) clean up automatically via MongoDB TTL indexes.
- **Catalog Backups**: Run `node backend/scripts/backup-product-catalog.js` before bulk product/enrichment operations.

---

## 5. Known Limitations & Technical Debt

1. **Rider Payout Policy Incomplete**: `Order.financials.riderPayoutAmount` defaults to `0` with `riderPayoutStatus: 'pending_policy'`; automated rider payout settlement logic is not yet implemented.
2. **Search V2 Behind Feature Flag**: `ADVANCED_SEARCH_V2_ENABLED` defaults to `'false'`; production currently uses the legacy `productSearchService.js` path.
3. **WhatsApp OTP Disabled by Default**: `WHATSAPP_AUTH_ENABLED=false` until Meta/WhatsApp Business message templates are approved.
4. **Hardcoded District/Copy Assumptions**:
   - `admin-dashboard` `AdminLayout.jsx` and `ShopLocationPickerMap.jsx` reference `"Darrang, Assam"` and `"4 Launch Towns"`.
   - `QuotationBuilderModal.jsx` displays static text `"Delivery Fee (₹8/km Route Distance)"` even though pricing is now configurable.
   - `backend/src/services/deliveryPricingService.js` header comments reference `₹8/km` while `DEFAULT_DELIVERY_RATE_PER_KM = 10` is used as a flat fallback.
5. **Legacy Mappls Residue**: `mobile-app/mappls/` and `rider-app/mappls/` folders and `test:mappls` / `test:routing-diag` scripts remain from the pre-Google-Routes migration.
6. **Navigation & Minification Consistency**:
   - All 3 mobile apps use custom state-based navigation (`mobile-app/App.js` is 2,169 lines) rather than `@react-navigation`.
   - `rider-app` and `shopkeeper-app` do not enable `android.enableMinifyInReleaseBuilds` / `shrinkResources` in `gradle.properties` (unlike `mobile-app`).
   - `rider-app` contains unused placeholder files (`RiderHomePlaceholder.tsx`, `DeliveriesPlaceholder.tsx`, `ProfilePlaceholder.tsx`, `routes.ts`).
7. **`jesfi-web` Copy**: Hero CTA states `"Coming Soon on iOS & Android"`; `delete-account.html` lists `support@jesfi.in` alongside `jesfiofficial@gmail.com`.

---

## 6. Recommended Future Improvements

- Finalize and implement rider payout calculation & settlement tracking (`riderPayoutAmount`).
- Evaluate and enable `ADVANCED_SEARCH_V2_ENABLED=true` after running `backend/scripts/audit-catalog-search-readiness.js`.
- Remove legacy `mappls/` directories and unused `rider-app` placeholder files.
- Enable R8 minification/resource shrinking in `rider-app` and `shopkeeper-app` `gradle.properties` to reduce `.aab` size and address Google Play DEX optimization warnings.
- Refactor `mobile-app/App.js` into `@react-navigation` or modular screen routers.
