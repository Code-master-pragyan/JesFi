# Task 2.6 Completion Report — Core Order Lifecycle, Inventory Management & COD APIs

**Project:** JesFi (ZesFi) — Hyperlocal Grocery Ordering & Delivery Platform  
**Architecture:** Version 2.0 Multi-Store Architecture  
**Stage:** 2 — Backend Implementation  
**Task:** 2.6 — Core Order Lifecycle, Inventory Management & COD  
**Date:** November 14, 2026  
**Status:** COMPLETE (All 66 Order Tests Passing, 100% Regression Suite Pass)

---

## 1. Initial Audit Findings

Prior to Task 2.6, the order route (`backend/src/routes/orders.js`) contained obsolete single-store assumptions that directly conflicted with Version 2.0:

1. **Premature Inventory Deduction on Creation**:
   - The legacy `POST /api/orders` route deducted inventory immediately when an order was placed.
   - *Version 2.0 Invariant*: Creating an order in `pending` status must **never** deduct stock; stock deduction occurs strictly when the store manager confirms the order.
2. **Obsolete Statuses & Roles**:
   - The legacy route set status to `'placed'` (rejected by canonical schema enum) and `'assigned'`.
   - The legacy route used the obsolete `'admin'` role for store operations.
3. **Missing Multi-Store Shop & Town Context**:
   - The legacy route did not validate `shopId` or `townId`, allowing multi-store cross-contamination.
4. **Missing Operational Workflow Endpoints**:
   - Lacked Shop Manager queue and confirmation (`/confirm`, `/preparing`, `/ready`, `/assign-rider`).
   - Lacked Rider task board and delivery workflows (`/pickup`, `/collect-cod`, `/delivered`).
   - Lacked customer pending order cancellation (`/cancel`).
5. **Vulnerability in Cash on Delivery (COD)**:
   - COD collection was unmanaged, permitting delivery without verified cash collection.

---

## 2. Files Created and Modified

### Created Files
- `backend/test-orders.js`: Comprehensive 66-assertion automated test suite covering customer ordering, shop manager confirmation, multi-item rollback, rider dispatch, COD collection, and concurrent overselling prevention.
- `docs/TASK_2.6_ORDER_LIFECYCLE_REPORT.md`: This completion report.

### Modified Files
- `backend/src/routes/orders.js`: Complete rewrite to implement the canonical 7-stage multi-store lifecycle, ACID transactions, conditional stock decrements, and strict role ownership.
- `backend/src/models/Order.js`: Cleaned up a duplicate index definition on `payment.status`.
- `backend/package.json`: Added `"test:orders": "node test-orders.js"` script.

---

## 3. Implemented Endpoints & Role Permissions

| Method | Endpoint | Authorized Roles | Description |
|---|---|---|---|
| `POST` | `/api/orders` | `customer` | Creates an order in `pending` status. Validates positive quantities and prices. Does not deduct stock. |
| `GET` | `/api/orders/my-orders` | `customer` | Returns paginated order history strictly belonging to the authenticated customer. |
| `GET` | `/api/orders/:orderId` | `customer`, `shop_manager`, `rider`, `super_admin` | Returns scoped order details based on verified user ownership. |
| `PATCH` | `/api/orders/:orderId/cancel` | `customer` | Cancels an order **only** while in `pending` status. Rejects cancellation after store confirmation. |
| `GET` | `/api/orders/shop` | `shop_manager` | Returns the order queue strictly belonging to the manager's assigned shop (`req.user.shop`). |
| `PATCH` | `/api/orders/:orderId/confirm` | `shop_manager` | Atomically verifies stock and deducts inventory inside a MongoDB replica-set transaction. Transitions order to `confirmed`. |
| `PATCH` | `/api/orders/:orderId/preparing` | `shop_manager` | Transitions order from `confirmed` to `preparing`. |
| `PATCH` | `/api/orders/:orderId/ready` | `shop_manager` | Commits `estimatedDeliveryMinutes` and calculates `estimatedDeliveryAt`. Transitions order to `ready_for_pickup`. |
| `PATCH` | `/api/orders/:orderId/assign-rider` | `shop_manager` | Assigns an active delivery partner (`rider`). Enforces same-town dispatch. |
| `GET` | `/api/orders/rider/tasks` | `rider` | Returns delivery tasks assigned strictly to the authenticated delivery partner. |
| `PATCH` | `/api/orders/:orderId/pickup` | `rider` | Delivery partner confirms pickup at store storefront. Transitions order to `out_for_delivery`. |
| `PATCH` | `/api/orders/:orderId/collect-cod` | `rider` | Records Cash on Delivery collection. Enforces server-calculated total (prevents tampering). Sets status to `collected` and `held_by_rider`. |
| `PATCH` | `/api/orders/:orderId/delivered` | `rider` | Marks order as `delivered`. Strictly requires COD collection to be complete first. |
| `PATCH` | `/api/orders/:orderId/location` | `rider` | Updates live rider GPS coordinates while order is `out_for_delivery`. |

