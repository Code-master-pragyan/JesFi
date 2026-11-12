# Task 2.2 — Database Models Implementation Report
**Project:** JESFI (ZESFI) — Version 2.0 Multi-Store Architecture  
**Stage:** 2 — Implementation  
**Task:** 2.2  
**Status:** COMPLETE  
**Date:** November 12, 2026  
**Auditor / Architect:** Senior Full-Stack Software Architect  

---

## 1. Initial Model Audit

Prior to implementation, the existing database models in `backend/src/models/` were audited against the authoritative Version 2.0 Multi-Store Architecture specification:

| Model File | Initial State | Architectural Deficiencies & Incompatibilities |
| :--- | :--- | :--- |
| `Town.js` | **Missing** | No town entity existed; platform had no concept of towns or geographic service clusters. |
| `Shop.js` | **Missing** | No shop entity existed; platform assumed a single centralized dark store. |
| `User.js` | **Legacy (v1.0)** | Role enum was `['customer', 'admin', 'rider']`; lacked `shop_manager` and `super_admin`; lacked `shop` and `town` foreign keys. |
| `Product.js` | **Legacy (v1.0)** | Global product catalog; lacked mandatory `shop` and `town` references; lacked wholesale `costPrice` for P&L reporting. |
| `Order.js` | **Legacy (v1.0)** | Used obsolete 8-status enum (`['placed', 'assigned', 'accepted', ... ]`); lacked `shop` and `town`; lacked shop-committed delivery minutes; lacked `financials` subdocument (commission, shop payout, rider payout); lacked `inventory` reconciliation and structured COD deposit tracking. |
| `ShoppingSlip.js`| **Legacy (v1.0)** | Global slip submission; lacked multi-store target `shop` and `town` routing. |

---

## 2. Models Created and Modified

