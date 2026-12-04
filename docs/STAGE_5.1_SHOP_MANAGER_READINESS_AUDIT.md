# JesFi Version 2.0 — Stage 5.1 Audit Report
## Shop Manager Dashboard Readiness Audit & Implementation Plan

**Audit Date:** November 19, 2026  
**Audited Subsystems:** `admin-dashboard/` (Operations Web Dashboard) & `backend/` (Shared Node/Express/MongoDB API)  
**Associated Subsystems:** `mobile-app/` (Customer App) & `rider-app/` (Delivery Partner App)  
**Status:** COMPLETE (Planning & Readiness Audit Only — No Dashboard Source Changes)  
**Next Phase:** Stage 5.2 (Shop Manager Dashboard Foundation & Scoped Layout — Awaiting Approval)  

---

## 1. Authoritative Architecture & Tenancy Topology

JesFi Version 2.0 is an enterprise multi-store hyperlocal grocery delivery platform operating on strict hierarchical tenancy:

```
[District: Kozhikode]
  ├── [Town 1: Central Town]
  │     ├── [Shop A: Central Supermarket (Grocery)]  <-- Managed by Shop Manager A
  │     ├── [Shop B: City Bakers (Bakery)]           <-- Managed by Shop Manager B
  │     └── [Town 1 Fleet: Rider R1, Rider R2]       <-- Assigned only to Town 1 Orders
  ├── [Town 2: North Town]
  │     ├── [Shop C: North Town Dairy (Dairy)]       <-- Managed by Shop Manager C
  │     └── [Town 2 Fleet: Rider R3]                 <-- Assigned only to Town 2 Orders
  ├── [Town 3: South Town]
  └── [Town 4: East Town]
```

### 1.1 Four Authoritative System Roles
1. **`customer`**: Browses shops in designated town, creates cart/orders, uploads slips, pays COD.
2. **`rider`**: Delivery partner assigned to orders within their designated town; updates pickup, COD collection, GPS location, and delivery completion.
3. **`shop_manager`**: Merchant operator bound to a single merchant shop (`user.shop`) and town (`user.town`). Manages shop inventory, confirms orders, prepares items, commits delivery time, assigns town riders, and processes shopping slips.
4. **`super_admin`**: Platform administrator managing towns, merchant shops, user accounts, platform-wide order administration, COD deposit reconciliation, and financial analytics.

> [!IMPORTANT]
> **Strict Anti-Regression Rule**: Single-dark-store assumptions from JesFi V1 (such as "Dark Store 01", un-scoped `/api/orders`, and global rider assignments) are strictly obsolete and must not be reintroduced into the web portal.

---

## 2. Existing Admin Dashboard Codebase Audit

### 2.1 Repository Structure (`admin-dashboard/`)
The `admin-dashboard/` workspace currently consists of an early single-page Vite/React prototype:

```
admin-dashboard/
├── .env.example              # VITE_API_URL, VITE_SOCKET_URL
├── index.html                # Vite entry HTML
├── package.json              # React 18.3.1, Vite 6.1.0, Tailwind CSS 3.4.17, Socket.IO Client 4.8.1, Lucide React 0.475.0
├── postcss.config.js
├── tailwind.config.js
├── vite.config.js
└── src/
    ├── App.jsx               # Monolithic 362-line prototype component
    ├── index.css             # Tailwind base/components/utilities
    └── main.jsx              # React 18 root render
```

### 2.2 Screen & Component Inventory

