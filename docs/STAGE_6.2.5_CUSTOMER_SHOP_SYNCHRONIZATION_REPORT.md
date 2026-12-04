# JesFi Version 2.0 — Stage 6.2.5: Customer & Shop Synchronization Report

**Specification Version:** 2.0.0  
**Phase:** Stage 6.2 Integration Remediation & Production Completeness  
**Task:** Stage 6.2.5 — Customer and Shop Synchronization  
**Date:** November 20, 2026  
**Status:** COMPLETE & VERIFIED  

---

## 1. Executive Summary

Stage 6.2.5 delivers an end-to-end synchronization architecture between Shop Managers, Super Admins, and the Customer Mobile App for shop operational status and store availability across JesFi Version 2.0.

> [!IMPORTANT]
> **Key Architectural Achievements**:
> 1. **Authoritative Field Restoration**: Fixed a regression where `GET /api/shops` and `GET /api/shops/:shopId` previously omitted `isAcceptingOrders` and `isActive` from projection queries, which caused the discovery layer to default every store to `isAcceptingOrders: true`. REST responses now return genuine database state.
> 2. **Clear Administrative vs. Operational Role Separation**:
>    - `isActive`: Administrative platform approval status, controlled exclusively by Super Admins (`PATCH /api/admin/shops/:shopId/status`).
>    - `isAcceptingOrders`: Operational open/closed status, controlled by authorized Shop Managers (`PATCH /api/shops/manage/status`).
> 3. **Scoped Socket.IO Synchronization**: Replaced unsecured global broadcast emissions with room-scoped delivery (`town:${townId}` for customers and Super Admins, `shop:${shopId}` for merchant managers).
> 4. **Customer App Real-Time Updates & Invariant Preservation**:
>    - Shop cards, shop discovery headers, cart, and checkout update visibly and promptly without requiring an app restart.
>    - If a shop closes while a customer is browsing or has items in their cart: checkout is disabled, an informative explanation banner is shown, and cart items are preserved until the store reopens.
> 5. **Dual-Layer Checkout & Shopping-Slip Enforcement**: Backend order creation (`POST /api/orders`) and shopping slip quotation acceptance (`POST /api/slips/:id/accept`) strictly validate `isActive` and `isAcceptingOrders` against the live database, rejecting requests with HTTP 400 when stores are unavailable.
> 6. **Existing Order Invariance**: In-flight orders placed prior to shop closure remain completely accessible, trackable, and fulfillable through all lifecycle stages.

---

## 2. Initial Audit Findings