### Created Models:
1. [`backend/src/models/Town.js`](file:///c:/Users/ASUS/Downloads/JesFi-Android-Delivery-Updated/JesFi-Android-Delivery/backend/src/models/Town.js): District town cluster model with GeoJSON `Point` coordinates, service radius, and `2dsphere` spatial indexing.
2. [`backend/src/models/Shop.js`](file:///c:/Users/ASUS/Downloads/JesFi-Android-Delivery-Updated/JesFi-Android-Delivery/backend/src/models/Shop.js): Merchant shop model with town association, category enum, shop manager reference, platform commission rate, operating hours, and `2dsphere` spatial indexing.
3. [`backend/test-models.js`](file:///c:/Users/ASUS/Downloads/JesFi-Android-Delivery-Updated/JesFi-Android-Delivery/backend/test-models.js): Automated model validation test suite covering schema compilation, coordinate boundaries, enums, numeric invariants, and index registrations.

### Modified Models:
1. [`backend/src/models/User.js`](file:///c:/Users/ASUS/Downloads/JesFi-Android-Delivery-Updated/JesFi-Android-Delivery/backend/src/models/User.js): Canonical 4-role enum (`customer`, `rider`, `shop_manager`, `super_admin`), `shop` reference for shop managers, `town` reference for riders.
2. [`backend/src/models/Product.js`](file:///c:/Users/ASUS/Downloads/JesFi-Android-Delivery-Updated/JesFi-Android-Delivery/backend/src/models/Product.js): Mandatory `shop` and `town` references, wholesale `costPrice`, non-negative numeric constraints, and compound query indexes.
3. [`backend/src/models/Order.js`](file:///c:/Users/ASUS/Downloads/JesFi-Android-Delivery-Updated/JesFi-Android-Delivery/backend/src/models/Order.js): Mandatory `shop` and `town` references, canonical 7-stage order lifecycle (`pending` default), shop-committed `estimatedDeliveryMinutes`, financial metadata for Super Admin P&L, duplicate-safe inventory audit subdocument, and COD payment lifecycle.
4. [`backend/src/models/ShoppingSlip.js`](file:///c:/Users/ASUS/Downloads/JesFi-Android-Delivery-Updated/JesFi-Android-Delivery/backend/src/models/ShoppingSlip.js): Updated with multi-store target `shop` and `town` foreign keys.
5. [`backend/package.json`](file:///c:/Users/ASUS/Downloads/JesFi-Android-Delivery-Updated/JesFi-Android-Delivery/backend/package.json): Added `"test:models": "node test-models.js"` script.

---

## 3. Important Schema Fields and Relationships

```mermaid
erDiagram
    TOWN ||--o{ SHOP : contains
    TOWN ||--o{ USER : assigns_riders
    TOWN ||--o{ ORDER : localized_in
    TOWN ||--o{ PRODUCT : localized_in

    SHOP ||--o{ PRODUCT : stocks
    SHOP ||--o{ ORDER : fulfills
    USER ||--o{ SHOP : manages

    USER ||--o{ ORDER : places_as_customer
    USER ||--o{ ORDER : delivers_as_rider
    SHOP ||--o{ SHOPPING_SLIP : receives_quote_for
```

### Relational Linkages:
- **`Town` $\longleftrightarrow$ `Shop`**: One-to-many relationship (`Shop.town` $\to$ `Town._id`).
- **`Town` $\longleftrightarrow$ `User (Rider)`**: `User.town` links delivery partners to their home town cluster.
- **`Shop` $\longleftrightarrow$ `User (Manager)`**: `Shop.manager` links the merchant store to their authenticated manager account; `User.shop` bi-directionally identifies the shop managed.
- **`Shop` $\longleftrightarrow$ `Product`**: Strict shop-level product ownership (`Product.shop` $\to$ `Shop._id`). Every product belongs to exactly one merchant store.
- **`Shop` $\longleftrightarrow$ `Order`**: Strict single-shop order boundary (`Order.shop` $\to$ `Shop._id` and `Order.town` $\to$ `Town._id`).

---

## 4. Enums and Validation Rules

### 4.1 Canonical Enums
- **User Role (`User.role`)**:
  `['customer', 'rider', 'shop_manager', 'super_admin']` (Default: `'customer'`).
- **Shop Category (`Shop.category`)**:
  `['Grocery', 'Fruits & Vegetables', 'Bakery', 'Meat & Poultry', 'Dairy', 'Daily Essentials', 'General']` (Default: `'Grocery'`).
- **Order Lifecycle Status (`Order.status`)**:
  `['pending', 'confirmed', 'preparing', 'ready_for_pickup', 'out_for_delivery', 'delivered', 'cancelled']` (Default: `'pending'`).
- **Payment Method (`Order.payment.method`)**:
  `'COD'` (Immutable).
- **Payment Collection Status (`Order.payment.status`)**:
  `['pending', 'collected']` (Default: `'pending'`).
- **Payment Deposit Status (`Order.payment.depositStatus`)**:
  `['not_collected', 'held_by_rider', 'deposited_at_shop', 'settled']` (Default: `'not_collected'`).
- **Shopping Slip Status (`ShoppingSlip.status`)**:
  `['submitted', 'reviewing', 'quoted', 'accepted', 'rejected', 'converted']` (Default: `'submitted'`).
- **Returned Item Rejection Reason (`Order.inventory.reconciliation.items.rejectionReason`)**:
  `['none', 'damaged', 'expired', 'spoiled', 'packaging_crushed', 'tampered', 'other']` (Default: `'none'`).

### 4.2 Numeric & Structural Constraints
- **Geospatial Coordinates**: Validated as 2-element numeric array `[longitude, latitude]` with longitude in $[-180, 180]$ and latitude in $[-90, 90]$.
- **Commission Rate (`Shop.commissionRate`)**: Clamped between $0\%$ and $100\%$ (default: $10\%$).
- **Service Radius (`Town.serviceRadiusKm`)**: Minimum $1\text{ km}$ (default: $10\text{ km}$).
- **Financial & Stock Non-Negativity**: All prices (`price`, `costPrice`), delivery fees, subtotals, totals, and inventory counts (`stock`) strictly enforce `min: 0`.
- **Item Quantities**: Both order lines and quotation lines require `min: 1`.

---

## 5. Indexes Implemented

All indexes specified in the Version 2.0 canonical specification were verified and compiled:

| Collection | Index Definition | Type / Purpose |
| :--- | :--- | :--- |
| **`towns`** | `{ location: '2dsphere' }` | Geospatial spatial queries and proximity filtering |
| **`towns`** | `{ name: 1 }` (unique) | Unique town name constraint |
| **`shops`** | `{ location: '2dsphere' }` | Geospatial proximity calculation from customer pin |
| **`shops`** | `{ town: 1, category: 1, isActive: 1 }` | Fast category navigation within a town |
| **`users`** | `{ email: 1 }` (unique) | Fast login lookup and duplicate prevention |
| **`users`** | `{ role: 1 }` | Fast filtering for fleet allocation and dispatch |
| **`products`** | `{ name: 'text', description: 'text' }` | Full-text catalog search across items |
| **`products`** | `{ shop: 1, isAvailable: 1, stock: 1 }` | Fast shop inventory and in-stock listing |
| **`products`** | `{ town: 1, isAvailable: 1, stock: 1 }` | Town-wide multi-shop product feeds |
| **`orders`** | `{ customer: 1, createdAt: -1 }` | Customer order history lookup |
| **`orders`** | `{ shop: 1, status: 1 }` | Live shop dispatch console queue |
| **`orders`** | `{ town: 1, status: 1 }` | Town fleet dispatch board |
| **`orders`** | `{ rider: 1, status: 1 }` | Rider active assigned task board |
| **`orders`** | `{ 'payment.status': 1 }` | Cash on Delivery collection audit |
| **`shoppingslips`** | `{ customer: 1, status: 1 }` | Customer submitted slip history |
| **`shoppingslips`** | `{ shop: 1, status: 1 }` | Shop manager pending slip review queue |
| **`shoppingslips`** | `{ town: 1, status: 1 }` | Town-level slip routing |

---

## 6. Legacy Incompatibilities Discovered

Implementing the canonical Version 2.0 models revealed legacy assumptions in the existing prototype code. In strict accordance with Task 2.2 scope boundaries, route controllers were **not** rewritten in this task; the incompatibilities are documented below as requirements for subsequent implementation tasks:

1. **`backend/src/routes/orders.js`**:
   - `Order.create(...)` currently attempts to save orders with `status: 'placed'` and `statusHistory: [{ status: 'placed' }]`. This is rejected by the schema (canonical is `'pending'`).
   - Lacks mandatory `shop` and `town` foreign keys in order creation payloads.
   - `PATCH /api/orders/:id/status` permits obsolete transitions (`assigned`, `accepted`) and sets `o.status = 'assigned'` during rider allocation (canonical is `ready_for_pickup`).
   - Lacks `financials` subdocument generation.
2. **`backend/src/routes/products.js`**:
   - `Product.create(req.body)` does not require or pass `shop` and `town` references.
   - `GET /api/products` queries products globally without computing distance or filtering by shop.
3. **`backend/src/routes/auth.js`**:
   - Customer registration hardcodes `role: 'customer'`. Admin login does not distinguish between `super_admin` and `shop_manager`.
   - `GET /api/auth/riders` queries all riders globally without grouping or filtering by `town`.
4. **`backend/src/seed.js`**:
   - Creates a user with legacy `role: 'admin'`, which is rejected by the new schema.
   - Seeds sample products without `shop` or `town` foreign keys.
5. **`backend/src/routes/slips.js`**:
   - `POST /api/slips/:id/accept` creates an order with `status: 'placed'` and lacks `shop`, `town`, and `financials`.

---

## 7. ShoppingSlip Specification Gap Audit

In accordance with Section 3 of the task instructions, an audit of `ShoppingSlip` revealed the following architectural decisions and remaining gaps:

### Approved & Supported Fields (Implemented):
- `customer`, `customerName`, `phone`, `imageUrl`, `notes`, `deliveryAddress`.
- Multi-store associations: `shop` (target merchant shop) and `town` (target town).
- Quotation structure: `quotedItems` (`name`, `price`, `quantity`, `unit`), `subtotal`, `deliveryFee`, `totalQuotedAmount`, `operatorNotes`, `orderId`.
- Lifecycle status enum: `['submitted', 'reviewing', 'quoted', 'accepted', 'rejected', 'converted']`.

### Remaining Specification Gaps for Task 2.3 Review:
1. **Quotation Expiration**: The specification does not define an expiry time window (e.g. 24 hours). If market prices change before a customer accepts a quote, how is the quotation invalidated?
2. **Unassigned Slip Routing**: If a customer uploads a slip without selecting a specific shop, does the system automatically route it to the nearest grocery shop in the town, or does it land in a town pool for any shop manager to claim?
3. **Partial Availability**: If a shop manager can only fulfill 8 out of 10 items on a handwritten list, how should missing items be flagged in the quote payload?

*Recommendation*: Keep `shop` and `town` optional at initial submission so customers can either pick a specific shop or let the town dispatch route the slip. In Task 2.3, establish a 24-hour quote expiry timestamp (`quotedAt`, `expiresAt`).

---

## 8. Model Compilation and Validation Test Results

An automated test suite was created in [`backend/test-models.js`](file:///c:/Users/ASUS/Downloads/JesFi-Android-Delivery-Updated/JesFi-Android-Delivery/backend/test-models.js) and executed via `npm run test:models`.

### Test Summary:
- **Total Tests Executed**: 44
- **Passed**: 44
- **Failed**: 0
- **Execution Output**:
  ```text
  Test 1: Model Loading & Recompilation Guard
    [PASS] Town model imports idempotently without recompilation error
    [PASS] Shop model imports idempotently without recompilation error
    [PASS] User model imports idempotently without recompilation error
    [PASS] Product model imports idempotently without recompilation error
    [PASS] Order model imports idempotently without recompilation error
    [PASS] ShoppingSlip model imports idempotently without recompilation error

  Test 2: Town Model Field & Coordinate Validation
    [PASS] Valid Town instance passes schema validation
    [PASS] Default service radius is 10 km
    [PASS] Default isActive is true
    [PASS] Invalid coordinates outside [-180, 180] and [-90, 90] are rejected
    [PASS] Missing town name is rejected

  Test 3: Shop Model Validation & Category Enum
    [PASS] Valid Shop instance passes schema validation
    [PASS] Default commissionRate is 10%
    [PASS] Default opensAt is 08:00
    [PASS] Default closesAt is 21:00
    [PASS] Unauthorized category is rejected by enum validation
    [PASS] Negative commissionRate is rejected

  Test 4: User Model & Role Validation
    [PASS] Valid super_admin user passes schema validation
    [PASS] Legacy role 'admin' is rejected (canonical: 'super_admin' or 'shop_manager')
    [PASS] 'shop_manager' role is accepted with shop reference
    [PASS] 'rider' role is accepted with town reference

  Test 5: Product Model Validation & Numeric Constraints
    [PASS] Valid Product instance passes schema validation
    [PASS] Default unit is '1 unit'
    [PASS] Default isAvailable is true
    [PASS] Negative retail price is rejected
    [PASS] Negative stock is rejected
    [PASS] Product without shop reference is rejected

  Test 6: Order Model Lifecycle & Financial Validation
    [PASS] Valid Order passes schema validation
    [PASS] Default order status is strictly 'pending'
    [PASS] Default and immutable payment method is 'COD'
    [PASS] Default COD payment status is 'pending'
    [PASS] Default COD deposit status is 'not_collected'
    [PASS] Legacy status 'placed' is rejected (canonical: 'pending')
    [PASS] Legacy status 'assigned' is rejected (canonical: 'ready_for_pickup')

  Test 7: ShoppingSlip Model Validation
    [PASS] Valid ShoppingSlip passes schema validation
    [PASS] Default ShoppingSlip status is 'submitted'

  Test 8: Schema Index Registration
    [PASS] Town schema has 2dsphere spatial index on location
    [PASS] Shop schema has 2dsphere spatial index on location
    [PASS] Shop schema has compound index { town: 1, category: 1, isActive: 1 }
    [PASS] Product schema has text search index on name & description
    [PASS] Product schema has compound index { shop: 1, isAvailable: 1, stock: 1 }
    [PASS] Order schema has compound index { customer: 1, createdAt: -1 }
    [PASS] Order schema has compound index { shop: 1, status: 1 }
    [PASS] Order schema has compound index { town: 1, status: 1 }

  === VALIDATION SUMMARY ===
  Total Passed: 44
  Total Failed: 0
  ALL SCHEMA VALIDATIONS COMPLETED SUCCESSFULLY!
  ```

---

## 9. Files Modified

1. `backend/src/models/Town.js` (Created)
2. `backend/src/models/Shop.js` (Created)
3. `backend/src/models/User.js` (Modified)
4. `backend/src/models/Product.js` (Modified)
5. `backend/src/models/Order.js` (Modified)
6. `backend/src/models/ShoppingSlip.js` (Modified)
7. `backend/test-models.js` (Created)
8. `backend/package.json` (Modified: added `test:models` script)
9. `docs/TASK_2.2_DATABASE_MODELS_REPORT.md` (Created)

---

## 10. Recommendations for Task 2.3

When proceeding to Task 2.3 (Authentication, Middleware & Seeder Alignment):
1. **Refactor `src/seed.js`**: Update the seeder to instantiate 1 District, 4 Towns, sample merchant shops in each town, 2–3 delivery boys per town, and a Super Admin account.
2. **Update JWT Middleware (`src/middleware.js`)**: Ensure decoded JWT payload includes `shop` (for `shop_manager`) and `town` (for `rider`).
3. **Refactor Auth Controller (`src/routes/auth.js`)**: Add support for `shop_manager` and `super_admin` authentication routes, and update `/riders` to accept a `?townId=` query filter.

