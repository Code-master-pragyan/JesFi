# 01 — Project Overview

## 1. Business Purpose

**JesFi** is a hyperlocal multi-store delivery platform designed for town-based commerce within a configured district (`DISTRICT_NAME=Darrang`, `STATE_NAME=Assam`). Customers browse nearby shops and products within their nearest active town, place multi-shop orders from the same town, pay via **Cash on Delivery (COD)** or **Razorpay UPI**, or upload handwritten/printed **Shopping Slips** for town managers to quote and convert into orders.

---

## 2. Applications & Features

### Customer Mobile App (`mobile-app` — `com.jesfi.grocery`)
- **Authentication**: Email OTP (+ delivery phone) and WhatsApp OTP (gated by `WHATSAPP_AUTH_ENABLED`), plus guest browsing.
- **Discovery**: Town-scoped nearby shops, category filtering, popular categories showcase, homepage video/image showcase banners, infinite-scroll product feed, and intelligent product search with debounced suggestions and distance sorting.
- **Cart & Checkout**: Same-town multi-shop cart, saved GPS delivery addresses, JesFi Coins redemption & earning, 6-character promo coupons, dynamic delivery fee calculation, COD and Razorpay UPI checkout with idempotency reconciliation.
- **Shopping Slip**: Upload slip photo (`POST /api/uploads/slip`) to a nearby shop, receive manager quotation, and accept/reject/cancel.
- **Orders & Live Tracking**: Order history, active status timeline, and live rider map (`GoogleInAppMap`) when `out_for_delivery`.
- **Wishlist, Ratings & Notifications**: Product wishlist, post-delivery ratings, custom order-success audio, and FCM push notifications.

### Delivery Rider App (`rider-app` — `com.jesfi.rider`)
- **Authentication**: Email + password login (`role === 'rider'`) and email OTP password reset.
- **Task Board**: Assigned active orders, past delivered history (`DeliveredHistoryScreen`), and real-time `orders:assigned` / FCM alerts (`order_ring.wav`).
- **Delivery Actions**: Road route preview (`GET /api/orders/:orderId/route`), external Google Maps navigation launch, pickup confirmation, COD cash collection or dynamic fixed-amount **Razorpay UPI QR** fallback, and final delivery completion (`+5` rider points).
- **Background GPS Tracking**: Foreground + background location streaming via Socket.IO (`rider:location_update`) with REST fallback (`PATCH /api/orders/:orderId/location`) and Google Play–compliant `BackgroundLocationDisclosureModal`.

### Shopkeeper App (`shopkeeper-app` — `com.jesfi.shopkeeper`)
- **Authentication**: Phone (+ optional email) login (`POST /api/shopkeeper/auth/login`).
- **Order Alerts**: Real-time Socket.IO + 12-second polling backup + FCM high-priority notifications with `ACCEPT_ORDER` / `DECLINE_ORDER` actions and 30-second looping `order_ring.wav` siren.
- **Store Operations**: Accept/decline pending orders, filter orders by date/all-time, and toggle shop `isAcceptingOrders` status.

### Unified Web Dashboard (`admin-dashboard`)
Single React + Vite SPA serving two distinct portals separated by subdomain in production (`portalDomain.js`) or path prefix locally:
- **Super Admin Portal (`admin.jesfi.in` / `/admin`)**: Town management, shop creation & manager assignment, manager & rider provisioning, order monitoring, COD reconciliation, financial analytics, showcase banner management, coupon management, broadcast notifications, delivery pricing settings (default fixed fee & per-category overrides), and order-success audio settings.
- **Shop Manager Portal (`manager.jesfi.in` / `/shop`)**: Town-scoped overview, shop CRUD & GPS location picker (`ShopLocationPickerMap`), product & inventory management (`retailPrice` / `wholesalePrice` / `stock` / variants), order lifecycle progression (`confirm` → `preparing` → `ready` → `assign-rider`), shopping slip quotation builder (`QuotationBuilderModal`), town rider monitoring, and Web Push (`sw.js`) + bell notifications.