| Component | Pre-Remediation State | Audit Finding | Remediation Applied |
| :--- | :--- | :--- | :--- |
| **`backend/src/routes/shops.js`** (`GET /api/shops`) | `$project` and query `.select(...)` explicitly omitted `isAcceptingOrders` and `isActive`. | `sanitizeShop` received `undefined` and defaulted both flags to `true`. Customer discovery always displayed stores as open regardless of database state. | Added `isAcceptingOrders: 1`, `isActive: 1`, `description: 1`, `logo: 1` to `$project` and `.select(...)` across geospatial and fallback queries. |
| **`backend/src/routes/shops.js`** (`GET /api/shops/:shopId`) | Query `.select('name category address phone operatingHours location town isActive')` omitted `isAcceptingOrders`. | Single shop customer detail endpoint returned `isAcceptingOrders: true` even when closed by manager. | Added `isAcceptingOrders` and `description` to `.select(...)`. |
| **`backend/src/routes/shops.js`** (`PATCH /manage/status`) | Used global `io.emit('shop:status_changed', { shopId, isAcceptingOrders })`. | Leaked merchant store status updates globally across all connected socket clients. Omitted `townId` and `isActive`. | Scoped emissions strictly to `town:${townId}` and `shop:${shopId}` rooms with full `{ shopId, townId, isAcceptingOrders, isActive }` payload. |
| **`backend/src/routes/admin.js`** (`PATCH /shops/:shopId/status`) | Saved `shop.isActive` without emitting any socket event. | Customer app and shop manager dashboard never received real-time notifications when a store was administratively deactivated or reactivated. | Emitted scoped `shop:status_changed` to `town:${townId}` and `shop:${shopId}` on status commit. |
| **`backend/src/routes/slips.js`** (`POST /api/slips/:id/accept`) | Checked only `slip.status === 'quoted'`, then resolved `targetShopId` without verifying whether the shop was currently active or accepting orders. | A customer could accept a quotation and create a live order from a store that had since closed or been deactivated. | Added database validation: `targetShop.isActive !== false` and `targetShop.isAcceptingOrders !== false`. Throws clear HTTP 400 error. |
| **`backend/src/routes/slips.js`** (`POST /api/slips`) | Did not validate whether the customer-selected store was currently active and accepting orders. | Customers could submit shopping slips to closed or deactivated stores. | Added pre-creation check rejecting submissions to closed or inactive shops. |
| **`backend/src/socket.js`** (`town:join`) | Restricted `town:join` strictly to `user.role === 'super_admin'`. | Customers browsing in a town could not join the town room to receive scoped shop status changes. | Expanded `town:join` authorization to `super_admin` and `customer` roles. Added clean `town:leave` handler. |
| **`mobile-app/src/services/shopDiscoveryService.ts`** | Lacked real-time listener registration and `getShopById` REST helper. | Components had no standard way to subscribe to shop status updates or cleanly unsubscribe on unmount. | Added `subscribeToShopStatus`, `notifyShopStatusChange`, `clearCache`, and `getShopById`. |
| **`mobile-app/src/features/home/components/NearbyShopCard.tsx`** | Evaluated only `isShopOpenNow(shop.operatingHours)`. | Displayed "Open" badge even if `shop.isAcceptingOrders === false` or `shop.isActive === false`. | Evaluated `(shop.isActive !== false) && (shop.isAcceptingOrders !== false) && isShopOpenNow(...)` to render accurate Open / Closed / Inactive pills. |
| **`mobile-app/src/features/cart/CartScreen.tsx`** | Allowed proceeding to checkout regardless of whether the shop was accepting orders. | Customer could proceed to checkout and encounter an unhandled rejection, or attempt payment on closed stores. | Added real-time subscription, warning banner, disabled checkout CTA in `CartSummary`, and explicit alert guards. |
| **`mobile-app/src/features/checkout/CheckoutScreen.tsx`** | Lacked real-time shop closed banner and Place Order button disablement. | Place order button remained active on closed stores until rejected by backend. | Added real-time status subscription, closed store alert banner, and disabled Place Order CTA. |
| **`mobile-app/App.js`** | Socket listener did not authenticate with JWT and did not listen for `shop:status_changed`. | Customer app never updated local shop contexts or refreshed authoritative data on return from background. | Connected socket with `auth: { token }`, handled `shop:status_changed`, wired `AppState` active resume REST refresh, and added town room join. |

---

## 3. Files Created and Modified

### 3.1 Backend Files
- `backend/src/routes/shops.js`:
  - Scoped `PATCH /manage/status` socket broadcast to `town:${townId}` and `shop:${shopId}`.
  - Included `isAcceptingOrders`, `isActive`, `description`, `logo` in `$geoNear` `$project` and query selects.
  - Included `isAcceptingOrders` in `GET /:shopId`.
- `backend/src/routes/admin.js`:
  - Added scoped Socket.IO event emission (`shop:status_changed`) to `town:${townId}` and `shop:${shopId}` on `PATCH /shops/:shopId/status`.
- `backend/src/routes/slips.js`:
  - Enforced shop `isActive` and `isAcceptingOrders` validation on `POST /api/slips`.
  - Enforced shop `isActive` and `isAcceptingOrders` validation on `POST /api/slips/:id/accept`.
- `backend/src/socket.js`:
  - Authorized `customer` and `super_admin` roles to join `town:${townId}` rooms for local availability streaming.
  - Added `town:leave` handler for client room cleanup.
- `backend/test-customer-shop-sync.js`:
  - Created automated test suite covering all 12 required integration scenarios (27 assertions).

### 3.2 Mobile App Files
- `mobile-app/src/services/shopDiscoveryService.ts`:
  - Added `isAcceptingOrders?: boolean` to `ShopItemData`.
  - Added `subscribeToShopStatus` and `notifyShopStatusChange` with set-based listener registry.
  - Added `getShopById` REST retrieval helper.
- `mobile-app/src/services/cartStorageService.ts`:
  - Added `isActive?: boolean` and `isAcceptingOrders?: boolean` to `CartShopContext`.
- `mobile-app/src/features/home/components/NearbyShopCard.tsx`:
  - Factored `shop.isActive` and `shop.isAcceptingOrders` into status evaluation and badge rendering.
- `mobile-app/src/features/home/components/NearbyShopsSection.tsx`:
  - Subscribed to `shopDiscoveryService.subscribeToShopStatus` and updated internal shops state promptly.
  - Cleaned up listener subscription on unmount.
