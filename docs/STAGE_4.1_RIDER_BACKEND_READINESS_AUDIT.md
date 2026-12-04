# JesFi Version 2.0 — Stage 4.1 Report
# JesFi Rider Mobile App: Backend Readiness Audit & Separate App Architecture Plan

**Date:** November 19, 2026  
**Document Version:** 1.0.0  
**Target Milestone:** Stage 4.1 (Backend Readiness Audit & Separate App Architecture Plan)  
**Status:** COMPLETE & AUTHORITATIVE  

---

## 1. Executive Summary

Stage 4 of the JesFi Version 2.0 hyperlocal delivery platform establishes the delivery fleet infrastructure: the **JesFi Rider Mobile Application**. Following the successful completion and acceptance of the Customer Mobile App (Stage 3) and its comprehensive integration audit (Stage 3.4 & 3.4.1), this audit evaluates backend readiness, database models, security boundaries, and architectural prerequisites for building the standalone Rider App.

The JesFi backend already possesses a mature, battle-tested core for delivery partner management:
1. **Strict Role-Based Access Control**: Riders authenticate via JWT with role `rider`. Endpoints and Socket.IO rooms enforce that riders can only access and inspect orders directly assigned to their user ID.
2. **Multi-Store Town Isolation**: Riders are stationed in a designated `Town`. Shop Managers can only assign riders who belong to the same town as the store and order, strictly preventing cross-town delivery leakage.
3. **Core Delivery Lifecycle Operations**: REST endpoints for task retrieval (`GET /api/orders/rider/tasks`), shop pickup (`PATCH /:orderId/pickup`), Cash on Delivery collection (`PATCH /:orderId/collect-cod`), and delivery completion (`PATCH /:orderId/delivered`) are implemented, tested, and actively protected against unauthorized state transitions.
4. **Authoritative Financial Safeguard**: COD payment collection is mandatory before an order can transition to `delivered`. Client-side totals are rejected; all amounts are derived from server-calculated totals.
5. **Real-time GPS Streaming**: Live rider GPS coordinate streaming is supported over both Socket.IO (`rider:location_update`) and REST (`PATCH /api/orders/:orderId/location`), with realtime broadcasts to the customer tracking room.

However, the audit identified several operational capabilities and business rules that are either missing or require owner approval before production deployment:
- **No Rider Availability / Duty Toggle**: The backend currently lacks an `isOnline` / `onDuty` shift status. Any active rider in the town is treated as available.
- **No COD Handover / Deposit API**: Cash collected at doorsteps is recorded as `held_by_rider`, but there are no backend endpoints for riders to deposit collected cash with the shop manager (`deposited_at_shop`) or for platform reconciliation (`settled`).
- **Zero Rider Payout Default**: `financials.riderPayoutAmount` defaults to ₹0 across all orders; a business policy on delivery partner compensation (e.g. flat rate vs commission split) has not yet been formalized.
- **Delivery Verification Gaps**: There is no delivery OTP, photographic proof of delivery (POD), or failed-delivery handling.
- **Push Notification Blockers**: Native OS background push notifications remain blocked by missing Firebase Service Account / Expo push server credentials.

This report documents all 20 required audit sections, classifies every backend capability, and defines the architecture plan for the standalone `rider-app/`.

---

## 2. Repository Structure Findings

### 2.1 Current Repository Layout
An inspection of the repository root confirms the existing top-level directory structure:

```
JesFi-Android-Delivery/
├── admin-dashboard/     # React Web Dashboard (Super Admin & Shop Managers)
├── backend/             # Node.js, Express, MongoDB Atlas, Socket.IO Backend
├── docs/                # Architectural Specifications & Stage Audit Reports
└── mobile-app/          # JesFi Customer Mobile App (Expo SDK 54, React 19)
```

### 2.2 Proposed Structure for Rider Application
The project owner mandated:
> *"The Rider App must be a separate application from the Customer App. Do not implement rider screens inside the existing customer application."*

Evaluating the repository layout confirms that establishing a peer directory `rider-app/` is the cleanest, most robust, and maintainable approach:

```
JesFi-Android-Delivery/
├── admin-dashboard/     # Admin & Shop Management
├── backend/             # Unified Multi-Store Backend API & Realtime Server
├── docs/                # Architecture & Audit Documentation
├── mobile-app/          # Customer App (Package: com.jesfi.grocery)
└── rider-app/           # Proposed Standalone Rider App (Package: com.jesfi.rider)
```

