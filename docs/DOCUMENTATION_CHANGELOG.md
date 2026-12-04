# Documentation Changelog — JesFi Platform

**Current Specification Version:** 2.0.0  
**Date:** November 12, 2026  
**Auditor / Architect:** Senior Full-Stack Software Architect  

---

## 0. Version 1.0.0 Base Platform Foundation Milestone Completed (November 20, 2026)

### 0.1 Summary of Foundation Completion
- **Milestone Reached**: All foundational capabilities of the JesFi hyperlocal grocery delivery system are implemented, tested, and operational across Customer Mobile App, Rider Mobile App, Shop Manager Web, Super Admin Web, and Backend Services.
- **Authoritative Mappls Road Routing**: Complete integration of Mappls Advanced Routing REST API (`route.mappls.com`) strictly enforcing the ₹8/km one-way shortest road pricing policy (`rtype=1`) with zero Haversine/estimated distance fallbacks.
- **Native Android SDK Integration**: Embedded in-app Mappls vector map on physical Android devices (`mappls-map-react-native@2.0.3` + Android Native SDK `1.0.8`) with verified EAS Production Keystore signature (`SHA-256: 3da82826...`) and binary license files (`.a.conf` / `.a.olf`).
- **Native Method Guard Engine (`patch-mappls.js`)**: Eliminated unprovisioned license runtime exceptions (`Method not Provisioned`) for traffic methods and logo gravity, while maintaining required official Mappls branding at bottom-left.
- **Bidirectional Telemetry**: Real-time Socket.IO GPS streaming with sequence validation, 45-second stale GPS safety detection, and 10-second route recalculation throttling.
- **Verification**: 100% of automated test suites passed (15/15 Mappls runtime, 39/39 live tracking, 46/46 rider workflow, 0 TypeScript compiler errors) and successful Gradle APK compilation (`BUILD SUCCESSFUL in 42s`).
- **Documentation Master Deliverable**: [JESFI_V1_COMPLETION_MAPPLS_INTEGRATION_AND_V2_ROADMAP.md](file:///c:/Users/ASUS/Downloads/JesFi-Android-Delivery-Updated/JesFi-Android-Delivery/docs/JESFI_V1_COMPLETION_MAPPLS_INTEGRATION_AND_V2_ROADMAP.md) and interactive visual dashboard [jesfi_v1_system_dashboard.html](file:///c:/Users/ASUS/Downloads/JesFi-Android-Delivery-Updated/JesFi-Android-Delivery/docs/jesfi_v1_system_dashboard.html).

---

## 1. Version 2.0.0 — Architectural Pivot: District Multi-Store & Town Fleet Marketplace

### 1.1 Summary of Business Architecture Pivot
The platform architecture transitioned from a single dark-store model to a **District-Level Hyperlocal Multi-Store Marketplace**:
- **Geographic Scope**: 1 District comprising 4 Towns / Commercial Hubs.
- **Multi-Category Shops**: Independent merchant shops in each town (Grocery, Fruits & Veg, Bakery, Meat, Dairy, etc.).
- **Decentralized Fleet**: 2 to 3 dedicated Delivery Partners (Riders) stationed per town.
- **Actor Roles**: Expanded from 3 to 4 distinct roles:
  1. `super_admin`: Platform governance, town setup, shop onboarding, fleet allocation, and District-wide Profit & Loss (P&L) reporting.
  2. `shop_manager`: Dedicated shop dashboard for catalog management (add/edit/delete, stock out), order acceptance with delivery time commitment, town fleet assignment, and transit restock.
  3. `rider`: Local town delivery partner, pickup, live GPS streaming, and COD cash collection.
  4. `customer`: Proximity-aware mobile shopping, viewing products with shop name, address, and calculated distance (e.g. "2.4 km away"), single-shop cart, and COD checkout.

### 1.2 Updated Specifications in Version 2.0.0
- **`docs/ARCHITECTURE_DECISIONS.md`**:
  - Replaced ADR-01 (Single Dark Store) with ADR-01 (District-Town-Shop Multi-Vendor Hierarchy).
  - Added ADR-02 (Distance-Aware Product Catalog & Shop Proximity Search).
  - Added ADR-03 (Shop-Controlled Fulfillment & Delivery Time Commitment).
  - Added ADR-04 (Super Admin Centralized Governance & Financial P&L Engine).
  - Added ADR-05 (Single-Shop Cart Boundary).
  - Updated ADR-06 (COD Cash Collection & Merchant Settlement).
- **`docs/BUSINESS_RULES.md`**:
  - Defined District, Town, Shop, and Fleet operational hierarchy.
  - Specified distance calculation rules using MongoDB 2dsphere / Haversine formula.
  - Established single-shop cart validation rules.
  - Formalized shop order confirmation with mandatory estimated delivery time input.
  - Defined town rider assignment by shop managers.
  - Documented P&L formulas for gross revenue, platform commission, merchant payout, and net profit.
- **`docs/MVP_SCOPE_FINAL.md`**:
  - Updated MVP scope to cover 1 District, 4 Towns, multi-category shops, and 2-3 riders per town.
  - Outlined distinct modules for Super Admin Dashboard, Shop Manager Dashboard, Customer App, and Rider Interface.
- **`docs/DATABASE_SCHEMA.md`**:
  - Added `towns` collection schema with 2dsphere index.
  - Added `shops` collection schema with 2dsphere index and town foreign key.
  - Updated `users` collection: `role` enum `['customer', 'rider', 'shop_manager', 'super_admin']`, `shop` reference, `town` reference.
  - Updated `products` collection: `shop` and `town` foreign keys, `costPrice` for P&L tracking.
  - Updated `orders` collection: `shop`, `town`, `estimatedDeliveryMinutes`, `financials` subdocument (commission, payout, profit), and `payment.depositStatus`.
- **`docs/API_DOCUMENTATION.md`**:
  - Added Super Admin endpoints: Towns CRUD, Shops onboarding, Fleet allocation, and District P&L analytics.
  - Added Shop Manager endpoints: Shop catalog CRUD, order confirmation with delivery time, and town rider assignment.
  - Added Customer endpoints: Proximity-enriched product feed with shop metadata and distance.
  - Added Rider endpoints: Town-scoped task board and COD cash collection.
- **`docs/DEVELOPMENT_SEQUENCE.md`**:
  - Restructured Stage 2 implementation milestones (M2.1 through M2.6) around Super Admin, Shop Manager, and Town Fleet workflows.
- **`docs/OPEN_DECISIONS.md`**:
  - Documented single-shop cart confirmation, town fleet sizing (2-3 riders), delivery time commitment model, and P&L financial equations.

### 1.3 Stage 6.2.1 Remediation Updates (November 19, 2026)
- **`backend/src/routes/slips.js`**:
  - Remediated **ISS-03**: Replaced all 4 global `io().emit('slips:changed')` emissions with targeted `emitScopedSlipChanged()` helper.
  - Restricted slip events strictly to `shop:${shopId}`, `user:${customerId}`, and `town:${townId}`.
  - Scoped `orders:changed` upon slip conversion to shop and town rooms rather than platform-wide broadcast.
- **`backend/src/services/orderEvents.js`**:
  - Remediated **ISS-04**: Updated `emitOrderReady()` to emit `order:ready_for_pickup` directly to `user:${riderId}` if an assigned delivery partner exists on the order record.
  - Added persistent idempotent in-app notification for the assigned rider.
  - Exported `emitOrderReadyForPickup` alias for backward-compatible event dispatch.
- **`rider-app/src/features/dashboard/RiderDashboardScreen.tsx`**:
  - Added real-time `order:ready_for_pickup` socket listener to auto-refresh delivery partner task board when a packed order becomes ready for pickup.
- **`backend/test-socket-security-remediation.js`**:
  - Added 36-assertion multi-tenant security verification suite covering slip scoping, cross-shop isolation, rider ready notifications, and room authorization.
- **`docs/STAGE_6.2.1_SOCKET_SECURITY_EVENT_REMEDIATION_REPORT.md`**:
  - Published comprehensive remediation audit report documenting root causes, files changed, event routing, verification evidence, and regression test results.

### 1.4 Stage 6.2.2 Remediation Updates (November 19, 2026)
- **`mobile-app/src/features/auth/authService.ts`**:
  - Remediated **ISS-02**: Implemented authoritative customer authentication service connecting directly to `/api/auth/otp/request`, `/api/auth/otp/verify`, and `/api/auth/me`.
  - Enforced strict customer role verification (`user.role === 'customer'`) rejecting non-customer accounts.
  - Implemented session restoration with automatic expiration handling, AsyncStorage purging on invalid tokens, and network error resilience.
- **`mobile-app/src/features/auth/demoAuthService.ts`**:
  - Permanently deleted legacy mock authentication service and removed all hardcoded token fallbacks (`jesfi_demo_jwt_token_development_only`).
- **`mobile-app/src/features/auth/index.ts`**:
  - Re-exported production `authService` and types; completely eradicated `demoAuthService` exports.
- **`mobile-app/src/features/auth/WelcomeScreen.tsx` & `OtpVerificationScreen.tsx`**:
  - Wired phone number submission and OTP verification exclusively to `authService`.
  - Replaced demo credential helpers with development-only input quick-fill helpers calling real backend APIs.
- **`mobile-app/App.js`**:
  - Updated app initialization to perform cryptographic and backend-authoritative session restoration via `authService.validateSession()`.
  - Converted guest browsing to unauthenticated state (`token: ''`), preventing arbitrary token transmission.
  - Implemented automatic logout and access restriction alert when non-customer accounts attempt to access the Customer App.
- **`mobile-app/test-auth-remediation.js`**:
  - Added 23-assertion automated test suite covering all 13 mandated remediation scenarios with 100% pass rate.
- **`docs/STAGE_6.2.2_CUSTOMER_AUTHENTICATION_REMEDIATION_REPORT.md`**:
  - Published comprehensive remediation report detailing audit root cause, files changed, eradication of mock tokens, backend auth integration, and regression evidence.

### 1.5 Stage 6.2.2A Android Physical Device Testing Readiness (November 19, 2026)
- **Root Cause Remediation ("JesFi server error")**:
  - Resolved physical device connectivity failure caused by emulator loopback IP `10.0.2.2:5000` hardcoded in `mobile-app/.env` and missing in `rider-app/.env`.
  - Bound backend `server.js` explicitly to `0.0.0.0` with development CORS for both HTTP Express and Socket.IO.
  - Configured active developer host LAN IPv4 (`192.168.1.37:5000`) across `mobile-app/.env`, `mobile-app/.env.example`, `rider-app/.env`, and `rider-app/.env.example`.
- **Custom Brand Fonts (`Plus Jakarta Sans`)**:
  - Downloaded and bundled authentic TTF font assets across 5 weights (Regular 400, Medium 500, SemiBold 600, Bold 700, ExtraBold 800) into `mobile-app/assets/fonts/` and `rider-app/assets/fonts/`.
  - Registered fonts in `mobile-app/src/design-system/theme/fonts.ts` and `rider-app/src/design-system/fonts.ts`.
  - Updated design system typography tokens and scales to link `fontFamily` directly to brand fonts.
  - Implemented zero-layout-shift splash screen gating via `ExpoSplashScreen.preventAutoHideAsync()` and `useFonts` hook in both `App.js` and `App.tsx`.
- **Live In-App Diagnostics**:
  - Built `DevDiagnosticsBanner` component in both `mobile-app` and `rider-app` providing real-time backend API/Socket.IO display, ping latency probe against `/api/health`, custom font loaded state, and auth session verification without token leaks.
- **`docs/STAGE_6.2.2A_ANDROID_DEVICE_TESTING_READINESS_REPORT.md`**:
  - Published full engineering and physical testing report, including Windows Firewall configuration and step-by-step two-phone physical testing procedure.

### 1.6 Stage 6.2.3 Super Admin Portal Backend Integration (November 19, 2026)
- **Centralized API Client Service (`admin-dashboard/src/api/admin.js`)**:
  - Authored dedicated, strongly typed API client module exporting 23 asynchronous methods wrapping all `/api/admin` backend routes (`getAdminDashboard`, `getAnalyticsOverview`, `getAdminTowns`, `createAdminTown`, `updateAdminTown`, `toggleAdminTownStatus`, `getAdminTownDetails`, `getAdminShops`, `createAdminShop`, `updateAdminShop`, `toggleAdminShopStatus`, `assignAdminShopManager`, `getAdminShopDetails`, `getAdminRiders`, `createAdminRider`, `updateAdminRider`, `toggleAdminRiderStatus`, `getAdminUsers`, `getAdminOrders`, `getAdminOrderDetails`, `confirmAdminOrder`, `cancelAdminOrder`, `getAdminCodReconciliation`).
- **Super Admin Overview & Dispatch Console (`/admin` & `Dashboard.jsx`)**:
  - Replaced placeholder views with real backend analytics: total towns, active merchant shops, active delivery fleet (available / total), today's orders, today's gross sales, and pending shopping slips.
  - Implemented 7-stage District Order Lifecycle Pipeline (`pending`, `confirmed`, `preparing`, `ready`, `out_for_delivery`, `delivered`, `cancelled`).
  - Added live COD cash holdings vs merchant deposit card.
  - Preserved backward-compatible live dispatch tabs (`Live Orders`, `Shopping Slips`, `Active Fleet`) with live Socket.IO subscriptions.
- **Town Management (`/admin/towns` & `Towns.jsx`)**:
  - Built comprehensive commercial town management: active/inactive hub cards, coverage radius, center coordinates `[lng, lat]`, active shops/fleet counts, town creation modal, coverage radius edit modal, operational details inspection modal, and status toggles.
- **Shop Management (`/admin/shops` & `Shops.jsx`)**:
  - Built merchant management: search, town and category filtering, onboarding modal with manager dropdown (`getAdminUsers({ role: 'shop_manager' })`), shop details modal with sales metrics, edit shop modal, assign manager modal, and active status toggle modal.
- **Fleet & Platform Users Management (`/admin/riders` & `Riders.jsx`)**:
  - Built delivery partner management: town hub and status filters, provision delivery partner modal with vehicle plate and license number, edit modal, approval status toggle, and user directory tab with role badges and sanitized records (`passwordHash` stripped).
- **District-Wide Order Management (`/admin/orders` & `Orders.jsx`)**:
  - Built district order management: multi-filter search (status, town, shop, COD deposit status), order details drawer with itemized line items, full financial breakdown, customer delivery coordinates, status history audit trail, and administrative override actions (confirm order with ETA, cancel order with reason).
- **Finance & COD Monitoring (`/admin/finance` & `Finance.jsx`)**:
  - Built financial analytics with GMV, platform commission, merchant disbursals, and average order value.
  - Built COD reconciliation pipeline: cash held by riders vs verified merchant deposits vs platform settled funds, COD reconciliation ratio, audit table, and accounting policy notices.
- **Navigation & Route Protection (`AdminLayout.jsx` & `AppRoutes.jsx`)**:
  - Updated navigation sidebar with all 6 operational routes (`/admin`, `/admin/towns`, `/admin/shops`, `/admin/orders`, `/admin/riders`, `/admin/finance`).
  - Registered `/admin/orders` and `/admin/riders` under strict `super_admin` RoleGuard.
- **Testing & Verification (`admin-dashboard/test-admin-integration.js`)**:
  - Authored automated integration suite with 92/92 passing assertions (100%).
  - Verified 255/255 regression assertions across previous dashboard suites (Stages 5.2 - 5.7).
  - Validated production bundle compilation via `npm run build` with Vite.
- **`docs/STAGE_6.2.3_SUPER_ADMIN_PORTAL_INTEGRATION_REPORT.md`**:
  - Published comprehensive integration report detailing audit findings, endpoint-to-screen matrix, role guarding verification, operational workflows, and test results.

### 1.7 Stage 6.2.4 Order Lifecycle & Inventory Integrity Remediation (November 20, 2026)
- **Authoritative Cancellation Architecture (`backend/src/routes/orders.js`)**:
  - Remediated post-confirmation inventory leakage by implementing role-aware cancellation across `customer` (`pending` only), `shop_manager` (`pending`, `confirmed`, `preparing`, `ready_for_pickup`), and `super_admin` (`pending` through `out_for_delivery`).
  - Implemented atomic stock restoration (`Product.findByIdAndUpdate({ $inc: { stock: item.quantity } })`) executed exactly once for pre-dispatch orders (`reserved && !restored`).
  - Added strict terminal state protection rejecting cancellation attempts on `delivered` and `cancelled` orders (HTTP 400).
  - Enforced mandatory cancellation reasons (`length >= 3`) for store managers and platform administrators.
  - Added transit reconciliation isolation (`requiresReconciliation = true`) for out-for-delivery cancellations, preventing automatic shelf restocking while goods are with couriers.
- **Atomic Stock Reservation & Concurrency (`backend/src/routes/orders.js`)**:
  - Updated `PATCH /api/orders/:orderId/confirm` to authorize both `shop_manager` and `super_admin`.
  - Enforced atomic compare-and-swap decrement with conditional query (`stock: { $gte: item.quantity }`).
  - Added MongoDB transaction session handling and compensatory rollback loops for environment resilience.
- **COD & Rider Workflow Consistency**:
  - Enforced COD collection restrictions (strictly `out_for_delivery`, assigned rider, and duplicate collection guards).
  - Enforced delivery completion prerequisites (`payment.status === 'collected'`).
  - Ensured active rider task list strictly excludes cancelled and delivered orders.
- **Cross-Application Socket.IO Synchronization (`backend/src/services/orderEvents.js`)**:
  - Added direct emission of `order:cancelled` to `user:${riderId}` and persistent rider notifications upon cancellation of assigned deliveries.
  - Added emissions to `user:${customerId}` upon pickup, delivery, and cancellation.
- **Testing & Automated Verification (`backend/test-order-lifecycle-remediation.js`)**:
  - Authored automated 20-scenario test suite with 32/32 passing assertions (100%).
  - Verified 100% pass rates across existing backend model, order, and socket tests.
  - Verified 100% pass rates across customer app, rider app, and admin dashboard suites (including 255/255 dashboard regression assertions and Vite production build).
- **`docs/STAGE_6.2.4_ORDER_LIFECYCLE_INVENTORY_INTEGRITY_REPORT.md`**:
  - Published comprehensive remediation report detailing audit findings, lifecycle state machine, cancellation authorization matrix, concurrency strategy, test evidence, and operational guidelines.

### 1.8 Stage 6.2.5 Customer & Shop Synchronization (November 20, 2026)
- **Authoritative Status Projection & REST Discovery (`backend/src/routes/shops.js`)**:
  - Restored `isAcceptingOrders` and `isActive` to `$geoNear` `$project` and query `.select(...)` across all customer shop discovery routes (`GET /api/shops`, `GET /api/shops/:shopId`).
  - Corrected `sanitizeShop` mapping to preserve authoritative database values rather than defaulting omitted fields to `true`.
- **Administrative vs. Operational Separation**:
  - Formalized `isActive` as administrative activation status controlled exclusively by Super Admins (`PATCH /api/admin/shops/:shopId/status`), guarded by active order checks.
  - Formalized `isAcceptingOrders` as merchant operational status controlled by authorized Shop Managers (`PATCH /api/shops/manage/status`).
  - Protected Super Admin fields (`isActive`, `town`, `manager`, `commissionRate`) against manager edits in `PATCH /api/shops/manage/settings`.
- **Scoped Socket.IO Synchronization (`backend/src/routes/shops.js`, `backend/src/routes/admin.js`, `backend/src/socket.js`)**:
  - Replaced global broadcast emissions with room-scoped delivery: `town:${townId}` (for customers and Super Admins) and `shop:${shopId}` (for shop managers).
  - Authorized `customer` role to join `town:${townId}` rooms for real-time shop operational streaming.
  - Added `town:leave` handler for client room cleanup.
- **Backend Checkout & Quotation Enforcement (`backend/src/routes/orders.js`, `backend/src/routes/slips.js`)**:
  - Enforced shop `isActive` and `isAcceptingOrders` validation in `POST /api/orders` (HTTP 400 with stable explanation).
  - Enforced target shop `isActive` and `isAcceptingOrders` validation in `POST /api/slips` and quotation acceptance `POST /api/slips/:id/accept`.
  - Preserved complete order fulfillment invariance: in-flight orders remain fully accessible, trackable, and fulfillable after subsequent shop closure.
- **Customer Mobile App Real-Time Reactivity & Cart Preservation**:
  - Added set-based subscriber registry (`subscribeToShopStatus` / `notifyShopStatusChange`) in `mobile-app/src/services/shopDiscoveryService.ts`.
  - Updated `NearbyShopCard` to factor `isAcceptingOrders` and `isActive` into availability status pills.
  - Updated `NearbyShopsSection` to subscribe to real-time status changes and update local cards without app restarts.
  - Updated `CartScreen` to display a closed warning banner, preserve cart items, disable checkout CTA in `CartSummary`, and auto-reenable when the store reopens.
  - Updated `CheckoutScreen` with closed store warning banner, disabled `PlaceOrderButton`, and backend error notice handling.
  - Updated `mobile-app/App.js` with authenticated Socket.IO connection, `shop:status_changed` handling, town room joining, and `AppState` `'active'` REST refresh.
- **Testing & Verification (`backend/test-customer-shop-sync.js`)**:
  - Authored automated 12-scenario test suite with 27/27 passing assertions (100%).
  - Verified 100% pass rates across full regression suites (Order Lifecycle 32/32, Shop Orders 9/9, Admin Integration 92/92, Mobile Nearby Shops 40/40, Cart 47/47, Checkout 50/50, Orders 44/44, Slips 49/49, Journeys 19/19, Home 40/40).
  - Validated production bundle compilation via `npm run build` in `admin-dashboard`.
- **`docs/STAGE_6.2.5_CUSTOMER_SHOP_SYNCHRONIZATION_REPORT.md`**:
  - Published comprehensive synchronization report covering audit findings, file modifications, API behavior, room architecture, customer UX state transitions, and test verification evidence.

### 1.9 Stage 6.2.6 Environment & Configuration Readiness (November 20, 2026)
- **Safe `.env.example` Standardization**:
  - Audited and standardized `.env.example` files across all four applications (`backend/`, `mobile-app/`, `rider-app/`, `admin-dashboard/`) with descriptive placeholders and zero leaked credentials.
  - Verified git tracking exclusions: `.gitignore` strictly excludes `.env` and `*.env` while tracking `!*.env.example`.
- **Backend Server & CORS Hardening (`backend/src/server.js`)**:
  - Enabled multi-origin CORS and Socket.IO support: parses comma-separated allowed origins from `CLIENT_ORIGIN` in production, supporting independent portal subdomains.
  - Enriched `GET /api/health` probe: returns service, version (`2.0.0`), timestamp, environment, and database connectivity state (`connected`, `connecting`, `disconnected`) without exposing connection strings or secrets.
  - Explicit host binding to `0.0.0.0` on configurable `PORT` for LAN reachability.
- **Production Authentication & OTP Security (`backend/src/routes/auth.js`)**:
  - In `NODE_ENV=production`, `POST /api/auth/otp/request` strictly strips `demoCode` from responses and requires a configured `SMS_API_KEY`, returning HTTP 503 if unconfigured.
  - In `NODE_ENV=production`, `POST /api/auth/otp/verify` strictly rejects the development demo code `123456`.
  - In `NODE_ENV=development`, preserves demo OTP `123456` for frictionless local and device testing.
- **Optional & Third-Party Service Safe-Failure Modes**:
  - Cloudinary: `isConfigured()` check guards slip uploads; returns clean HTTP 503 if credentials are unconfigured without crashing the server.
  - Firebase / Push: `notificationService.js` safely wraps Socket.IO and handles unconfigured push tokens or offline sockets gracefully.
- **Physical Android Device Testing & Expo Port Isolation**:
  - Formulated comprehensive guide covering LAN IP configuration, Windows Firewall inbound rules for port 5000, and browser reachability testing via `http://<LAN_IP>:5000/api/health`.
  - Established separate Expo ports (`8081` for Customer App, `8082` for Rider App) with `--lan` to eliminate Metro bundler port collisions during concurrent physical device testing.
  - Verified custom font loading with system fallback and `DevDiagnosticsBanner` live connectivity ping.
- **Testing & Verification (`backend/test-env-config-readiness.js`)**:
  - Authored automated test suite with 23/23 passing assertions (100%).
  - Verified 100% pass rates across full regression suites (`test-customer-shop-sync.js` 27/27, `test-order-lifecycle-remediation.js` 32/32, `test-socket-security-remediation.js` 36/36, `test-auth-remediation.js` 23/23).
  - Validated production bundle compilation via `npm run build` in `admin-dashboard` (5.97s, 0 errors).
- **`docs/STAGE_6.2.6_ENVIRONMENT_CONFIGURATION_READINESS_REPORT.md`**:
  - Published authoritative readiness report containing complete environment variable inventory, local setup guide, physical device testing guide, production readiness checklist, and verification evidence.

### 1.10 Stage 6.2.7 Official Pricing Policy & Revenue Model Integration (November 20, 2026)
- **Dual Product Pricing & Schema Hardening (`backend/src/models/Product.js`)**:
  - Added required `retailPrice` (customer amount) and `wholesalePrice` (amount JesFi pays the shop) with `min: 0`.
  - Enforced strict backend validation: `retailPrice >= wholesalePrice` (rejecting loss leaders and invalid pricing with HTTP 400).
  - Maintained backward compatibility by synchronizing `retailPrice` with `price` and `wholesalePrice` with `costPrice`.
  - Added virtual `productMargin` (`retailPrice - wholesalePrice`).
- **Product Management & Customer Discovery APIs (`backend/src/routes/products.js`)**:
  - Updated `sanitizeProduct`: customer-facing product endpoints only expose retail `price`; strictly strip `wholesalePrice`, `costPrice`, and `productMargin`.
  - Updated `formatMerchantProduct`: returns `retailPrice`, `wholesalePrice`, `productMargin`, `price`, `costPrice`.
  - Hardened `POST /api/products` and `PATCH /api/products/:id` to strictly validate `retailPrice >= wholesalePrice >= 0`.
- **Margin-Based Revenue Model & Elimination of 10% Commission (`backend/src/models/Order.js`, `backend/src/routes/orders.js`)**:
  - Order items persist immutable snapshots: `wholesalePrice`, `retailPrice`, `wholesaleTotal`, `retailTotal`, `lineMargin`.
  - Financials persist: `totalRetailValue`, `totalWholesaleValue`, `totalProductMargin`, `shopPayoutAmount: totalWholesaleValue`, `platformNetProfit: totalProductMargin`, `platformCommissionAmount: totalProductMargin`, `platformCommissionRate: 0`.
  - Eliminated legacy 10% commission deduction on new orders; shop payable is strictly `totalWholesaleValue`.
  - Updated `sanitizeOrderForCustomer`: customers only see retail prices; wholesale prices, item margins, and internal financials are stripped.
- **Road Distance Delivery Fee Service Boundary (`backend/src/services/deliveryPricingService.js`)**:
  - Rate constant: `DELIVERY_RATE_PER_KM = 8` (₹8 per km one-way).
  - Multi-provider resolution: OSRM (`ROUTING_SERVICE_URL`) and Google Maps (`GOOGLE_MAPS_API_KEY`).
  - Standardized road tortuosity fallback (1.25 urban Kerala factor) when unconfigured, reporting `isConfigured: false` and `isFallback: true`.
  - Eliminated legacy fixed ₹35 delivery fee and `subtotal >= 799 ? 0 : 35` free delivery threshold.
  - Added `GET /api/orders/delivery-fee` preview endpoint.
- **Shopping Slip Quotations & Conversions (`backend/src/models/ShoppingSlip.js`, `backend/src/routes/slips.js`)**:
  - Quoted items persist `wholesalePrice`, `retailPrice`, `wholesaleTotal`, `retailTotal`, `lineMargin`.
  - Quotation calculates delivery fee via `deliveryPricingService.calculateDeliveryFee(shop.location, slip.deliveryAddress)`, eliminating legacy free delivery threshold and fixed ₹35.
  - Slip acceptance converts quotation into order lines preserving exact agreed prices and records margin-based financials.
  - `sanitizeSlipForCustomer` strips wholesale prices and margins from customer slip views.
- **Admin Dashboard & Shop Manager Portals (`admin-dashboard/`)**:
  - `ProductModal.jsx`: Separate inputs for Retail Price and Wholesale Price with live margin preview and validation (`retail >= wholesale`).
  - `Products.jsx`: Table displays Retail Price, Wholesale Price, and Product Margin.
  - `OrderDetailsModal.jsx`: Super Admin views Retail Subtotal, Wholesale Total, JesFi Margin, and Delivery Fee; Shop Manager views Retail Total, Wholesale Payable, and Delivery Fee.
  - `QuotationBuilderModal.jsx`: Displays ₹8/km road route delivery fee indicator.
- **Mobile Customer App Cart & Checkout Alignment (`mobile-app/`)**:
  - `CartSummary.tsx`: Updated badge to reflect ₹8/km road route policy.
  - `checkoutService.ts`: Added `getDeliveryFeePreview()` calling `/orders/delivery-fee`.
  - `CheckoutOrderSummary.tsx`: Displays distance badge `${distanceKm} km · ₹8/km`.
  - `CheckoutScreen.tsx`: Dynamically fetches and displays distance-based delivery fee when store and address coordinates are selected.
- **Testing & Verification (`backend/test-pricing-policy.js`)**:
  - Authored automated test suite with 36/36 passing assertions (100%).
  - Verified 100% pass rates across regression suites (`test-env-config-readiness.js` 23/23, `test-customer-shop-sync.js` 27/27, `test-order-lifecycle-remediation.js` 32/32, `test-socket-security-remediation.js` 36/36, `test-models.js` 44/44, `test-shop-slips.js` 10/10).
  - Validated production bundle compilation via `npm run build` in `admin-dashboard` (6.49s, 0 errors).
- **`docs/STAGE_6_2_7_PRICING_POLICY_IMPLEMENTATION_REPORT.md`**:
  - Published comprehensive implementation report detailing audit findings, dual pricing schema, margin revenue model, road delivery fee service boundary, quotation alignment, and verification evidence.

### 1.11 Stage 6.2.7A Mappls In-App Maps, Live Rider Tracking, Shortest Route & Delivery Pricing Integrity (November 20, 2026)
- **Mappls In-App Maps & External Redirect Elimination (`mobile-app/`, `rider-app/`)**:
  - Embedded `MapplsInAppMap.tsx` in Customer App tracking view (`TrackingMap.tsx`) and `RiderMapplsMap` in Rider App delivery details (`DeliveryDetailsScreen.tsx`).
  - Completely eliminated all external navigation application redirects (`Linking.openURL` / Google Maps and Apple Maps deep links) across order tracking and delivery screens.
  - Provided interactive in-app controls: zoom level adjustment, recenter on delivery destination or live rider, and telemetry summary badges.
- **Live Rider Tracking & Socket Hardening (`backend/src/services/location.js`, `backend/src/socket.js`, `OrderTrackingScreen.tsx`)**:
  - Dual transport transmission with Socket.IO primary and automatic REST fallback.
  - Added `heading` (0-360 degrees) and `speed` (m/s) to `riderLocation` subdocument in `backend/src/models/Order.js`.
  - Rejection of null island coordinates `(0, 0)` and invalid coordinates with HTTP 400.
  - Out-of-order coordinate timestamp protection: backend and frontend reject older/duplicate coordinates where `newTimestamp <= existingTimestamp`.
  - Stale GPS freshness indicator: Customer App activates visual stale warning badge after 45 seconds without fresh rider coordinates.
  - Reconnection recovery: Customer App queries backend REST API (`/api/orders/:orderId`) to restore ground truth when recovering from reconnecting/disconnected to live state.
  - Scoped socket emissions: `rider:location_updated` is broadcast exclusively to authorized order room (`order:{orderId}`) and customer room (`user:{customerId}`).
- **Mappls Shortest Road Route & Dijkstra Analysis (`backend/src/services/deliveryPricingService.js`, `backend/src/routes/orders.js`)**:
  - Configured Mappls Advanced Driving Route API with parameter `rtype=1` (shortest road distance).
  - Documented algorithmic transparency: commercial engines use Contraction Hierarchies / Multi-Level Dijkstra on pre-processed proprietary Indian road graph data; JesFi queries Mappls shortest road route directly without flawed client straight-line approximations.
  - Added authorized endpoint `GET /api/orders/:orderId/route` returning shortest route geometry, distance in km, and duration in minutes.
- **Strict Delivery Pricing Policy & Zero Fallback Boundary (`backend/src/services/deliveryPricingService.js`)**:
  - Enforced `deliveryFee = oneWayRoadDistanceInKm * ₹8` strictly based on Mappls road routing distance.
  - Permanently eliminated straight-line Haversine and 1.25 tortuosity fallbacks. If Mappls credentials are unconfigured or external requests fail, order creation and quotation fail with HTTP 503 (`ROUTING_SERVICE_UNCONFIGURED` / `ROUTING_SERVICE_UNAVAILABLE`).
  - Clamped identical coordinates (zero distance) to minimum 0.1 km (fee ₹0.80).
- **Financial Separation: Customer Fee vs Rider Payout**:
  - Decoupled `deliveryFee` (customer revenue) from `financials.riderPayoutAmount` (delivery partner earnings).
  - `riderPayoutAmount` is initialized to 0 and `financials.riderPayoutStatus` to `'pending_policy'` during order creation and quotation acceptance.
- **Testing & Verification (`backend/test-mappls-routing-tracking.js`)**:
  - Authored automated test suite with 23/23 passing assertions (100%).
  - Verified 100% pass rates across full regression suites (`test-pricing-policy.js` 35/35, `test-order-lifecycle-remediation.js` 32/32, `test-customer-shop-sync.js` 27/27, `test-socket-security-remediation.js` 36/36, `test-env-config-readiness.js` 23/23).
  - Validated zero TypeScript compilation errors in `mobile-app` and `rider-app` (`npx tsc --noEmit`).
  - Validated production bundle compilation via `npm run build` in `admin-dashboard` (5.72s, 0 errors).
- **`docs/STAGE_6_2_7A_MAPPLS_IN_APP_MAPS_AND_ROUTING_REPORT.md`**:
  - Published comprehensive audit and implementation report detailing in-app map architecture, Mappls shortest route analysis, zero-fallback pricing policy, financial decoupling, 23-scenario verification matrix, and physical Android device testing instructions.

### 1.12 Stage 6.2.7B Customer App Mappls Native Android SDK Integration (November 20, 2026)
- **Continuous Native Generation (CNG) & Expo Config Plugin (`mobile-app/plugins/withMappls.js`)**:
  - Authored custom Expo Config Plugin to resolve Mappls npm distribution packaging gap.
  - Automatically stages binary license files (`app1795156535721i1870528295.a.conf` and `app1795156535721i1870528295.a.olf`) from `mobile-app/mappls/android/` into `android/app/` during prebuild without altering binary contents.
  - Injects Mappls Maven repository (`https://maven.mappls.com/repository/mappls/`) into `allprojects` and `buildscript` repositories.
  - Adds mandatory Android permissions (`ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `INTERNET`, `ACCESS_NETWORK_STATE`).
  - Implements `buildStagingDirectory` path redirection to prevent Windows MAX_PATH / Ninja infinite regeneration loops.
- **Expo App Configuration & EAS Profile (`mobile-app/app.json`, `mobile-app/eas.json`)**:
  - Verified registered package name is strictly `com.jesfi.grocery`.
  - Registered `"./plugins/withMappls"` in `"plugins"` array.
  - Configured `eas.json` with `"development": { "developmentClient": true, "distribution": "internal" }`.
  - Aligned dependencies to `mappls-map-react-native@2.0.3`, `expo-dev-client@~6.0.21`, and `prop-types@15.8.1`.
- **Native Android Compilation & Debug APK Output (`mobile-app/android/`)**:
  - Executed clean prebuild and verified Mappls Gradle task `:mappls-map-react-native:generateDebugMapplsRes` parses `.a.olf`, encodes `mappls_olf_data` in `values.xml`, and writes `mappls-conf.txt` to assets.
  - Built `:mappls-map-react-native:assembleDebug` and `:app:assembleDebug` with Gradle 8.14.3 and Java 21 (`BUILD SUCCESSFUL in 6m 3s`, 341 tasks).
  - Produced `mobile-app/android/app/build/outputs/apk/debug/app-debug.apk` (197.6 MB / 188.5 MiB).
- **In-App Native Map Component Dual-Mode Integration (`mobile-app/src/components/MapplsInAppMap.tsx`)**:
  - Wired native `MapView`, `Camera`, `PointAnnotation`, `ShapeSource`, and `LineLayer` components when native module is detected on Android.
  - Implemented smooth camera coordinate centering and animated following.
  - Kept high-fidelity vector simulation as automatic zero-crash fallback for Expo Go and non-native runtimes.
- **Testing & Verification (`mobile-app/test-customer-mappls-android-integration.js`)**:
  - Authored automated test suite with 13/13 passing assertions (100%).
  - Verified 100% pass rates across full regression suites (`test-tracking-screen.js` 39/39, `test-mappls-routing-tracking.js` 23/23, `test-pricing-policy.js` 35/35, `test-order-lifecycle-remediation.js` 32/32, `test-customer-shop-sync.js` 27/27).
  - Validated zero TypeScript compilation errors in `mobile-app` (`npx tsc --noEmit`).
- **`docs/STAGE_6_2_7B_CUSTOMER_MAPPLS_ANDROID_INTEGRATION_REPORT.md`**:
  - Published comprehensive integration report detailing audit findings, config plugin implementation, Windows path resolution, native APK generation, 19-scenario verification matrix, and physical Android device testing instructions.

### 1.13 Stage 6.2.7C Mappls Invalid Configuration Runtime Fix (November 20, 2026)
- **Forensic Diagnosis & Root Cause Identification**:
  - Identified cause of runtime exception `java.lang.IllegalStateException: You are using Invalid Configuration. Please check your Package Name / App Fingerprint` inside `MapplsInitialiser.validateOlf()`.
  - Audited APK signing certificate using `apksigner` and determined debug APK was signed with default Android debug keystore SHA-256 (`fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`).
  - Audited EAS cloud credentials and determined Mappls licensing file (`app1795156535721i1870528295.a.olf`) was registered against EAS Production keystore SHA-256 (`3da82826cca0c8b934167bc575a8cdda131403ccc47d71c649329e0feb169552`).
- **Automated EAS Keystore Provisioning Script (`mobile-app/scripts/setup-eas-signing.js`)**:
  - Authored standalone Node.js utility connecting to EAS GraphQL API to download the authentic JKS keystore (`eas-production.keystore`) and generate local `key.properties`.
  - Registered `"eas:setup-signing": "node scripts/setup-eas-signing.js"` in `mobile-app/package.json`.
  - Added strict git exclusion rules in `.gitignore` and `mobile-app/.gitignore` (`*.keystore`, `*.jks`, `credentials/`, `key.properties`) ensuring zero credentials leakage.
- **Dynamic Gradle Signing Configuration & Plugin Repeatability**:
  - Updated `mobile-app/android/app/build.gradle` `signingConfigs.debug` to dynamically detect and load `key.properties`.
  - Extended Expo Config Plugin `mobile-app/plugins/withMappls.js` with `withAppBuildGradle` and `withDangerousMod` credential staging so that future CNG prebuilds (`npx expo prebuild --clean`) automatically maintain custom signing.
- **Clean Build & Runtime Verification**:
  - Rebuilt debug APK (`:app:assembleDebug`) in 30s. Verified via `apksigner` that APK SHA-256 is strictly `3da82826cca0c8b934167bc575a8cdda131403ccc47d71c649329e0feb169552` (exact match).
  - Uninstalled old incompatible build and deployed rebuilt APK to Android emulator (`emulator-5554`).
  - Connected Metro bundler and confirmed in logcat that Mappls native C++ libraries (`libmappls-gl.so`, `libmappls-core-native-lib.so`, `libmappls-lms-native-lib.so`) and all React Native view managers initialized without throwing `IllegalStateException`.
- **Testing & Verification (`mobile-app/test-mappls-invalid-configuration-fix.js`)**:
  - Authored automated test suite with 21/21 passing assertions (100%).
  - Verified 100% pass rates across full regression suites (`test-customer-mappls-android-integration.js` 13/13, `test-tracking-screen.js` 39/39, `test-mappls-routing-tracking.js` 23/23, `test-pricing-policy.js` 35/35). Total: 131/131 passing assertions.
- **`docs/STAGE_6_2_7C_MAPPLS_INVALID_CONFIGURATION_FIX_REPORT.md`**:
  - Published comprehensive remediation report detailing fingerprint comparison matrix, root cause, Option A implementation, APK signing verification, emulator runtime logs, and physical device instructions.

---

## 0. Version 1.0.0 Base Platform Foundation Milestone Completed (November 20, 2026)

### 0.1 Summary of Foundation Completion
- **Milestone Reached**: All foundational capabilities of the JesFi hyperlocal grocery delivery system are implemented, tested, and operational across Customer Mobile App, Rider Mobile App, Shop Manager Web, Super Admin Web, and Backend Services.
- **Authoritative Mappls Road Routing**: Complete integration of Mappls Advanced Routing REST API (`route.mappls.com`) strictly enforcing the ₹8/km one-way shortest road pricing policy (`rtype=1`) with zero Haversine/estimated distance fallbacks.
- **Native Android SDK Integration**: Embedded in-app Mappls vector map on physical Android devices (`mappls-map-react-native@2.0.3` + Android Native SDK `1.0.8`) with verified EAS Production Keystore signature (`SHA-256: 3da82826...`) and binary license files (`.a.conf` / `.a.olf`).
- **Native Method Guard Engine (`patch-mappls.js`)**: Eliminated unprovisioned license runtime exceptions (`Method not Provisioned`) for traffic methods and logo gravity, while maintaining required official Mappls branding at bottom-left.
- **Bidirectional Telemetry**: Real-time Socket.IO GPS streaming with sequence validation, 45-second stale GPS safety detection, and 10-second route recalculation throttling.
- **Verification**: 100% of automated test suites passed (15/15 Mappls runtime, 39/39 live tracking, 46/46 rider workflow, 0 TypeScript compiler errors) and successful Gradle APK compilation (`BUILD SUCCESSFUL in 42s`).
- **Documentation Master Deliverable**: [JESFI_V1_COMPLETION_MAPPLS_INTEGRATION_AND_V2_ROADMAP.md](file:///c:/Users/ASUS/Downloads/JesFi-Android-Delivery-Updated/JesFi-Android-Delivery/docs/JESFI_V1_COMPLETION_MAPPLS_INTEGRATION_AND_V2_ROADMAP.md) and interactive visual dashboard [jesfi_v1_system_dashboard.html](file:///c:/Users/ASUS/Downloads/JesFi-Android-Delivery-Updated/JesFi-Android-Delivery/docs/jesfi_v1_system_dashboard.html).

---

## 2. Version 1.0.0 Archive (Legacy Single Dark Store Alignment)
*(Archived history of Task 1.1 through 1.3.7 addressing initial COD-only single-hub inventory reconciliation and role alignment before the district multi-store pivot).*