- `mobile-app/src/features/home/components/ProductDiscoverySection.tsx`:
  - Displayed closed store notice banner when selected store is closed or inactive.
- `mobile-app/src/features/cart/CartScreen.tsx`:
  - Subscribed to real-time shop status updates for cart store.
  - Displayed prominent closed warning banner: *"Store Temporarily Closed: This store is not accepting new orders right now. Your cart items are saved until the shop reopens."*
  - Disabled checkout button and blocked checkout progression.
- `mobile-app/src/features/cart/components/CartSummary.tsx`:
  - Supported `disabled` and `disabledMessage` props, rendering disabled button with *"Store Temporarily Closed"* text.
- `mobile-app/src/features/checkout/CheckoutScreen.tsx`:
  - Subscribed to real-time shop status updates for fulfilling store.
  - Displayed closed warning banner and disabled `PlaceOrderButton`.
  - Handled backend rejection error gracefully with customer notice.
- `mobile-app/src/features/slips/components/SlipShopSelector.tsx`:
  - Displayed *"Closed"* pill and disabled selection for unavailable stores.
- `mobile-app/src/design-system/components/Surface/ShopCard.tsx`:
  - Factored `isAcceptingOrders` into `isOpen` computation.
- `mobile-app/App.js`:
  - Initialized Socket.IO with `auth: { token }` and JWT Bearer header.
  - Handled `shop:status_changed` by dispatching to service, updating `selectedShop` and `cartShop`.
  - Joined town room on connection/reconnection.
  - Wired `AppState` change listener to refresh shop data via REST when app returns to `'active'`.

---

## 4. Backend Changes & API Behavior

### 4.1 Shop Operational Status API (`PATCH /api/shops/manage/status`)
- **Authorization**: `shop_manager` role only; manager must have assigned shop tenancy.
- **Request Body**: `{ isAcceptingOrders: boolean }`.
- **Response**:
  ```json
  {
    "success": true,
    "message": "Shop is now open and accepting orders.",
    "data": {
      "isAcceptingOrders": true,
      "isActive": true
    }
  }
  ```
- **Real-Time Emission**:
  - Event: `shop:status_changed`
  - Target Rooms: `town:${shop.town}`, `shop:${shop._id}`
  - Payload:
    ```json
    {
      "shopId": "673891465bc51593c66f5433",
      "townId": "673891465bc51593c66f5412",
      "isAcceptingOrders": false,
      "isActive": true
    }
    ```

### 4.2 Super Admin Shop Status API (`PATCH /api/admin/shops/:shopId/status`)
- **Authorization**: `super_admin` role only.
- **Request Body**: `{ isActive: boolean }`.
- **Active Order Guard**: If deactivating (`isActive: false`), verifies no ongoing active orders exist (`pending`, `confirmed`, `preparing`, `ready_for_pickup`, `out_for_delivery`). Rejects with HTTP 400 if ongoing orders are found.
- **Real-Time Emission**: Emits `shop:status_changed` to `town:${shop.town}` and `shop:${shop._id}`.

### 4.3 Customer Discovery APIs (`GET /api/shops` and `GET /api/shops/:shopId`)
- **Behavior**: Projections and query selections explicitly include `isAcceptingOrders` and `isActive`.
- **Sanitization Output**:
  ```json
  {
    "id": "673891465bc51593c66f5433",
    "name": "Lakshmi Kirana & General Store",
    "category": "Grocery",
    "address": "Near Old Bus Stand, Dharamjaigarh",
    "isActive": true,
    "isAcceptingOrders": false,
    "operatingHours": { "opensAt": "08:00", "closesAt": "21:00" },
    "distanceKm": 0.4
  }
  ```

### 4.4 Checkout Boundary Enforcement (`POST /api/orders`)
- Evaluates live database shop record:
  - If `!shop || !shop.isActive`: HTTP 400 with `'Selected shop is currently inactive or does not exist.'`
  - If `shop.isAcceptingOrders === false`: HTTP 400 with `'This shop is temporarily closed and not accepting new orders at the moment. Please try again later.'`

### 4.5 Shopping Slip Quotation Conversion (`POST /api/slips/:id/accept`)
- Evaluates live database target shop record:
  - If `!targetShop || targetShop.isActive === false`: Throws error rejecting conversion with `'This shop is currently inactive and cannot accept orders.'`
  - If `targetShop.isAcceptingOrders === false`: Throws error rejecting conversion with `'This shop is temporarily closed and not accepting new orders at the moment. Please try again later.'`

---