### 2.3 Rationale for a Separate App Directory
1. **Clean Separation of Concerns**: Customer app dependencies, shopping cart persistence (`@jesfi_cart_state`), image picker for handwritten shopping slips, customer coins, and browse components are irrelevant to delivery riders.
2. **Distinct OS Permissions & Background Modes**:
   - The Customer App uses standard foreground location permissions (`ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`).
   - The Rider App requires persistent location updates, background tracking (`ACCESS_BACKGROUND_LOCATION`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION`), and wake-lock controls for screen retention during delivery navigation.
3. **Independent EAS Build & Store Artifacts**:
   - Customer App package: `com.jesfi.grocery`.
   - Rider App package: `com.jesfi.rider`.
   - Independent versioning, build targets, and store submissions ensure delivery partner updates never interfere with consumer shoppers.
4. **Code Reuse Strategy**: Reusable design tokens (colors `#FFE500`, `#E52222`, `#171717`, `#FFFFFF`, typography, spacing) and API/Socket client patterns will be mirrored into `rider-app/` without imposing monorepo complexity.

---

## 3. Existing Rider Models and Fields

### 3.1 User Model (`backend/src/models/User.js`)
In the JesFi Version 2.0 architecture, delivery partners do not have a disjoint `Rider` model; they are modeled in the unified `User` schema where `role === 'rider'`.

| Field | Type | Attributes / Constraints | Rider Relevance & Status |
| :--- | :--- | :--- | :--- |
| `name` | String | Required, trimmed | Rider full name. **IMPLEMENTED** |
| `email` | String | Required, unique, lowercase | Rider login identifier. **IMPLEMENTED** |
| `phone` | String | Optional (default `''`), trimmed | Rider contact number for customer/store communication. **IMPLEMENTED** |
| `passwordHash` | String | Required, `select: false` | Bcrypt hashed credentials (cost factor 12). **IMPLEMENTED** |
| `role` | String | Enum: `['customer', 'rider', 'shop_manager', 'super_admin']` | Set strictly to `'rider'`. **IMPLEMENTED** |
| `isActive` | Boolean | Default: `true`, indexed | Rider account activation status. Deactivated riders cannot log in. **IMPLEMENTED** |
| `town` | ObjectId | Ref: `'Town'`, default `null` | **Mandatory station town**. Governs town fleet assignment. **IMPLEMENTED** |
| `shop` | ObjectId | Ref: `'Shop'`, default `null` | Optional shop link. In JesFi v2.0, fleet riders are town-pooled (`shop: null`). **IMPLEMENTED** |
| `pushTokens` | Array | `[{ token, platform, createdAt }]` | FCM / Expo push notification device tokens. **IMPLEMENTED** |
| `notificationPreferences` | Object | `{ orderUpdates, slipUpdates, deliveryUpdates }` | Notification channel preferences. **IMPLEMENTED** |

**Missing Rider-Specific Fields in `User.js`**:
- `isOnline` / `onDuty` (Boolean): No field exists to indicate whether a rider is currently on shift or accepting deliveries.
- `currentLocation` (`{ lat, lng, updatedAt }`): Rider coordinates are currently attached to active `Order` documents, not to the rider user profile itself.
- `vehicleType` (String): e.g. Motorcycle, Bicycle, Scooter.
- `drivingLicenseNumber` (String): Compliance and verification details.

### 3.2 Order Model Delivery Fields (`backend/src/models/Order.js`)

| Field | Path / Type | Attributes / Constraints | Operational Purpose |
| :--- | :--- | :--- | :--- |
| `rider` | `ObjectId` (Ref: `'User'`) | Default: `null`, indexed (`{ rider: 1, status: 1 }`) | Identifies the delivery partner assigned to fulfill the order. |
| `riderLocation` | Subdocument | `lat` (-90..90), `lng` (-180..180), `updatedAt` (Date) | Stores the latest known GPS coordinates of the assigned rider during transit. |
| `deliveryLocation` | Subdocument | `lat` (-90..90), `lng` (-180..180) | Customer delivery destination coordinates for navigation. |
| `payment.method` | String | Default: `'COD'`, immutable | Exclusive payment method (Cash on Delivery). |
| `payment.status` | String | Enum: `['pending', 'collected']` | Payment collection state. Must be `'collected'` before order delivery. |
| `payment.collectedAt` | Date | Default: `null` | Timestamp when rider collected cash at doorstep. |
| `payment.collectedBy` | `ObjectId` (Ref: `'User'`) | Default: `null` | Rider ID who collected cash from customer. |
| `payment.depositStatus` | String | Enum: `['not_collected', 'held_by_rider', 'deposited_at_shop', 'settled']` | Tracking cash custody through the physical supply chain. |
| `financials.riderPayoutAmount` | Number | Default: `0`, min: `0` | Cash compensation allocated to delivery partner. |

---

## 4. Existing Rider API Endpoints

The backend routes in `backend/src/routes/orders.js`, `backend/src/routes/auth.js`, and `backend/src/routes/admin.js` define the following endpoints for delivery partner operations:

| HTTP Method | Route Endpoint | Middleware / Auth | Functional Description | Implementation Status |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/login` | Public | Authenticates rider using email & password; returns JWT token with `{ sub, role: 'rider', town }`. | **IMPLEMENTED** |
| `GET` | `/api/auth/me` | `auth` | Retrieves authenticated rider profile, assigned town, and contact info. | **IMPLEMENTED** |
| `GET` | `/api/orders/rider/tasks` | `auth, allow('rider')` | **Rider Task Board**: Retrieves paginated deliveries assigned to `req.user._id` in `ready_for_pickup` or `out_for_delivery`. | **IMPLEMENTED** |
| `GET` | `/api/orders/:orderId` | `auth` | Retrieves detailed order specifications sanitized via `sanitizeOrderForRider`. Enforces `order.rider == req.user._id`. | **IMPLEMENTED** |
| `PATCH` | `/api/orders/:orderId/pickup` | `auth, allow('rider')` | Confirms store pickup (`ready_for_pickup → out_for_delivery`). Verifies order assignment. | **IMPLEMENTED** |
| `PATCH` | `/api/orders/:orderId/collect-cod` | `auth, allow('rider')` | Records COD cash collection at doorstep. Sets `status: 'collected'`, `depositStatus: 'held_by_rider'`. | **IMPLEMENTED** |
| `PATCH` | `/api/orders/:orderId/delivered` | `auth, allow('rider')` | Confirms order delivery (`out_for_delivery → delivered`). Enforces `payment.status === 'collected'`. | **IMPLEMENTED** |
| `PATCH` | `/api/orders/:orderId/location` | `auth, allow('rider')` | REST fallback to update rider GPS coordinates while order is `out_for_delivery`. Emits socket event. | **IMPLEMENTED** |
| `POST` | `/api/notifications/push-token` | `auth` | Registers device push token on rider user profile. | **IMPLEMENTED** |
| `GET` | `/api/notifications` | `auth` | Retrieves persistent in-app notifications. | **IMPLEMENTED** |
| `GET` | `/api/auth/riders` | `auth, allow('super_admin', 'shop_manager')` | Queries active delivery fleet in a town for dispatch assignment. | **IMPLEMENTED** |
| `PATCH` | `/api/orders/:orderId/assign-rider` | `auth, allow('shop_manager')` | Shop Manager assigns an active delivery partner belonging to the same town. | **IMPLEMENTED** |
| `POST` | `/api/admin/riders` | `auth, allow('super_admin')` | Super Admin provisions a new delivery partner account stationed in a valid town. | **IMPLEMENTED** |
| `PATCH` | `/api/admin/riders/:riderId` | `auth, allow('super_admin')` | Updates rider details and station town (with active delivery safeguards). | **IMPLEMENTED** |
| `PATCH` | `/api/admin/riders/:riderId/status` | `auth, allow('super_admin')` | Activates or deactivates rider (with active delivery safeguards). | **IMPLEMENTED** |
| `GET` | `/api/admin/analytics/riders` | `auth, allow('super_admin')` | Reports rider performance, deliveries completed, COD collected, and cash held. | **IMPLEMENTED** |

---

## 5. Authentication and Authorization Findings

### 5.1 Registration & Provisioning
- **Public Self-Registration Barrier**: `POST /api/auth/register` strictly sets `role: 'customer'`. Any client payload attempting to pass `role: 'rider'` is discarded.
- **Authoritative Provisioning**: Rider accounts can only be provisioned by Super Admins via `POST /api/admin/riders` or seeded via `backend/src/seed.js`. This guarantees that all riders are vetted and linked to an active `Town`.

### 5.2 Login & Token Generation
- **Email + Password**: `POST /api/auth/login` supports riders. Returns a signed JWT token valid for 7 days (`process.env.JWT_SECRET`).
- **Token Payload**:
  ```javascript
  {
    sub: "<riderUserId>",
    role: "rider",
    shop: null,
    town: "<townObjectId>"
  }
  ```
- **Phone OTP Login**: Currently, `POST /api/auth/otp/verify` is designed for customers (auto-provisioning new phone numbers as `customer`). If an existing rider's phone number is submitted, it validates against the test OTP `123456` and returns the rider token. However, there is no specialized rider phone authentication flow.

### 5.3 Account Activation Barrier
- If `rider.isActive === false`, login is rejected with HTTP `403 Forbidden` (`"Account is deactivated. Please contact support."`).
- In Socket.IO middleware (`backend/src/socket.js`), deactivated rider sockets are immediately terminated.

---

## 6. Order Assignment Workflow

### 6.1 Multi-Store Assignment Architecture
JesFi Version 2.0 enforces a multi-store town fleet model:
1. Customers order from a specific shop in a town.
2. The Shop Manager accepts and prepares the order.
3. The Shop Manager assigns a rider via `PATCH /api/orders/:orderId/assign-rider`.

```mermaid
sequenceDiagram
    autonumber
    actor Customer
    actor ShopMgr as Shop Manager
    participant Backend as Backend API
    actor Rider
    participant Socket as Socket.IO Server

    Customer->>Backend: Place Order (status: pending)
    ShopMgr->>Backend: Confirm & Prepare (status: preparing)
    ShopMgr->>Backend: GET /api/auth/riders?townId=<town>
    Backend-->>ShopMgr: List active riders in town
    ShopMgr->>Backend: PATCH /api/orders/:orderId/assign-rider { riderId }
    Note over Backend: Enforce: rider.isActive && rider.town == order.town
    Backend->>Socket: Emit 'order:rider_assigned' & 'orders:assigned' to user:<riderId>
    Socket-->>Rider: Realtime Assignment Alert
    ShopMgr->>Backend: Mark Order Ready (status: ready_for_pickup)
    Backend->>Socket: Emit 'order:ready_for_pickup'
```

### 6.2 Security & Assignment Safeguards
1. **Town Isolation**: The backend explicitly verifies:
   ```javascript
   if (!rider.town || rider.town.toString() !== order.town.toString()) {
     return res.status(400).json({
       success: false,
       message: 'Town mismatch: Delivery partners can only be assigned to orders in their designated town.'
     });
   }
   ```
2. **Eligible Lifecycle Stages**: Rider assignment is permitted strictly when order status is `'confirmed'`, `'preparing'`, or `'ready_for_pickup'`. Assignment is blocked on `'pending'`, `'out_for_delivery'`, `'delivered'`, or `'cancelled'`.
3. **No Unassigned Order Exposure**: Unassigned delivery partners have zero visibility into pending or preparing orders. Orders are never broadcast to an open pool.

---

## 7. Rider Delivery Workflow

The rider delivery workflow consists of five sequential steps:

```mermaid
stateDiagram-v2
    [*] --> ready_for_pickup: Store Manager marks Ready
    ready_for_pickup --> out_for_delivery: Rider PATCH /:orderId/pickup
    out_for_delivery --> out_for_delivery: Live GPS Updates (REST/Socket)
    out_for_delivery --> out_for_delivery: Rider PATCH /:orderId/collect-cod (payment: collected)
    out_for_delivery --> delivered: Rider PATCH /:orderId/delivered
    delivered --> [*]
```

### 7.1 Lifecycle Operations & Backend Rules

| Step | Action | API Endpoint | Preconditions & Backend Validation | Resulting State |
| :--- | :--- | :--- | :--- | :--- |
| **1. View Tasks** | Retrieve assigned orders | `GET /api/orders/rider/tasks` | Authenticated rider token. Returns orders matching `{ rider: req.user._id, status: { $in: ['ready_for_pickup', 'out_for_delivery'] } }`. | Task list rendered |
| **2. Confirm Pickup** | Pick up parcel from store | `PATCH /api/orders/:orderId/pickup` | 1. `order.rider == req.user._id`<br>2. `order.status == 'ready_for_pickup'` | `order.status = 'out_for_delivery'`, emits `order:out_for_delivery` |
| **3. Stream Location** | Publish GPS during transit | Socket: `rider:location_update`<br>REST: `PATCH /:orderId/location` | 1. `order.rider == req.user._id`<br>2. `order.status == 'out_for_delivery'`<br>3. Coordinates valid [-90..90, -180..180] | `order.riderLocation` updated, emits `rider:location_updated` to customer |
| **4. Collect COD** | Collect cash at doorstep | `PATCH /api/orders/:orderId/collect-cod` | 1. `order.rider == req.user._id`<br>2. `order.status == 'out_for_delivery'`<br>3. `payment.status != 'collected'` | `payment.status = 'collected'`, `payment.depositStatus = 'held_by_rider'` |
| **5. Complete Delivery** | Hand over parcel | `PATCH /api/orders/:orderId/delivered` | 1. `order.rider == req.user._id`<br>2. `order.status == 'out_for_delivery'`<br>3. **`payment.status == 'collected'`** | `order.status = 'delivered'`, emits `order:delivered` |

---

## 8. Customer Data Access and Security Findings

### 8.1 Data Protection & Role Scoping
The backend implements a dedicated sanitizer function `sanitizeOrderForRider()` in `backend/src/routes/orders.js`:

```javascript
function sanitizeOrderForRider(order) {
  const o = order.toObject ? order.toObject() : order;
  return {
    id: o._id || o.id,
    customerName: o.customerName,
    phone: o.phone,
    address: o.address,
    deliveryLocation: o.deliveryLocation,
    instructions: o.instructions || '',
    shop: o.shop && typeof o.shop === 'object'
      ? {
          id: o.shop._id || o.shop.id,
          name: o.shop.name,
          category: o.shop.category,
          address: o.shop.address,
          phone: o.shop.phone,
          location: o.shop.location
        }
      : { id: o.shop },
    town: o.town,
    items: (o.items || []).map(item => ({
      product: item.product,
      name: item.name,
      quantity: item.quantity,
      price: item.price
    })),
    subtotal: o.subtotal,
    deliveryFee: o.deliveryFee,
    totalAmount: o.totalAmount,
    status: o.status,
    statusHistory: o.statusHistory,
    estimatedDeliveryAt: o.estimatedDeliveryAt || null,
    payment: {
      method: o.payment?.method || 'COD',
      status: o.payment?.status || 'pending',
      depositStatus: o.payment?.depositStatus || 'not_collected'
    },
    createdAt: o.createdAt,
    updatedAt: o.updatedAt
  };
}
```

### 8.2 Security Audit Findings
1. **Protection of Commercial Secrets**: Internal product cost prices (`costPrice`), merchant margins, platform commissions (`financials.platformCommissionAmount`), and platform net profit splits are completely stripped from rider responses.
2. **Access Control**: A rider attempting to view an order assigned to another rider receives an HTTP `403 Forbidden` (`"Access denied. Order not assigned to you."`).
3. **Customer Phone Privacy**: Customer phone number is visible to the assigned rider during active delivery to facilitate doorstep coordination. Post-delivery phone masking or ephemeral proxy numbers are not supported in the current backend.

---

## 9. GPS and Socket.IO Findings

### 9.1 Realtime Event Architecture (`backend/src/socket.js`)
Realtime communication is powered by Socket.IO with JWT handshake authentication:

| Socket Event Name | Direction | Payload Schema | Authorization Check | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `order:join` | Inbound (Rider) | `{ orderId: string }` | Enforces `order.rider.equals(user._id)` | Joins private order tracking room `order:${orderId}`. |
| `order:leave` | Inbound (Rider) | `{ orderId: string }` | None | Leaves order tracking room. |
| `rider:location_update` | Inbound (Rider) | `{ orderId, lat, lng }` | Enforces role `rider`, assignment, and `status == 'out_for_delivery'` | Receives live rider GPS coordinates and updates database. |
| `rider:location_updated` | Outbound (Broadcast) | `{ orderId, location: { lat, lng }, updatedAt }` | Broadcast to room `order:${orderId}` | Streams rider movement in real time to the customer tracking screen. |
| `order:rider_assigned` | Outbound (Direct) | Sanitized Order Object | Emitted to `user:${riderId}` | Alerts rider of newly assigned delivery. |
| `orders:assigned` | Outbound (Direct) | Sanitized Order Object | Emitted to `user:${riderId}` | Task board sync event for rider app. |

### 9.2 GPS Data Storage & Fidelity
- **Coordinate Retention**: The backend stores only the *latest* coordinate pair on the `Order` document (`order.riderLocation: { lat, lng, updatedAt }`).
- **No Historical Breadcrumb Log**: The backend does not maintain a breadcrumb log table or waypoint trajectory array for past deliveries.
- **Genuine Implementation**: Both the Socket.IO handler (`rider:location_update`) and REST endpoint (`PATCH /api/orders/:orderId/location`) use the central service function `updateRiderLocation()` in `backend/src/services/location.js`. They are genuine backend capabilities, not simulations.

---

## 10. Map Integration Findings

### 10.1 Coordinate Availability
The backend provides all three coordinate pairs necessary for delivery navigation:
1. **Shop Coordinates**: `order.shop.location: { lat, lng }` (Pickup origin).
2. **Customer Delivery Coordinates**: `order.deliveryLocation: { lat, lng }` (Dropoff destination).
3. **Current Rider Coordinates**: `order.riderLocation: { lat, lng }` (Moving origin).

### 10.2 Navigation & Mapping Strategy for Rider App
- **In-App Overview Map**: A clean, lightweight vector map view (e.g. `react-native-maps` or webview map) showing current rider position, store pickup pin, and customer destination pin with straight-line or polyline routing.
- **External Turn-by-Turn Navigation Deep Linking**: Because commercial embedded turn-by-turn navigation SDKs (Mapbox Navigation SDK, Google Navigation SDK) require expensive commercial licenses, complex native build dependencies, and high memory footprints, the standard industry practice for delivery fleets is **deep linking to native navigation**:
  - Google Maps: `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`
  - Apple Maps: `maps://?daddr=${lat},${lng}&dirflg=d`
  - Waze: `waze://?ll=${lat},${lng}&navigate=yes`
  - Generic Geo URI: `geo:${lat},${lng}?q=${lat},${lng}(Delivery+Destination)`
  
A single tap on "Navigate to Store" or "Navigate to Customer" launches the rider's preferred native GPS application with full voice-guided navigation.

---

## 11. COD and Financial Workflow Findings

### 11.1 Cash on Delivery Custody Chain
Cash on Delivery is the sole approved payment method for JesFi. The `payment.depositStatus` field in `Order.js` models the custody of cash through four states:

```mermaid
graph LR
    A["not_collected<br>(Initial State)"] -->|Rider collects at doorstep| B["held_by_rider<br>(Rider Custody)"]
    B -.->|Missing Endpoint| C["deposited_at_shop<br>(Store Custody)"]
    C -.->|Missing Endpoint| D["settled<br>(Platform Reconciled)"]
```

### 11.2 Audit Findings on COD & Settlement
1. **Doorstep Collection (`held_by_rider`)**:
   - `PATCH /api/orders/:orderId/collect-cod` is **IMPLEMENTED**.
   - Sets `payment.status = 'collected'`, `payment.depositStatus = 'held_by_rider'`, `payment.collectedBy = req.user._id`, and `payment.collectedAt = new Date()`.
   - The collected amount is strictly the server-authoritative `order.totalAmount`.
2. **Cash Handover to Store (`deposited_at_shop`)**:
   - **MISSING BACKEND ENDPOINT**. There is no route for a rider to hand over collected cash to a shop manager, or for a shop manager to verify receipt of cash from a rider.
3. **Store Settlement with Super Admin (`settled`)**:
   - **MISSING BACKEND ENDPOINT**. There is no route for platform commission reconciliation and final settlement.
4. **Rider Payout Policy**:
   - In `backend/src/models/Order.js`, `financials.riderPayoutAmount` defaults to `0`.
   - The platform collects a flat ₹35 delivery fee per order.
   - **BUSINESS DECISION REQUIRED**: The business owner must determine how riders are compensated:
     - Flat fee per completed delivery (e.g. ₹25 per drop).
     - Full delivery fee pass-through (₹35 per drop).
     - Hourly / shift-based compensation.

---

## 12. Notifications Findings

| Notification Channel | Target Audience | Implementation Mechanism | Production Status |
| :--- | :--- | :--- | :--- |
| **In-App Persistent Notifications** | Customer only | `backend/src/models/Notification.js` via `notificationService.createNotification()` | **IMPLEMENTED for Customer; MISSING for Rider** (Rider does not receive DB notification rows). |
| **Realtime Socket Events** | Rider (`user:${riderId}`) | Socket.IO room emission (`order:rider_assigned`, `orders:assigned`) | **IMPLEMENTED AND VERIFIED** |
| **Push Token Registration** | Rider (`User.pushTokens`) | `POST /api/notifications/push-token` | **IMPLEMENTED AND VERIFIED** |
| **Native OS Background Push** | Rider & Customer | Firebase Cloud Messaging (FCM) / Expo Push Server | **BLOCKED BY CONFIGURATION** (Missing Firebase Admin service account keys). |

---

## 13. Test Results and Evidence

### 13.1 Backend Test Execution Evidence
The backend automated test suites were executed to verify schema integrity, role security, order operations, and notification services:

```powershell
# 1. Mongoose Model Validation Suite
npm --prefix backend run test:models
# Result: 44 passed, 0 failed

# 2. Customer & Multi-Store Integration Suite
npm --prefix backend run test:customer-integration
# Result: 18 passed, 0 failed

# 3. Notification Service & Idempotency Suite
npm --prefix backend run test:notifications
# Result: 10 passed, 0 failed
```

**Total Backend Test Count:** **72 passed, 0 failed (100% pass rate)**.

### 13.2 Customer Mobile App Regression Check
The Customer Mobile App test suites and TypeScript typechecks were executed to verify that no customer functionality was disrupted:
- Mobile Unit & Screen Suites: **15 suites passed (480+ assertions, 0 failed)**.
- TypeScript Strict Typecheck: `npm --prefix mobile-app run typecheck` returned **0 errors**.

---

## 14. Implemented Features

The following rider-related backend capabilities are **fully implemented and verified**:

1. **Rider Role Support**: `role: 'rider'` is defined in the `User` schema and protected against self-assignment.
2. **Town Fleet Tenancy**: Riders are linked to a specific `Town` (`User.town`), preventing cross-town dispatch.
3. **Unified Password Login**: `POST /api/auth/login` verifies rider email, password, and active status, issuing a 7-day JWT.
4. **Current Profile Inspection**: `GET /api/auth/me` returns rider account details, town, and contact information.
5. **Rider Task Board API**: `GET /api/orders/rider/tasks` returns paginated deliveries assigned to the calling rider.
6. **Scoped Order Details API**: `GET /api/orders/:orderId` delivers sanitized delivery details strictly to the assigned rider.
7. **Commercial Data Stripping**: Cost prices, platform margins, and net profits are stripped via `sanitizeOrderForRider()`.
8. **Store Pickup Confirmation**: `PATCH /api/orders/:orderId/pickup` transitions order from `ready_for_pickup` to `out_for_delivery`.
9. **COD Cash Collection API**: `PATCH /api/orders/:orderId/collect-cod` marks payment as collected and cash as held by rider.
10. **Delivery Completion API**: `PATCH /api/orders/:orderId/delivered` transitions order to `delivered` after verifying payment collection.
11. **REST Location Streaming**: `PATCH /api/orders/:orderId/location` updates rider coordinates during transit.
12. **Socket.IO Location Streaming**: `rider:location_update` receives coordinates and broadcasts `rider:location_updated` to tracking rooms.
13. **Order Room Authorization**: Riders can join room `order:${orderId}` only if `order.rider.equals(user._id)`.
14. **Push Token Registration**: `POST /api/notifications/push-token` stores device tokens in `User.pushTokens`.
15. **Super Admin Rider Management**: `POST /api/admin/riders`, `PATCH /api/admin/riders/:id`, and `PATCH /api/admin/riders/:id/status` provide complete lifecycle administration.
16. **Super Admin Rider Analytics**: `GET /api/admin/analytics/riders` computes completed deliveries, pending tasks, COD collected, and cash held per rider.

---

## 15. Partially Implemented Features

The following features have partial backend support but require completion:

1. **Rider Phone Authentication**:
   - *Status*: **PARTIALLY IMPLEMENTED**.
   - *Detail*: `POST /api/auth/otp/verify` exists and accepts demo OTP `123456`, but auto-provisions unrecognised numbers as `customer`. There is no dedicated rider phone login that validates against registered delivery partners.
2. **Rider Realtime Assignment Alert**:
   - *Status*: **PARTIALLY IMPLEMENTED**.
   - *Detail*: Socket.IO emits `order:rider_assigned` to `user:${riderId}`, but the backend does not persist a corresponding `Notification` record in MongoDB for offline rider history.
3. **Cash Held Tracking**:
   - *Status*: **PARTIALLY IMPLEMENTED**.
   - *Detail*: `payment.depositStatus = 'held_by_rider'` is updated on collection, and Super Admin analytics aggregates held cash, but there is no workflow to clear or deposit the cash.

---

## 16. Missing Features

The following features are **completely absent** from the backend:

1. **Rider Online / Offline Availability Toggle**:
   - No `isOnline` or `shiftStatus` field exists on `User`.
   - No API endpoint exists for a rider to go on-duty or off-duty.
2. **Rider Cash Handover API (`held_by_rider → deposited_at_shop`)**:
   - No endpoint exists for the rider to submit cash to the shop manager, or for the manager to acknowledge deposit.
3. **Shop COD Settlement API (`deposited_at_shop → settled`)**:
   - No endpoint exists for store-to-platform reconciliation.
4. **Delivery OTP Verification**:
   - No delivery OTP is generated or verified upon parcel handover.
5. **Proof of Delivery (Photo / Signature)**:
   - No endpoint or Cloudinary upload path exists for parcel dropoff photos.
6. **Failed Delivery / Customer Unavailable Workflow**:
   - The `Order.status` enum has no status for `delivery_failed`, `customer_unreachable`, or `returned_to_store`.
7. **Rider Shift / Location History Logging**:
   - GPS coordinates are overwritten in place on `Order`; no historical track log exists.

---

## 17. Configuration Blockers

The following items are blocked by external credentials:

1. **Native OS Push Notifications (FCM / APNs)**:
   - `firebase-admin` service account keys are not configured in `backend/.env`.
   - Realtime delivery alerts currently depend entirely on active Socket.IO connections.
2. **Production SMS Gateway**:
   - Carrier SMS provider (Twilio / MSG91) is not configured; auth OTP relies on development demo code `123456`.
3. **Google Maps SDK API Key**:
   - `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` is not configured for native embedded map tiles. (Mitigated by external map deep linking).

---

## 18. Business Decisions Requiring Owner Approval

Before finalizing Stage 4 and releasing the Rider App, the business owner must approve policies for:

1. **Rider Compensation & Payout Structure**:
   - *Decision Required*: How are riders paid?
     - Option A: Flat payout per completed delivery (e.g. ₹25 deduced from the ₹35 delivery fee).
     - Option B: Full delivery fee passed to rider (₹35 per delivery).
     - Option C: Base shift wage + delivery incentive.
2. **COD Reconciliation & Handover Policy**:
   - *Decision Required*: Where and when does the rider deposit collected cash?
     - Option A: Daily deposit at the shop storefront where orders originated.
     - Option B: Daily deposit directly with the JesFi Town Hub / Super Admin.
   - *Decision Required*: Who has authority to confirm receipt of cash?
3. **Delivery Handover Verification Standard**:
   - *Decision Required*: Is COD cash collection sufficient verification, or should JesFi require:
     - 4-digit Customer Delivery OTP displayed on customer phone.
     - Photo proof of delivery (parcel at doorstep).
4. **Failed Delivery Protocol**:
   - *Decision Required*: If a customer is unreachable or refuses delivery:
     - Does the rider return the parcel to the store?
     - Does the store inspect and restock goods?
     - Is the customer flagged for repeat COD refusal?
5. **Rider Availability & Shift Rules**:
   - *Decision Required*: Can riders toggle online/offline freely, or are they scheduled into fixed operational shifts?

---

## 19. Recommended Separate Rider App Architecture

### 19.1 Project Specification
- **Directory**: `rider-app/`
- **Framework**: React Native 0.81.5 with Expo SDK 54 (Strict alignment with Customer App).
- **Language**: TypeScript (`strict: true`).
- **Target OS**: Android (Primary) and iOS.
- **Application Package / Bundle ID**: `com.jesfi.rider`.
- **Primary Design Tokens**:
  - Dominant Background: `#FFFFFF` (Clean, white-dominant).
  - Primary Accent: JesFi Yellow `#FFE500` (High contrast action buttons).
  - Alert / Destructive: JesFi Red `#E52222`.
  - Primary Text: Charcoal `#171717`.
  - Secondary Surfaces / Dividers: Neutral Greys (`#F3F4F6`, `#E5E7EB`, `#9CA3AF`).

### 19.2 Proposed Directory Structure (`rider-app/`)

```
rider-app/
├── assets/                  # Branding, icons, splash assets
├── src/
│   ├── api/
│   │   ├── client.ts        # Axios/Fetch client with JWT Bearer interceptors
│   │   ├── authApi.ts       # Login, profile inspection
│   │   └── orderApi.ts      # Tasks, pickup, COD collection, delivery
│   ├── config/
│   │   └── env.ts           # Backend URL, socket endpoint, timeout settings
│   ├── context/
│   │   ├── AuthContext.tsx  # Rider session & token state
│   │   └── SocketContext.tsx# Realtime Socket.IO connection manager
│   ├── design-system/       # Lightweight JesFi rider UI components
│   │   ├── Button.tsx       # Large, high-contrast action button
│   │   ├── Card.tsx         # Delivery task card
│   │   ├── Badge.tsx        # Status pill badge
│   │   └── Header.tsx       # Rider screen header
│   ├── features/
│   │   ├── auth/
│   │   │   └── LoginScreen.tsx
│   │   ├── dashboard/
│   │   │   ├── RiderHomeScreen.tsx
│   │   │   └── components/
│   │   │       ├── ActiveDeliveryBanner.tsx
│   │   │       └── ShiftStatusHeader.tsx
│   │   ├── deliveries/
│   │   │   ├── AssignedDeliveriesScreen.tsx
│   │   │   ├── DeliveryDetailsScreen.tsx
│   │   │   └── components/
│   │   │       ├── CustomerContactCard.tsx
│   │   │       ├── ShopPickupCard.tsx
│   │   │       └── CodCollectionCard.tsx
│   │   ├── navigation/
│   │   │   ├── ActiveDeliveryMapScreen.tsx
│   │   │   └── utils/navigationLauncher.ts  # Deep links to Google Maps / Apple Maps
│   │   └── profile/
│   │       └── RiderProfileScreen.tsx
│   ├── navigation/
│   │   ├── AppNavigator.tsx # Root stack & tab coordinator
│   │   └── routes.ts
│   └── services/
│       ├── locationService.ts   # expo-location GPS tracking
│       └── storageService.ts    # AsyncStorage for JWT & rider profile
├── app.json
├── package.json
└── tsconfig.json
```

### 19.3 The Six Core Rider App Screens
1. **Login Screen**:
   - High-contrast, minimal layout.
   - Email/password authentication (with fallback to verified phone OTP).
   - Validation against role `'rider'`.
2. **Rider Home / Delivery Dashboard**:
   - Current town and rider identity banner.
   - Quick operational KPI counters (Active Deliveries, Today's Deliveries, COD Cash in Hand).
   - Prominent card for active delivery in progress.
3. **Assigned Deliveries Screen**:
   - Tabbed or filterable list: `Ready for Pickup` vs `Out for Delivery` vs `Completed Today`.
   - Clear shop name, pickup address, distance, and item count.
4. **Delivery Details Screen**:
   - Full store pickup details with "Call Store" button.
   - Full customer delivery address with "Call Customer" button.
   - Itemized package checklist.
   - High-visibility Cash on Delivery amount badge (`Collect ₹XXX`).
   - One-tap status transition buttons: `Confirm Store Pickup`, `Collect COD`, `Mark as Delivered`.
5. **Map and Navigation Screen**:
   - Clean overview map showing store, customer, and rider position.
   - High-contrast floating action button: `Open Google Maps Navigation` (launches turn-by-turn driving directions).
6. **Rider Profile Screen**:
   - Rider name, phone number, vehicle type, and assigned station town.
   - Total deliveries completed.
   - Super Admin support dialer.
   - Secure Logout action.

---

## 20. Proposed Stage 4.2 Scope

Based on the audit findings and strict execution boundaries, the proposed scope for **Stage 4.2** is:

1. **Initialize Standalone `rider-app/` Project**:
   - Setup project structure using Expo SDK 54 matching the Customer App.
   - Configure `app.json` with package `com.jesfi.rider`.
   - Setup TypeScript configuration and strict compiler settings.
2. **Install Core Mobile Dependencies**:
   - Navigation: `@react-navigation/native`, `@react-navigation/native-stack`.
   - Storage: `@react-native-async-storage/async-storage`.
   - Realtime & Network: `socket.io-client`, native networking.
   - GPS & Linking: `expo-location`, `expo-linking`.
3. **Mirror JesFi Delivery Design System**:
   - Implement the white-dominant, high-contrast JesFi design tokens.
   - Create foundational reusable components (`Button`, `Card`, `Badge`, `Header`, `Input`).
4. **Implement Rider Authentication Shell**:
   - `authService.ts` and `storageService.ts` for JWT token handling.
   - `LoginScreen.tsx` connecting to `POST /api/auth/login`.
   - Automatic role validation (rejecting non-rider accounts).
5. **Build App Navigation & Shell Screens**:
   - Implement root navigation stack with authenticated state switching.
   - Scaffold initial `RiderHomeScreen` and `RiderProfileScreen`.
6. **Automated Verification**:
   - Create automated verification test suite `test-rider-app-foundation.js`.
   - Verify TypeScript compilation (`tsc --noEmit`) with 0 errors.

---

## 21. Summary of Blockers and Open Decisions

```
+-----------------------------------------------------------------------------------------+
|                                    STAGE 4.1 AUDIT MATRIX                               |
+------------------------------+---------------------------+------------------------------+
| Category                     | Status                    | Resolution Path              |
+------------------------------+---------------------------+------------------------------+
| Core Rider Order Lifecycle   | IMPLEMENTED & VERIFIED    | Ready for Stage 4.2          |
| Town Isolation Security      | IMPLEMENTED & VERIFIED    | Ready for Stage 4.2          |
| Socket.IO GPS Tracking       | IMPLEMENTED & VERIFIED    | Ready for Stage 4.2          |
| COD Collection API           | IMPLEMENTED & VERIFIED    | Ready for Stage 4.2          |
| COD Handover / Deposit API   | MISSING                   | Owner Decision Required      |
| Rider Availability / Shift   | MISSING                   | Owner Decision Required      |
| Rider Payout Model           | BUSINESS DECISION REQ.    | Owner Decision Required      |
| Native Push Notifications    | BLOCKED BY CONFIGURATION  | Provision FCM Keys           |
| Standalone App Architecture  | DESIGNED & RECOMMENDED    | Proceed to Stage 4.2 on sign-off |
+------------------------------+---------------------------+------------------------------+
```

---

*Report authored for JesFi Version 2.0 Engineering Team. Antigravity Stage 4.1 Complete.*