| Major Screen / Module | Current Implementation State | Backend Connectivity | Key Findings & Deficiencies |
| :--- | :--- | :--- | :--- |
| **Authentication / Login Screen** | Partially Implemented (UI in `App.jsx`) | Broken for V2 Roles | • Calls `POST /api/auth/login`.<br>• Hardcoded validation: `if (data.user.role !== 'admin') throw Error(...)`.<br>• **Breaks immediately** because V2 roles are `super_admin` and `shop_manager`.<br>• No role-based routing or redirect logic. |
| **Portal Header & Brand Layout** | UI-only (Prototype in `App.jsx`) | Mock / Static | • Hardcoded header badge: `"Dark Store 01"`.<br>• Displays `user.name` and `user.role`.<br>• Lacks shop name, category, town identity, or live store operating status. |
| **Live Orders Tab** | Legacy V1 Prototype | Non-functional with V2 | • Calls `GET /api/orders` (un-scoped endpoint).<br>• Attempts status transitions via `PATCH /orders/:id/status` with body `{ status, riderId }`.<br>• Does not match V2 canonical lifecycle (`/confirm`, `/preparing`, `/ready`, `/assign-rider`).<br>• Missing customer instructions, itemized breakdown, and status progression guards. |
| **Shopping Slips Tab** | Legacy V1 Prototype | 403 Forbidden for Managers | • Calls `GET /api/slips` (which is restricted to `super_admin` only).<br>• Uses basic browser `prompt()` for item name and price.<br>• Calls `PATCH /slips/:id/quote` (restricted to `super_admin`).<br>• Missing split-screen digitized quotation builder and catalog search. |
| **Active Fleet Tab** | Basic Table in `App.jsx` | Read-only | • Calls `GET /api/auth/riders`.<br>• Displays static table with hardcoded status badge `"Active & Available"`.<br>• No map, no GPS coordinates, and no live assignment capacity. |
| **Product / Inventory Management** | **Not Implemented** | None in Dashboard | • No catalog view, no stock update UI, no price editor, no Cloudinary image upload. |
| **Order Details Modal / Drawer** | **Not Implemented** | None in Dashboard | • Cannot view full order metadata, timestamps, delivery notes, or financial lines. |
| **Shop Operations & Settings** | **Not Implemented** | None in Dashboard | • Cannot toggle shop operating hours or active status. |
| **Financial & Settlement Overview**| **Not Implemented** | None in Dashboard | • No shop payout summary, gross value, or COD collection tracking. |
| **Super Admin Management Screens**| **Not Implemented** | None in Dashboard | • No town CRUD, shop CRUD, manager user onboarding, or platform P&L screens. |

---

## 3. Shop Manager Backend API & Authorization Inventory

The backend codebase (`backend/src/`) was audited to catalog all endpoints, middleware guards, payloads, and response structures available for `shop_manager`.

### 3.1 Backend Endpoints Available for `shop_manager`