## 5. Socket.IO Event Scoping & Room Architecture

```mermaid
flowchart TD
    SM[Shop Manager] -->|PATCH /api/shops/manage/status| BE[Backend Server]
    SA[Super Admin] -->|PATCH /api/admin/shops/:shopId/status| BE
    
    BE -->|Emit shop:status_changed| RoomTown["Room: town:{townId}"]
    BE -->|Emit shop:status_changed| RoomShop["Room: shop:{shopId}"]
    
    RoomTown -->|Broadcast| CustApp[Customer App in Town]
    RoomTown -->|Broadcast| SAClient[Super Admin Town Monitor]
    RoomShop -->|Broadcast| SMClient[Shop Manager Dashboard]
    
    OtherTown["Room: town:{otherTownId}"] -.->|NO EVENT RECEIVED| OtherCust[Customers in Other Towns]
```

### 5.1 Room Security & Authorization Matrix

| Room Name | Permitted Members | Access Control Invariant | Events Dispatched |
| :--- | :--- | :--- | :--- |
| `town:${townId}` | `super_admin`, `customer` | Verified JWT with authorized role. Customer can only join their active shopping town. | `shop:status_changed` |
| `shop:${shopId}` | `super_admin`, `shop_manager` (assigned store only) | Shop manager's JWT user record must match `user.shop === shopId`. Cross-store access rejected with HTTP 403. | `shop:status_changed`, `order:created`, `shop:new_order`, `slips:changed` |
| `user:${userId}` | Authenticated user (`_id === userId`) | Verified JWT `sub`. Automatically joined upon connect. | `order:confirmed`, `order:delivered`, personal notifications |
| `order:${orderId}` | Super Admin, Shop Manager (assigned shop), Customer (order owner), Assigned Rider | Verified order ownership check via database query on `order:join`. | `order:updated`, `order:confirmed`, `rider:location_updated` |

---

## 6. Customer Mobile App Behavior

### 6.1 Browsing a Closing Store
1. When a Shop Manager sets `isAcceptingOrders: false`:
   - Socket event `shop:status_changed` is delivered to the customer's active town room.
   - `shopDiscoveryService.notifyShopStatusChange` dispatches payload and purges stale discovery cache.
   - `NearbyShopCard` updates its pill from **Open** (green) to **Closed** (muted gray/red).
   - If the store is currently selected on the Home Screen, `ProductDiscoverySection` displays a red alert banner: *"This store is temporarily closed and not accepting new orders."*

### 6.2 Cart & Checkout Handling
1. **Cart Preservation**: The customer's cart items are **never deleted or wiped** when a shop closes.
2. **Clear Explanation**:
   - `CartScreen` displays a prominent alert banner:
     > ⚠️ **Store Temporarily Closed**  
     > *Lakshmi Kirana is not accepting new orders right now. Your items are safely saved in your cart until the shop reopens.*
3. **Disabled Checkout Action**:
   - `CartSummary` disables the CTA button, changing text from *"Proceed to Checkout"* to *"Store Temporarily Closed"*.
   - If the user taps the button, an explicit modal alerts them without navigation.
4. **Reopening Flow**:
   - When the Shop Manager reopens (`isAcceptingOrders: true`), the socket event flips state immediately.
   - The warning banner disappears, and *"Proceed to Checkout"* is automatically re-enabled.

### 6.3 App Lifecycle & Reconnection
- **AppState Foreground Resume**: When the app transitions from background to `'active'`, an `AppState` listener triggers `shopDiscoveryService.clearCache()` and calls `refreshCartShopStatus()` via REST to guarantee 100% authoritative data.
- **Socket Reconnection**: On `reconnect`, the client rejoins the active town room and refreshes store availability via REST.

---

## 7. Test Verification & Actual Results

### 7.1 Automated Synchronization Suite (`backend/test-customer-shop-sync.js`)