---

## 4. Complete Canonical Order Lifecycle

The system enforces the strict 7-stage lifecycle with terminal state protection:

```
[Customer Creates]
       │
       ▼
    pending
       │
       ├─────────────────────────────────┐
       │ (Shop Manager Confirms &        │ (Customer Cancels while pending)
       │  Atomically Deducts Stock)      ▼
       ▼                             cancelled
   confirmed
       │
       ▼
   preparing
       │
       ▼
ready_for_pickup (Shop Manager sets estimatedDeliveryMinutes & assigns same-town Rider)
       │
       ▼
out_for_delivery (Assigned Rider picks up order)
       │
       ▼ (Rider collects Cash on Delivery at customer doorstep)
[COD Collected]
       │
       ▼
   delivered (Final delivery completion)
```

Every transition is immutably appended to `order.statusHistory`:
```json
{
  "status": "confirmed",
  "at": "2026-11-14T14:09:08.123Z",
  "actor": "6af5f6736b684118953aa45a"
}
```

---

## 5. Inventory Deduction & Atomic Transaction Strategy

### Exact-Once Stock Deduction
- `pending → confirmed`: Inventory deduction happens **only once**.
- Subsequent or repeated confirmation requests are rejected with `400 Bad Request` or `409 Conflict`.
- `inventory.reserved` flag is set to `true` with `inventory.reservedAt = new Date()`.

### Multi-Item Atomic Rollback
Order confirmation runs inside a native MongoDB replica-set transaction (`session.withTransaction()`):
```javascript
for (const item of order.items) {
  const updatedProduct = await Product.findOneAndUpdate(
    {
      _id: item.product,
      isAvailable: true,
      stock: { $gte: item.quantity }
    },
    { $inc: { stock: -item.quantity } },
    { session, new: true }
  );

  if (!updatedProduct) {
    const err = new Error(`Insufficient stock for product '${item.name}'. Order confirmation aborted.`);
    err.code = 'INSUFFICIENT_STOCK';
    throw err;
  }
}
```
If **any single product** in an order fails the conditional `$gte` check, the entire transaction throws and aborts:
- No stock is deducted from earlier items.
- The order status remains `pending`.
- Zero partial inventory reservations occur.

### Concurrency & Overselling Prevention
When two simultaneous orders compete for a scarce product (e.g. stock: 1):
1. The conditional query `{ stock: { $gte: item.quantity } }` uses document-level write locks in WiredTiger.
2. The first transaction decrements stock to 0 and succeeds.
3. The second concurrent transaction finds `stock: 0` (failing `$gte: 1`), fails immediately with `409 Conflict`, and aborts.
4. Stock remains exactly 0, never negative (`-1`).

---

## 6. Cash on Delivery (COD) & Financial Integrity