| Endpoint | Method | Middleware Guard | Request Payload | Response Structure | Multi-Store Tenancy Enforcement |
| :--- | :---: | :--- | :--- | :--- | :--- |
| `/api/auth/login` | `POST` | Public | `{ email, password }` | `{ token, user: { id, name, email, role, shop, town } }` | Resolves user record, populates `shop` & `town`, generates 7-day JWT with `{ sub, role, shop, town }`. |
| `/api/auth/me` | `GET` | `auth` | None | `{ id, name, email, role, shop, town, addresses }` | Returns authenticated user context directly from DB record. |
| `/api/auth/riders` | `GET` | `auth, allow('super_admin', 'shop_manager')` | Query: `?townId=` (optional) | Array of `{ _id, name, email, phone, town, isActive }` | Defaults to `req.user.shop.town` if `townId` not specified. *(Security finding below)* |
| `/api/products` | `POST` | `auth, allow('super_admin', 'shop_manager')` | `{ name, category, description, unit, price, costPrice, stock, image, isAvailable }` | `{ success: true, data: Product }` | Strictly forces `product.shop = req.user.shop._id` and `product.town = shop.town`. Client-provided shop ID is ignored. |
| `/api/products/:id` | `PATCH` | `auth, allow('super_admin', 'shop_manager')` | Partial product fields (price, stock, etc.) | `{ success: true, data: Product }` | Validates `product.shop.toString() === managerShopId.toString()`. Rejects tampering with `shop` or `town`. |
| `/api/products/:id` | `DELETE`| `auth, allow('super_admin', 'shop_manager')` | None | `{ success: true, message }` | Validates `product.shop.toString() === managerShopId.toString()`. |
| `/api/uploads/product` | `POST` | `auth, allow('super_admin', 'shop_manager')` | `multipart/form-data` with `image` buffer | `{ secure_url, public_id, format, bytes, shop }` | Validates `req.user.shop`. Rejects client request if `req.body.shopId !== req.user.shop`. Uploads to Cloudinary folder `jesfi/products`. |
| `/api/orders/shop` | `GET` | `auth, allow('shop_manager')` | Query: `?status=&page=&limit=` | `{ success: true, data: Order[], pagination }` | Strictly filters `{ shop: managerShopId }`. Populates customer, rider, and town. |
| `/api/orders/:orderId` | `GET` | `auth` | None | `{ success: true, data: Order }` | If `shop_manager`, verifies `order.shop.equals(managerShopId)`; otherwise returns `403 Access denied`. |
| `/api/orders/:orderId/confirm` | `PATCH` | `auth, allow('shop_manager')` | None | `{ success: true, message, data: Order }` | Validates `order.shop === managerShopId`. Executes inside MongoDB session transaction. Atomically checks & decrements stock for every item. Transitions to `confirmed`, sets `inventory.reserved = true`, emits `orderConfirmed`. |
| `/api/orders/:orderId/preparing` | `PATCH` | `auth, allow('shop_manager')` | None | `{ success: true, message, data: Order }` | Validates `order.shop === managerShopId`. Requires `status === 'confirmed'`. Transitions to `preparing`, emits `orderPreparing`. |
| `/api/orders/:orderId/ready` | `PATCH` | `auth, allow('shop_manager')` | `{ estimatedDeliveryMinutes: number }` | `{ success: true, message, data: Order }` | Validates `order.shop === managerShopId`. Requires status in `['confirmed', 'preparing']`. Commits `estimatedDeliveryMinutes` & `estimatedDeliveryAt`. Transitions to `ready_for_pickup`, emits `orderReady`. |
| `/api/orders/:orderId/assign-rider` | `PATCH` | `auth, allow('shop_manager')` | `{ riderId: string }` | `{ success: true, message, data: Order }` | Validates `order.shop === managerShopId`. Validates rider is active with role `'rider'`. **Enforces town isolation**: `rider.town.toString() === order.town.toString()`. Emits `orderRiderAssigned`. |

### 3.2 Real-Time Socket.IO Infrastructure (`backend/src/socket.js`)
- **Auto-Join on Connect**: Authenticated socket middleware resolves user from JWT. If `user.role === 'shop_manager' && user.shop`, the socket automatically joins `shop:${shopId}` room.
- **Room Subscriptions**:
  - `order:join`: Shop Manager can join `order:${orderId}` if `order.shop.equals(managerShopId)`.
  - `shop:join`: Shop Manager can join `shop:${shopId}` if `managerShopId === shopId`.
- **Broadcast Events Emitted to `shop:${shopId}`**:
  - `order:created` / `shop:new_order` (New customer order placed).
  - `order:confirmed` (Store confirmed & inventory reserved).
  - `order:preparing` (Store started packing).
  - `order:ready` (Store marked ready with committed delivery time).
  - `order:rider_assigned` (Rider assigned to order).
  - `order:picked_up` (Rider confirmed store pickup).
  - `order:delivered` (Rider delivered order & collected COD).
  - `order:cancelled` (Order cancelled).

---

## 4. Shop Manager Capability & Gap Matrix