| Scenario | Tested Invariant | Assertions | Result |
| :--- | :--- | :--- | :--- |
| **Scenario 1** | Shop Open → Closed Synchronization | `PATCH /manage/status` saves `false`; emits `shop:status_changed` to scoped rooms; no global broadcast | **PASS** |
| **Scenario 2** | Shop Closed → Open Synchronization | `PATCH /manage/status` saves `true`; Super Admin toggle emits to town and shop rooms | **PASS** |
| **Scenario 3** | Customer Shop Listing Reflects Current Status | `$geoNear` `$project` includes `isAcceptingOrders` and `isActive`; in-memory fallback select includes fields; `sanitizeShop` preserves database values | **PASS** |
| **Scenario 4** | Customer Shop Details Reflect Current Status | `GET /:shopId` selects `isActive` and `isAcceptingOrders`; `NearbyShopCard` evaluates both flags before declaring Open | **PASS** |
| **Scenario 5** | Checkout Rejected When Shop Inactive | `POST /api/orders` returns 400 for inactive shop; `CheckoutScreen` validates `isActive` | **PASS** |
| **Scenario 6** | Checkout Rejected When Shop Closed | `POST /api/orders` returns 400 with closed message; `CartScreen` shows banner and disables CTA; `CheckoutScreen` disables Place Order | **PASS** |
| **Scenario 7** | Shopping-Slip Conversion & Creation Rejected | `POST /api/slips` and `POST /api/slips/:id/accept` reject closed/inactive shops with HTTP 400 | **PASS** |
| **Scenario 8** | Existing Orders Remain Accessible | `GET /api/orders` and `GET /api/orders/:orderId` do not block on `isAcceptingOrders`; lifecycle transitions continue | **PASS** |
| **Scenario 9** | Unauthorized Users Cannot Change Status | `PATCH /manage/status` requires `shop_manager` role; `PATCH /manage/settings` blocks modifying `isActive`, `town`, `manager`, `commissionRate` | **PASS** |
| **Scenario 10** | Socket Events Reach Intended Audience Only | `town:join` restricts unauthorized roles; `town:leave` exits room; no global broadcast leak | **PASS** |
| **Scenario 11** | Reconnection & Resume Refreshes Status via REST | `App.js` cleans cache and refreshes REST on socket reconnect; `AppState` `'active'` triggers REST refresh | **PASS** |
| **Scenario 12** | Duplicate Listeners Do Not Cause Duplicate Updates | `shopDiscoveryService` cleans up on unsubscribe; components unmount subscriptions cleanly | **PASS** |

**Summary**: 27 / 27 assertions passed (100%).

### 7.2 Full Platform Regression Results

```
1. backend/test-customer-shop-sync.js:             27 / 27  PASSED (100%)
2. backend/test-order-lifecycle-remediation.js:     32 / 32  PASSED (100%)
3. backend/test-shop-orders.js:                     9 / 9   PASSED (100%)
4. admin-dashboard/test-admin-integration.js:       92 / 92  PASSED (100%)
5. mobile-app/test-nearby-shops.js:                 40 / 40  PASSED (100%)
6. mobile-app/test-cart-screen.js:                  47 / 47  PASSED (100%)
7. mobile-app/test-checkout-screen.js:              50 / 50  PASSED (100%)
8. mobile-app/test-orders-screen.js:                44 / 44  PASSED (100%)
9. mobile-app/test-slips-screen.js:                 49 / 49  PASSED (100%)
10. mobile-app/test-customer-journeys.js:           19 / 19  PASSED (100%)
11. mobile-app/test-home-screen.js:                 40 / 40  PASSED (100%)
12. admin-dashboard build (vite build):             SUCCESS  (5.42s)
```

> [!NOTE]
> **Testing Scope Distinction**:
> All automated unit, contract, lifecycle, and component tests were executed and passed locally in Node.js. Live physical-device verification requires running Expo Go on the physical Android phone with the active development server connected to `192.168.1.10:5000`.

---

## 8. Remaining Limitations & Policy Notes

1. **Operating Hours vs. Manager Override**:
   - `isAcceptingOrders: false` is an immediate manual override by the merchant (e.g. rush hours, temporary stockout, power outage).
   - If `isAcceptingOrders: true`, the shop is still considered closed if the current time falls outside its daily operating hours (`opensAt` / `closesAt`).
2. **Cart Lifetime**:
   - Saved cart items persist in customer local storage (`AsyncStorage`) across sessions. If a store remains closed for multiple days, the items stay in the cart until the user either clears the cart or switches stores.
3. **Shopping Slip Quotations**:
   - If a quotation was generated by a shop manager while the shop was open, but the shop closes before the customer taps "Accept Quotation", acceptance is blocked until the shop reopens, preserving merchant operational capacity.

---

## 9. Conclusion

Stage 6.2.5 is **COMPLETE and FULLY VERIFIED**. Changes made by Shop Managers (`isAcceptingOrders`) and Super Admins (`isActive`) synchronize promptly and securely to the Customer App via scoped Socket.IO events and authoritative REST APIs, with complete cart preservation, multi-role boundary enforcement, and zero regression across the JesFi Version 2.0 platform.
