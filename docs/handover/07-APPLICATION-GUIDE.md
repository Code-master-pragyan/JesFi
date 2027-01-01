# 07 — Application Guide

## 1. Customer App (`mobile-app/` — `com.jesfi.grocery`)

- **Navigation (`mobile-app/App.js`)**: Custom state-driven tab and screen-history stack (`tab` + `navHistoryRef` + Android `BackHandler`; does not use `@react-navigation`). Screens: `home`/`shop`, `categories`, `search`, `shop_storefront`, `product-details`, `cart`, `checkout`, `payment_selection`, `order_confirmed`, `orders`, `order_details`, `tracking`, `shopping_slip`, `shopping_slip_success`, `my_slips`, `slip_details`, `profile`, `addresses`, `wishlist`, `coins`, `notifications`.
- **Key Features & Modules**:
  - `src/features/auth/`: Email OTP + phone primary/fallback (`authConfig.ts`) and WhatsApp OTP (gated by `WHATSAPP_AUTH_ENABLED`), plus guest browsing.
  - `src/features/home/`: Showcase banner (`expo-video`/images), Popular Categories showcase, nearby shops, infinite-scroll product feed.
  - `src/features/search/`: `SearchScreen.tsx` + `searchRequestController.ts` with 300ms debounce and isolated `AbortController` channels.
  - `src/features/checkout/`: `CheckoutScreen.tsx`, `PaymentSelectionScreen.tsx` (COD & `react-native-razorpay` UPI), `checkoutService.ts` (idempotency reconciliation for weak networks).
  - `src/features/slips/`: `ShoppingSlipScreen.tsx` (Cloudinary upload + nearest-shop list + `my_slips`).
  - `src/features/tracking/`: `GoogleInAppMap.tsx` (`react-native-maps` `PROVIDER_GOOGLE`) shown during `out_for_delivery`.
  - `src/services/orderSuccessAudioService.ts`: Plays celebration sound (`assets/audio/order-success.mp3` or admin-configured track) via `expo-video`.
- **Extending**: Add a new screen component under `src/features/<domain>/`, register its screen key in `App.js` navigation state/render switch, and add API helpers in `src/services/`.

---

## 2. Rider App (`rider-app/` — `com.jesfi.rider`)

- **Navigation (`src/navigation/AppNavigator.tsx`)**: Tab-based (`dashboard`, `history`, `profile`, `notifications`) with `selectedOrderId` drill-down to `DeliveryDetailsScreen`. *(Note: `src/navigation/routes.ts` and `*Placeholder.tsx` files exist as unused scaffolding.)*
- **Key Modules**:
  - `src/features/auth/`: Email + password (`role === 'rider'`) and email OTP password reset.
  - `src/components/BackgroundLocationDisclosureModal.tsx`: Google Play–compliant Prominent Disclosure shown on the main Deliveries screen / before requesting `ACCESS_BACKGROUND_LOCATION`.
  - `src/services/riderLocationService.ts`: `watchPositionAsync` (10s / 15m) streaming via Socket.IO `rider:location_update` with REST fallback.
  - `src/features/deliveries/DeliveryDetailsScreen.tsx`: Road polyline via `GET /api/orders/:id/route`, external Google Maps launch, `pickup`, `collect-cod`, Razorpay `upi-qr` fallback, and `delivered`.
  - `src/services/riderNotificationService.ts`: High-priority `new-orders` Android channel using `assets/sounds/order_ring.wav` (`bypassDnd: true`).

---

## 3. Shopkeeper App (`shopkeeper-app/` — `com.jesfi.shopkeeper`)

- **Navigation (`App.tsx`)**: State switch between `LoginScreen` and authenticated `OrdersDashboardScreen` / `ProfileScreen`.
- **Key Modules**:
  - `src/screens/LoginScreen.tsx`: Phone (+ optional email) login via `POST /api/shopkeeper/auth/login`.
  - `src/screens/OrdersDashboardScreen.tsx`: Live Socket.IO (`shop:new_order`, `order:created`) + 12-second polling backup, date/all-time filtering, accept/decline actions, and store open/closed toggle.
  - `src/services/shopkeeperNotificationService.ts`: `new-orders-bell` & `new-orders` channels (`order_ring.wav`), `ORDER_ACTION` notification buttons (`ACCEPT_ORDER` / `DECLINE_ORDER`), and `expo-av` 30-second looping siren (`startOrderSirenLoop`).

---

## 4. Unified Web Dashboard (`admin-dashboard/`)

- **Portal Separation (`src/utils/portalDomain.js`, `src/routes/AppRoutes.jsx`, `src/routes/RoleGuard.jsx`)**:
  - **Production**: Subdomain-enforced — `authentication.jesfi.in` (login/forgot-password), `admin.jesfi.in` (`super_admin`), `manager.jesfi.in` (`shop_manager`). Auth uses HttpOnly cookies (`credentials: 'include'`).
  - **Localhost**: Path-based — `/login`, `/admin/*`, `/shop/*`, with Bearer token in `localStorage` (`jesfi_admin_token`).
- **Super Admin Portal (`src/pages/admin/`)**:
  - `Dashboard`, `Showcase` (home banners), `Towns`, `Shops`, `Orders`, `Riders`, `Coupons`, `Notifications` (broadcasts), `Finance` (margins, settlements, COD reconciliation), `Settings` (`DeliveryRateSettingsCard`, `CategoryFixedDeliveryCard`, `OrderSuccessAudioSettingsCard`).
- **Shop Manager Portal (`src/pages/shop/`)**:
  - `Overview`, `Shops` (uses `ShopLocationPickerMap.jsx` with Google Maps Places), `Products`, `Orders`, `Slips` (`QuotationBuilderModal.jsx`), `Riders`, `Settings`.
  - `ShopLayout.jsx` integrates Socket.IO, 12-second pending-order backup polling, Web Audio bell alerts (`managerNotificationSound.js`), and Web Push (`public/sw.js` + `src/api/webPush.js`).
- **Extending**: Add page under `src/pages/admin/` or `src/pages/shop/`, add API wrapper in `src/api/`, and register the route inside `AppRoutes.jsx` under the appropriate `RoleGuard`.

---

## 5. Marketing & Legal Website (`jesfi-web/`)

Static HTML/CSS site with clean URL routing (`vercel.json` & `_redirects`):
- `index.html` — Landing page for JesFi, JesFi Rider, and JesFi Shopkeeper
- `privacy-policy.html` (`/privacy-policy`) — Privacy Policy for all 3 apps
- `terms.html` (`/terms`) — Terms of Service
- `refund-policy.html` (`/refund-policy`) — Cancellation & Refund Policy
- `delete-account.html` (`/delete-account`) — Google Play Account & Data Deletion page