| Feature Module | Backend API Support | Frontend Dashboard State | Status & Gap Analysis |
| :--- | :---: | :---: | :--- |
| **A. Dashboard Overview** | **Partial** | **Not Implemented** | Backend has `GET /api/orders/shop` to count orders by status in memory, but no dedicated `/api/shops/stats` endpoint. Frontend has no overview card UI. |
| **B. Product Management** | **Partial** | **Not Implemented** | Backend has `POST /products`, `PATCH /products/:id`, `DELETE /products/:id`, and `POST /uploads/product`. **Gap:** `GET /api/products` is customer-only (filters `isAvailable: true, stock > 0` and strips `costPrice`). Shop Manager needs a merchant listing endpoint (`GET /api/products/merchant`) to view and manage out-of-stock and inactive products. |
| **C. Order Management** | **High** | **Legacy Prototype** | Backend has full lifecycle APIs (`/confirm`, `/preparing`, `/ready`). **Gap:** No order rejection/cancellation endpoint for `shop_manager` when out of stock or unable to fulfill. Dashboard UI needs rebuild for V2 lifecycle tabs and order drawer. |
| **D. Shopping Slip Management** | **Defect / Blocked** | **Legacy Prototype** | **Critical Defect:** Backend `GET /api/slips` and `PATCH /api/slips/:id/quote` require `allow('super_admin')`. `shop_manager` is rejected with 403. Backend must be updated to allow `shop_manager` scoped to `req.user.shop`. Dashboard needs split-screen slip digitizer. |
| **E. Rider Assignment** | **High** | **Partial** | Backend enforces town-match and emits `orderRiderAssigned`. Dashboard has basic rider table but lacks one-click assignment dialog from order card. |
| **F. Shop Operations & Financials** | **Partial** | **Not Implemented** | Orders record `financials` (commission, shop payout, delivery fee) and `payment` (COD status). **Gap:** No shop profile edit endpoint (to update operating hours or contact phone), and no shop-level settlement report. |

---

## 5. Security & Data-Isolation Findings

### 5.1 Verified Strong Security Protections
1. **Order Boundary Enforcement**: `GET /api/orders/shop` strictly queries `{ shop: req.user.shop }`. Cross-shop order viewing is rejected at the database query level.
2. **Order Lifecycle Ownership**: Every lifecycle endpoint (`/confirm`, `/preparing`, `/ready`, `/assign-rider`) explicitly verifies `order.shop.toString() === managerShopId.toString()`. A Shop Manager attempting to manipulate another shop's order receives `403 Forbidden`.
3. **Atomic Stock Decrement**: Order confirmation executes in a MongoDB multi-document session transaction. It checks `{ stock: { $gte: item.quantity } }` and conditionally decrements. Insufficient stock immediately aborts the transaction with `409 Conflict`.
4. **Town Fleet Isolation**: `PATCH /orders/:orderId/assign-rider` explicitly enforces `rider.town.toString() === order.town.toString()`. Shop managers cannot assign riders from other towns.
5. **Product Creation Guard**: `POST /api/products` ignores any client-supplied `shop` or `town` payload for `shop_manager` and forcibly binds `req.user.shop` and `shop.town`.

### 5.2 Identified Security Vulnerabilities & Tenancy Gaps
1. **Town Override Leak in Rider Listing (`GET /api/auth/riders`)**:
   - In `backend/src/routes/auth.js` line 264:
     ```js
     if (req.query.townId) {
       filter.town = req.query.townId;
     } else if (req.user.role === 'shop_manager' && req.user.shop && req.user.shop.town) {
       filter.town = req.user.shop.town;
     }
     ```
   - **Vulnerability**: If a malicious `shop_manager` sends `?townId=<other_town_id>`, line 264 overrides the filter, allowing them to enumerate active delivery partners in another town.
   - **Remediation**: Restrict `req.query.townId` to `super_admin`. For `shop_manager`, force `filter.town = req.user.shop.town`.
2. **Shopping Slip Role Lockout (`backend/src/routes/slips.js`)**:
   - `GET /api/slips` and `PATCH /api/slips/:id/quote` are guarded by `allow('super_admin')`.
   - In JesFi V2, customer shopping slips specify a target merchant shop (`slip.shop`). A Shop Manager is currently unauthorized to view or quote slips assigned to their shop.
   - **Remediation**: Expand authorization to `allow('super_admin', 'shop_manager')` and enforce `filter.shop = req.user.shop` for managers.