1. **Payment Invariant**: Payment method is locked to `COD` (`immutable: true`).
2. **Initial State**: Payment status initialized to `pending`, deposit status to `not_collected`.
3. **No Client Payout/Amount Tampering**:
   - The rider `PATCH /api/orders/:orderId/collect-cod` endpoint derives the collection amount exclusively from `order.totalAmount`. Any client-supplied amount in the request payload is ignored.
4. **Deposit State Machine**:
   - On rider collection: `payment.status = 'collected'`, `payment.depositStatus = 'held_by_rider'`, and `payment.collectedBy = rider._id`.
5. **Delivery Block**:
   - `PATCH /api/orders/:orderId/delivered` verifies that `order.payment.status === 'collected'`. Marking an order delivered without collecting cash is rejected with `400 Bad Request`.
6. **Financial Data Isolation**:
   - Customer and rider order responses strip `costPrice` on item lines and hide platform net profit calculations.

---

## 7. Multi-Store Tenancy Enforcement

1. **Single-Shop Cart**:
   - An order must contain products from **one shop only**.
   - Attempting to mix products from Shop Alpha and Shop Beta returns `400 Bad Request`.
2. **Shop Manager Tenancy**:
   - Shop Managers can only see and manage orders where `order.shop === req.user.shop`.
   - Accessing or confirming an order belonging to another shop is blocked with `403 Forbidden`.
3. **Town Delivery Fleet Isolation**:
   - Shop Managers can only assign riders stationed in the order's town (`rider.town === order.town`).
   - Assigning a rider from another town returns `400 Bad Request`.
4. **Rider Task Isolation**:
   - Riders can only view and update tasks specifically assigned to them (`order.rider === req.user._id`).
   - Unassigned riders attempting pickup or delivery are blocked with `403 Forbidden`.

---

## 8. Test Execution Results

The dedicated test suite (`backend/test-orders.js`) was executed via `npm run test:orders`:

```text
=== STARTING JESFI v2.0 ORDERS, INVENTORY & COD TEST SUITE ===

1. Setting up test fixtures in MongoDB...
2. Starting Test HTTP Express Server...
Test server active on http://127.0.0.1:63204/api/orders

--- 3. Customer Order Creation & Validation ---
  [PASS] Valid order creation returns 201 Created
  [PASS] Response contains success: true
  [PASS] Server calculated subtotal correctly (840)
  [PASS] Standard delivery fee of ₹35 applied
  [PASS] Total amount correctly computed as ₹875
  [PASS] Order initialized in strictly pending status
  [PASS] Payment method initialized to COD
  [PASS] Payment status initialized to pending
  [PASS] Internal costPrice is not leaked to customer
  [PASS] Pending order creation does NOT deduct product stock (remains 20)
  [PASS] Order mixing products from another shop is rejected with 400 Bad Request
  [PASS] Order for inactive shop is rejected with 400 Bad Request
  [PASS] Order with unavailable product is rejected with 400 Bad Request
  [PASS] Zero quantity is rejected with 400 Bad Request
  [PASS] GET /api/orders/my-orders returns 200 OK
  [PASS] Customer 1 receives only their own order
  [PASS] Customer 2 cannot see Customer 1 orders (0 orders returned)
  [PASS] Customer 2 viewing Customer 1 order is blocked with 403 Forbidden
  [PASS] Customer can cancel order in pending status
  [PASS] Order status transitioned to cancelled
  [PASS] Cancellation reason recorded

--- 4. Shop Manager Queue & Transactional Confirmation ---
  [PASS] GET /api/orders/shop returns 200 OK
  [PASS] Shop Manager Alpha sees order placed for Shop Alpha
  [PASS] Shop Manager Beta does NOT see Shop Alpha order
  [PASS] Foreign Shop Manager confirming order is blocked with 403 Forbidden
  [PASS] Shop Manager confirms pending order with 200 OK
  [PASS] Order status transitioned to confirmed
  [PASS] Inventory reserved flag set to true
  [PASS] Product A1 stock deducted exactly by 2 (20 -> 18)
  [PASS] Product A2 stock deducted exactly by 1 (10 -> 9)
  [PASS] Duplicate confirmation is rejected with 400 Bad Request
  [PASS] Duplicate confirmation did not alter stock (remains 18)
  [PASS] Customer cannot cancel order once confirmed (400 Bad Request)
  [PASS] Confirmation with insufficient stock fails with 409 Conflict
  [PASS] Multi-product rollback: Product A1 stock remained unchanged at 18
  [PASS] Product Low Stock remained unchanged at 1
  [PASS] Failed confirmation leaves order in pending status
  [PASS] PATCH /api/orders/:id/preparing returns 200 OK
  [PASS] Order status transitioned to preparing
  [PASS] PATCH /api/orders/:id/ready returns 200 OK
  [PASS] Order status transitioned to ready_for_pickup
  [PASS] estimatedDeliveryMinutes stored as 30
  [PASS] estimatedDeliveryAt timestamp computed
  [PASS] Assigning rider from another town is rejected with 400 Bad Request
  [PASS] Rider from same town assigned successfully (200 OK)
  [PASS] Order has rider assigned to riderAlpha1

--- 5. Rider Dispatch, COD Collection & Delivery ---
  [PASS] GET /api/orders/rider/tasks returns 200 OK
  [PASS] Rider Alpha 1 sees assigned delivery task
  [PASS] Unassigned Rider Alpha 2 does NOT see the order
  [PASS] Unassigned rider attempting pickup is blocked with 403 Forbidden
  [PASS] Assigned rider pickup returns 200 OK
  [PASS] Order transitioned to out_for_delivery
  [PASS] Marking delivered before collecting COD is rejected with 400 Bad Request
  [PASS] PATCH /api/orders/:id/collect-cod returns 200 OK
  [PASS] Payment status updated to collected
  [PASS] Deposit status updated to held_by_rider
  [PASS] Client-supplied amount did not alter order total (remains 875)
  [PASS] Duplicate COD collection is rejected with 400 Bad Request
  [PASS] PATCH /api/orders/:id/delivered returns 200 OK
  [PASS] Order status transitioned to delivered

--- 6. Concurrency & Race Condition Verification ---
  [PASS] Both customers successfully created pending orders for scarce item
Triggering concurrent shop manager confirmations for scarce product (stock: 1)...
  [PASS] Exactly one concurrent confirmation succeeded with 200 OK
  [PASS] The second concurrent confirmation was rejected with 409 Conflict
  [PASS] Atomic conditional update prevented overselling: final stock is exactly 0 (not negative)
  [PASS] Winning order is confirmed
  [PASS] Losing order remains pending without corrupted inventory state

======================================================
TOTAL TESTS PASSED: 66
TOTAL TESTS FAILED: 0
ALL ORDER LIFECYCLE, INVENTORY & COD TESTS PASSED!
======================================================
```

---

## 9. Full Regression Test Suite Results

| Test Suite | Command | Total Tests | Result | Status |
|---|---|---|---|---|
| **Database Models** | `npm run test:models` | 44 | **44 / 44 PASSED** | 100% |
| **Authentication & RBAC** | `npm run test:auth` | 33 | **33 / 33 PASSED** | 100% |
| **Cloudinary Media Uploads** | `npm run test:uploads` | 26 | **26 / 26 PASSED** | 100% |
| **Town, Shop & Product Discovery** | `npm run test:discovery` | 76 | **76 / 76 PASSED** | 100% |
| **Core Order Lifecycle & COD** | `npm run test:orders` | 66 | **66 / 66 PASSED** | 100% |
| **Local Environment & Health Check** | `npm run check` | N/A | **ALL OK** | Ready |

---

## 10. Known Limitations & Architectural Boundary

- **Deposit Remittance**: This task implements COD collection up to `held_by_rider`. Shop deposit settlement (`deposited_at_shop`) and physical inspection/reconciliation workflows are handled in Stage 2 reconciliation tasks.
- **Real-Time WebSockets**: As mandated by scope restrictions, Socket.IO event broadcasting is decoupled and handled in Task 2.7.