### Public & Legal Website (`jesfi-web`)
Static HTML/CSS site hosted on Vercel providing the JesFi landing page (`index.html`), account deletion instructions (`delete-account.html`), privacy policy (`privacy-policy.html`), refund policy (`refund-policy.html`), and terms of service (`terms.html`).

---

## 3. Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Backend** | Node.js (>=20), Express `4.21.2`, Mongoose `8.9.5`, Socket.IO `4.8.1`, JWT (`jsonwebtoken`), `bcryptjs`, `helmet`, `express-rate-limit`, `multer`, `cloudinary`, `nodemailer`, `expo-server-sdk`, `web-push` |
| **Database** | MongoDB Atlas (Mongoose ODM with 2dsphere geospatial indexes, partial unique indexes, TTL indexes, and replica-set transactions) |
| **Mobile Apps** | React Native `0.81.5`, Expo SDK `~54.0.0`, React `19.1.0`, TypeScript `~5.9.2`, `react-native-maps`, `react-native-razorpay` (customer), `expo-location`, `expo-notifications`, `expo-video` / `expo-av`, `socket.io-client` |
| **Web Dashboard** | React `18.3.1`, Vite `6.1.0`, React Router `6.30.6`, Tailwind CSS `3.4.17`, `lucide-react`, `socket.io-client`, Google Maps JS API |
| **External Services** | MongoDB Atlas, Render, Vercel, Cloudinary, Razorpay, Google Routes API v2 & Maps SDK, Firebase Cloud Messaging (FCM), Brevo / Resend / SMTP, Expo / EAS |

---

## 4. User Roles and Permissions

| Role | Access Surface | Capabilities & Scope |
| :--- | :--- | :--- |
| `customer` | `mobile-app` | Browse shops/products, manage addresses/wishlist, place COD/UPI orders, submit/accept shopping slips, rate orders, view live delivery tracking. |
| `rider` | `rider-app` | View assigned deliveries, stream GPS coordinates, confirm pickup, collect COD or generate Razorpay UPI QR, mark delivered. |
| `shopkeeper` | `shopkeeper-app` | Scoped to assigned `user.shop`; toggle shop open/closed, view orders, accept or decline incoming orders. |
| `shop_manager` | `admin-dashboard` (`manager.jesfi.in`) | Scoped to assigned `user.town` (`canManageShop`, `canOperateInTown`); manage town shops, products, orders, rider assignment, and shopping slip quotations. |
| `super_admin` | `admin-dashboard` (`admin.jesfi.in`) | Full platform access across all towns, shops, managers, riders, users, financials, coupons, showcase banners, broadcasts, and global pricing/audio settings. |

---

## 5. Repository Structure Details

- `backend/src/` — Express server, models, routes, services, search v2 engine (`src/search/`), utilities
- `backend/scripts/` — Operational & migration scripts (`create-super-admin.js`, `keep-render-awake.js`, `backup-product-catalog.js`, etc.)
- `mobile-app/src/` — Feature-sliced customer app (`features/`, `services/`, `design-system/`, `config/`)
- `rider-app/src/` — Feature-sliced rider app (`features/`, `services/`, `navigation/`, `components/`)
- `shopkeeper-app/src/` — Shopkeeper screens (`LoginScreen`, `OrdersDashboardScreen`, `ProfileScreen`) and services
- `admin-dashboard/src/` — Unified dashboard (`pages/admin/`, `pages/shop/`, `pages/auth/`, `components/`, `api/`)
- `jesfi-web/` — Static HTML/CSS marketing and Play Store compliance pages
- `docs/` — Historical stage implementation reports and `docs/handover/`
- `.github/workflows/keep-render-awake.yml` — Scheduled 10-minute health ping (`https://api.jesfi.in/api/health`)