3. **Missing Shop Manager Order Rejection Endpoint**:
   - If a customer places an order that the shop cannot fulfill (e.g. physical store stock exhausted or power outage), the manager cannot reject the order. `PATCH /:orderId/cancel` is customer-only.
   - **Remediation**: Provide `PATCH /api/orders/:orderId/reject` for `shop_manager` with required cancellation reason.

---

## 6. Mock Data & Incomplete Functionality Inventory

1. **Hardcoded Dark Store Identity**: `admin-dashboard/src/App.jsx` line 155 renders static text `"Dark Store 01"`. Must be replaced with dynamic `user.shop.name` and town name.
2. **Broken Role Check**: `App.jsx` line 44 checks `user.role !== 'admin'`, causing instant authentication failure for both `super_admin` and `shop_manager`.
3. **Legacy Status PATCH Route**: `App.jsx` line 93 calls `PATCH /orders/${orderId}/status` with `{ status, riderId }`, which does not exist in the V2 backend router.
4. **Window Prompt Slip Quotation**: `App.jsx` line 309 uses browser `prompt()` to capture item name and price, creating single dummy item quotations without catalog validation or quantity tracking.
5. **Absence of Client Routing**: `admin-dashboard/` has no router package installed. It manages state via a single top-level `useState('orders')`.

---

## 7. Recommended Dashboard Architecture

### 7.1 Architectural Decision: Single Unified Portal vs. Separate Merchant App
We evaluated whether to build a separate `merchant-dashboard/` or maintain a unified `admin-dashboard/`:

| Dimension | Option A: Separate `merchant-dashboard/` | Option B: Unified `admin-dashboard/` with Role-Based Routing (Recommended) |
| :--- | :--- | :--- |
| **Build & Tooling** | Duplicate Vite, Tailwind, package configs, port management. | Single build pipeline, single repository workspace, shared Tailwind tokens. |
| **Code Reuse** | Duplicated API client, Socket.IO wrapper, design tokens, badges. | Shared UI primitives (`Card`, `Badge`, `Button`, `Modal`, `Table`), shared auth context. |
| **Maintenance** | Two separate web deployments and maintenance cycles. | Single web deployment with sub-paths (`/admin/*` and `/shop/*`). |
| **Super Admin Impersonation / Oversight** | Super admin must log into separate portal to view shop view. | Super admin can easily inspect shop-specific views directly. |
| **Access Control** | Hard filesystem boundary. | Protected route wrappers (`<RequireRole role="shop_manager">`) + strict backend API guards. |

### 7.2 Architectural Recommendation
**Adopt Option B: Unified Multi-Role Dashboard with Scoped Routing.**  
Structure `admin-dashboard/` into clean, isolated modules:

```
admin-dashboard/src/
├── api/
│   ├── client.js             # Centralized Axios/fetch client (JWT injection, 401 interceptor)
│   ├── auth.js               # Login, me, logout
│   ├── orders.js             # Shop orders, confirm, prepare, ready, assign-rider
│   ├── products.js           # Merchant product CRUD & image uploads
│   └── slips.js              # Shop shopping slip queries & quotation builder
├── context/
│   ├── AuthContext.jsx       # User context, role, assigned shop/town, logout
│   └── SocketContext.jsx     # Socket.IO connection, room management, audio alerts
├── components/
│   ├── common/               # JesFi branded primitives (Button, Card, Badge, Modal, Input)
│   ├── layout/               # AppLayout, Sidebar, Header (Shop identity / status)
│   └── orders/               # OrderCard, OrderDetailModal, RiderAssignModal
├── pages/
│   ├── auth/
│   │   └── Login.jsx         # Unified login with role-based redirection
│   ├── shop/                 # SHOP MANAGER SCREENS
│   │   ├── Overview.jsx      # Module A: Shop KPI metrics & active queue
│   │   ├── Products.jsx      # Module B: Catalog & inventory control
│   │   ├── Orders.jsx        # Module C: Live order processing board
│   │   ├── Slips.jsx         # Module D: Shopping slip digitizer
│   │   ├── Riders.jsx        # Module E: Town fleet status & dispatch
│   │   └── Settings.jsx      # Module F: Shop profile & operating hours
│   └── admin/                # SUPER ADMIN SCREENS (Preserved for Admin scope)
│       ├── Dashboard.jsx
│       ├── Towns.jsx
│       ├── Shops.jsx
│       └── Finance.jsx
├── routes/
│   ├── AppRoutes.jsx         # React Router config
│   └── RoleGuard.jsx         # Strict RBAC route protection
├── App.jsx
└── main.jsx
```

---

## 8. Unresolved Business Decisions Requiring Owner Sign-Off

The following operational and commercial policies require explicit owner decision before final implementation:

1. **Order Rejection & Cancellation Policy**:
   - When a Shop Manager rejects an order, does the system immediately cancel the order and send an SMS/Push notification to the customer?
   - Is a mandatory rejection reason required (e.g. `out_of_stock`, `shop_busy`, `unfulfillable_item`)?
2. **Inventory Reservation Timing**:
   - JesFi V2 deducts stock on Shop Manager *confirmation* (`PATCH /confirm`). Pending orders do not hold stock.
   - If two customers place orders for the final unit of milk simultaneously, the first shop confirmation succeeds, and the second aborts with `INSUFFICIENT_STOCK`. Is this acceptable, or should pending orders hold stock for a 10-minute grace window?
3. **Manual Store Open/Closed Override**:
   - `Shop.operatingHours` defines fixed daily hours (`opensAt: '08:00'`, `closesAt: '21:00'`).
   - Can the Shop Manager toggle a manual "Temporarily Busy / Paused" switch during high rush hours, preventing new customer orders without deactivating the entire shop record?
4. **Commercial Defaults & Delivery Fee Absorption**:
   - Existing code defaults: 10% platform commission, ₹35 delivery fee, free delivery on orders $\ge$ ₹799.
   - When a customer qualifies for free delivery ($\ge$ ₹799), does the platform or the merchant absorb the ₹35 delivery fee?
   - Owner confirmation is required before displaying net merchant payout figures.
5. **COD Cash Handover & Settlement Mechanism**:
   - Delivery partner collects cash at the customer doorstep (`held_by_rider`).
   - Does the rider deposit the cash at the merchant shop at end-of-shift (`deposited_at_shop`), or does the rider deposit directly to JesFi platform management / bank?
   - Does the Shop Manager physically verify and sign off on rider cash handovers?
6. **Customer Complaint & Item Return Protocol**:
   - The Order schema includes `inventory.reconciliation` (`acceptedRestockQuantity`, `rejectedDamagedQuantity`).
   - How does a returned or spoiled item affect the shop's net earnings?

---

## 9. Stage 5 Implementation Roadmap (Task-by-Task)

```mermaid
flowchart TD
    T5_1["Stage 5.1: Readiness Audit & Architecture Plan"] --> T5_2["Stage 5.2: Shop Manager Foundation & Scoped Layout"]
    T5_2 --> T5_3["Stage 5.3: Shop Inventory & Product Management"]
    T5_2 --> T5_4["Stage 5.4: Live Order Processing & Order Lifecycle"]
    T5_4 --> T5_5["Stage 5.5: Town-Scoped Rider Assignment"]
    T5_3 --> T5_6["Stage 5.6: Shopping Slip Digitizer & Quotation Builder"]
    T5_4 --> T5_6
    T5_5 --> T5_7["Stage 5.7: Operations, Financials & Final Integration"]
    T5_6 --> T5_7
```

### Task 5.2 — Shop Manager Dashboard Foundation & Scoped Layout
- **Scope**: Install `react-router-dom`, establish modular folder architecture, implement `AuthContext` with automatic role-based redirect, and build the JesFi Yellow/Red/Charcoal merchant layout.
- **Frontend Work**:
  - Install and configure `react-router-dom`.
  - Create `src/api/client.js` with bearer token injection and 401 handling.
  - Create `src/context/AuthContext.jsx` with persistent token storage and role validation.
  - Create `src/routes/RoleGuard.jsx` ensuring only `shop_manager` accesses `/shop/*` and `super_admin` accesses `/admin/*`.
  - Build `AppLayout`, `Sidebar`, and `Header` displaying shop name, town, manager name, and live status.
- **Backend Work**: None required.
- **Dependencies**: Stage 5.1 sign-off.
- **Test Requirements**: Automated tests verifying role redirection, token storage, and route guarding.
- **Completion Criteria**: Shop Manager logs in and lands on scoped merchant portal showing dynamic shop identity; Super Admin logs in and lands on admin portal; invalid roles are redirected.

### Task 5.3 — Shop Inventory & Product Management
- **Scope**: Implement merchant product catalog view, product CRUD, Cloudinary image upload, and stock control.
- **Frontend Work**:
  - Build `src/pages/shop/Products.jsx` with search, category filtering, and stock status badges.
  - Build Product Add/Edit Modal with image upload preview.
  - Inline stock level increment/decrement and price editor.
  - Availability toggle (`isAvailable: true/false`).
- **Backend Work**:
  - Add `GET /api/products/merchant` (or query flag) to return all products belonging to `req.user.shop` (including zero stock and unavailable items) with `costPrice`.
- **Dependencies**: Task 5.2.
- **Test Requirements**: Test product creation, shop ownership boundary, stock update, and Cloudinary upload.
- **Completion Criteria**: Shop Manager can view all shop products, create new items, upload images, update stock, and cannot view or edit other shops' products.

### Task 5.4 — Live Order Processing & Canonical Lifecycle
- **Scope**: Order queue management, order detail inspection, atomic confirmation with stock deduction, preparation, and delivery time commitment.
- **Frontend Work**:
  - Build `src/pages/shop/Orders.jsx` with status tabs: Pending, Confirmed, Preparing, Ready, Out for Delivery, Delivered.
  - Real-time audio chime on incoming `order:created` / `shop:new_order`.
  - Build Order Detail Modal displaying items, customer address, phone, instructions, and financial breakdown.
  - Implement Action Buttons: Confirm (auto-deduct stock), Mark Preparing, Mark Ready (with committed minutes input).
- **Backend Work**:
  - Implement `PATCH /api/orders/:orderId/reject` for `shop_manager` with cancellation reason.
- **Dependencies**: Task 5.2.
- **Test Requirements**: Verify atomic stock deduction on confirm, lifecycle status flow, and socket event delivery.
- **Completion Criteria**: Full lifecycle progression from pending to ready for pickup functional in UI with stock synced in real time.

### Task 5.5 — Town-Scoped Rider Assignment
- **Scope**: Fleet overview and order-to-rider dispatch within designated town boundaries.
- **Frontend Work**:
  - Build Rider Assignment Dialog on order cards and order detail modal.
  - Filter active delivery partners in the shop's town.
  - Show assigned rider contact information and dispatch status badge.
- **Backend Work**:
  - Secure `GET /api/auth/riders` to prevent `shop_manager` from overriding `townId`.
- **Dependencies**: Task 5.4.
- **Test Requirements**: Verify town-match enforcement and verify assignment event reaches Rider App task board.
- **Completion Criteria**: Shop Manager assigns a town rider; assignment event is received by Rider App; out-of-town riders cannot be selected.

### Task 5.6 — Shopping Slip Digitizer & Quotation Builder
- **Scope**: Enable shop managers to inspect handwritten customer grocery slips, digitize items against shop catalog, and dispatch binding quotations.
- **Frontend Work**:
  - Build `src/pages/shop/Slips.jsx` with split-screen UI: zoomable handwritten slip image viewer on the left, quotation builder on the right.
  - Catalog search autocomplete to quickly add items from shop products.
  - Live calculation of subtotal, delivery fee, and total quotation amount.
  - Submit quotation action.
- **Backend Work**:
  - Update `backend/src/routes/slips.js`: allow `shop_manager` on `GET /api/slips` (filtered by `slip.shop === req.user.shop`) and `PATCH /api/slips/:id/quote` (verifying shop ownership).
- **Dependencies**: Task 5.3, Task 5.4.
- **Test Requirements**: Verify slip scoping, quotation creation, and customer app quotation notification.
- **Completion Criteria**: Shop Manager opens a handwritten slip, builds an itemized quote, and sends it to the customer; customer receives quotation.

### Task 5.7 — Shop Operations, Financials & Final Integration Audit
- **Scope**: Shop operating hours management, daily sales/settlement metrics, COD deposit tracking, and end-to-end integration audit.
- **Frontend Work**:
  - Build `src/pages/shop/Settings.jsx` for operating hours and contact details.
  - Build `src/pages/shop/Overview.jsx` summary cards: Gross Sales, Platform Commission, Net Shop Payout, Pending COD.
- **Backend Work**:
  - Add `PATCH /api/shops/my-shop` for manager to update operating hours and status.
  - Add `GET /api/orders/shop/summary` for daily aggregated sales.
- **Dependencies**: Tasks 5.2 – 5.6.
- **Test Requirements**: Comprehensive test suite covering all merchant actions, multi-store isolation, and customer-rider-shop synchronization.
- **Completion Criteria**: End-to-end multi-store flow verified across Customer App, Rider App, Shop Manager Dashboard, and Backend.

---

## 10. Recommended First Implementation Task: Stage 5.2

The recommended next step is **Stage 5.2: Shop Manager Dashboard Foundation & Scoped Layout**.

### Stage 5.2 Scope of Work:
1. **Dependencies**: Install `react-router-dom` in `admin-dashboard/`.
2. **API & Client Foundation**: Build `src/api/client.js` with centralized baseURL, automatic JWT Bearer injection, and 401 redirect interceptor.
3. **Authentication Context**: Build `src/context/AuthContext.jsx` with login, logout, and persistent state; support both `shop_manager` and `super_admin` roles.
4. **Route Architecture & Guards**: Build `src/routes/AppRoutes.jsx` and `src/routes/RoleGuard.jsx` to enforce strict RBAC routing (`/shop/*` for Shop Managers, `/admin/*` for Super Admins).
5. **JesFi Merchant Layout**:
   - Header with dynamic shop name, town, manager name, and active status indicator.
   - Branded sidebar navigation with JesFi Yellow (`#FFE500`), JesFi Red (`#E52222`), Dark Charcoal (`#171717`), and clean White surfaces.
   - Responsive layout shell for Overview, Products, Orders, Slips, Riders, and Settings.
6. **Automated Verification**: Test script asserting route protection, role redirects, and token persistence.

---

## 11. Strict Audit Sign-off

- [x] Full `admin-dashboard/` codebase inspected (11 files, single prototype component, no router).
- [x] Full `backend/` shop manager routes, models, middleware, and socket events audited.
- [x] Multi-store tenancy and data-isolation rules verified.
- [x] Security gaps and backend defects identified (`GET /api/slips` 403, `GET /api/auth/riders` town leak, missing merchant products listing).
- [x] Unresolved business decisions documented for owner approval.
- [x] Task-by-task Stage 5 roadmap defined.
- [x] **No dashboard screens modified or created (Audit & Planning strictly preserved).**

**Awaiting user review and authorization before proceeding to Stage 5.2.**
