# REST API Specification — JesFi Multi-Store Platform

**Document Version:** 2.0.0  
**Effective Date:** November 12, 2026  
**Status:** AUTHORITATIVE (Supersedes Version 1.0 Single Dark Store API)  

---

## 1. Authentication & Role Guards

All endpoints requiring authentication must include the HTTP Header:
```http
Authorization: Bearer <JWT_TOKEN>
```
The verified JWT decodes to: `{ sub: user._id, role: ['customer', 'rider', 'shop_manager', 'super_admin'], shop?: shopId, town?: townId }`.

---

## 2. Customer Endpoints

### 2.1 Distance-Enriched Product Feed
**`GET /api/products`**  
Returns products across merchant shops enriched with calculated distance from the customer's delivery location.

- **Query Parameters:**
  - `lat` (number, required for distance): Customer latitude.
  - `lng` (number, required for distance): Customer longitude.
  - `category` (string, optional): Filter by category.
  - `search` (string, optional): Full-text search term.
  - `townId` (string, optional): Filter by town.
  - `shopId` (string, optional): Filter by specific shop.
  - `sortBy` (string, optional): `'proximity'` (default when lat/lng provided), `'price_asc'`, `'price_desc'`.
- **Response `200 OK`:**
  ```json
  [
    {
      "_id": "6732a101b0c9a1001",
      "name": "Fresh Farm Milk",
      "category": "Dairy",
      "unit": "500 ml",
      "price": 28,
      "originalPrice": 30,
      "stock": 45,
      "image": "https://res.cloudinary.com/.../milk.webp",
      "isAvailable": true,
      "shop": {
        "_id": "6732a201b0c9a1002",
        "name": "North Town Dairy",
        "category": "Dairy",
        "address": "Main Bazaar, North Town"
      },
      "town": {
        "_id": "6732a301b0c9a1003",
        "name": "North Town"
      },
      "distance": {
        "km": 2.4,
        "text": "2.4 km away"
      }
    },
    {
      "_id": "6732a101b0c9a1004",
      "name": "Fresh Farm Milk",
      "category": "Dairy",
      "unit": "500 ml",
      "price": 27,
      "originalPrice": 29,
      "stock": 12,
      "image": "https://res.cloudinary.com/.../milk.webp",
      "isAvailable": true,
      "shop": {
        "_id": "6732a201b0c9a1005",
        "name": "Central Supermarket",
        "category": "Grocery",
        "address": "High Street, Central Town"
      },
      "town": {
        "_id": "6732a301b0c9a1006",
        "name": "Central Town"
      },
      "distance": {
        "km": 8.7,
        "text": "8.7 km away"
      }
    }
  ]
  ```

---

### 2.2 Single-Shop Checkout (COD)
**`POST /api/orders`**  
Places an order with a single merchant shop.

- **Headers:** `Authorization: Bearer <customer_token>`
- **Request Body:**
  ```json
  {
    "shopId": "6732a201b0c9a1002",
    "customerName": "Rahul Sharma",
    "phone": "+919876543210",
    "address": "Flat 302, Green Valley Apartments, North Town",
    "deliveryLocation": { "lat": 11.2588, "lng": 75.7804 },
    "instructions": "Leave at front door",
    "items": [
      { "productId": "6732a101b0c9a1001", "quantity": 2 }
    ]
  }
  ```
- **Validation Rules:**
  - All items must belong to the specified `shopId`.
  - Stock is checked but **not** yet deducted (deduction occurs at `confirmed`).
- **Response `201 Created`:** Returns created Order with `status: 'pending'`.

---

### 2.3 Customer Order Cancellation
**`PATCH /api/orders/:id/cancel`**  
Permitted strictly while order status is `pending`.

- **Headers:** `Authorization: Bearer <customer_token>`
- **Response `200 OK`:** Order status updated to `cancelled`. No inventory restoration is needed because stock was never reserved.

---

## 3. Shop Manager Endpoints

### 3.1 Catalog & Stock Management
- **`GET /api/shop/products`**: List all products belonging to the authenticated manager's shop.
- **`POST /api/shop/products`**: Add a new product to the shop.
- **`PATCH /api/shop/products/:id`**: Update price, cost price, unit, or description.
- **`PATCH /api/shop/products/:id/stock`**: Update inventory count or toggle `isAvailable` (Out of Stock).
- **`DELETE /api/shop/products/:id`**: Soft or hard delete product from the shop.

---

### 3.2 Order Management & Delivery Commitment

#### Confirm Order & Set Delivery Time
**`PATCH /api/shop/orders/:id/confirm`**  
The shop manager accepts the incoming order and commits to an estimated delivery time.

- **Headers:** `Authorization: Bearer <shop_manager_token>`
- **Request Body:**
  ```json
  {
    "estimatedDeliveryMinutes": 35
  }
  ```
- **Behavior:**
  - Atomically reserves/deducts stock for all line items from the shop's catalog.
  - Sets `status: 'confirmed'`.
  - Computes `estimatedDeliveryAt = Date.now() + (35 * 60 * 1000)`.
  - Emits real-time event `order:confirmed` to customer.
- **Response `200 OK`:** Updated Order object.

#### Advance Preparation
**`PATCH /api/shop/orders/:id/prepare`**  
Advances order from `confirmed` $\to$ `preparing`.

#### Advance to Ready & Assign Town Rider
**`PATCH /api/shop/orders/:id/assign-rider`**  
Advances order to `ready_for_pickup` and assigns an available delivery partner from the shop's town fleet.

- **Headers:** `Authorization: Bearer <shop_manager_token>`
- **Request Body:**
  ```json
  {
    "riderId": "6732a901b0c9a1099"
  }
  ```
- **Validation:** Verifies that `riderId` is an active user with `role: 'rider'` assigned to the same `townId` as the shop.
- **Response `200 OK`:** Order updated to `status: 'ready_for_pickup'`, `rider: riderId`.

---

### 3.3 Transit Return Inspection & Reconciliation
**`PATCH /api/shop/orders/:id/reconcile-inventory`**  
Executed by the Shop Manager when goods from an order cancelled in transit (`out_for_delivery`) are physically returned by the rider.

- **Headers:** `Authorization: Bearer <shop_manager_token>`
- **Request Body:**
  ```json
  {
    "reconciliationId": "rec_shop_89231478",
    "closureReason": "Transit cancellation returned to shop counter",
    "auditNotes": "Milk packet intact; bread package crushed",
    "items": [
      {
        "productId": "6732a101b0c9a1001",
        "returnedQuantity": 2,
        "acceptedRestockQuantity": 1,
        "rejectedDamagedQuantity": 1,
        "rejectionReason": "packaging_crushed"
      }
    ]
  }
  ```
- **Behavior:** Restores strictly the `acceptedRestockQuantity` to the shop's product stock within an atomic transaction.

---

## 4. Delivery Partner (Rider) Endpoints

### 4.1 Town-Scoped Assigned Deliveries
**`GET /api/rider/orders`**  
Returns active deliveries assigned to the authenticated rider within their town.

### 4.2 Pickup & Start Delivery
**`PATCH /api/rider/orders/:id/pickup`**  
Rider confirms physical pickup at the shop counter. Transitions status from `ready_for_pickup` $\to$ `out_for_delivery`.

### 4.3 Live GPS Streaming
**`PATCH /api/orders/:id/location`**  
Rider broadcasts real-time GPS coordinates (`lat`, `lng`). Coordinates are saved and broadcasted to customer and shop dashboard rooms via Socket.IO.

### 4.4 Cash on Delivery Collection
**`PATCH /api/orders/:id/collect-cod`**  
Rider collects the exact total cash from the customer upon delivery.

- **Headers:** `Authorization: Bearer <rider_token>`
- **Behavior:**
  - Sets `payment.status = 'collected'`, `payment.collectedBy = req.user._id`, `payment.depositStatus = 'held_by_rider'`.
  - Sets `status: 'delivered'`.
- **Response `200 OK`:** Order completed.

---

## 5. Super Admin Endpoints (District Command Center)

### 5.1 Towns Management
- **`GET /api/admin/towns`**: List all towns in the district with active shop count and fleet count.
- **`POST /api/admin/towns`**: Create a new town cluster (`name`, `coordinates`, `serviceRadiusKm`).
- **`PATCH /api/admin/towns/:id`**: Update town parameters or toggle active status.

---

### 5.2 Shops Management
- **`GET /api/admin/shops`**: List all shops across all towns (filterable by town or category).
- **`POST /api/admin/shops`**: Onboard a new merchant shop, attach to a town, assign manager user, and set platform commission rate ($C\%$).
- **`PATCH /api/admin/shops/:id`**: Update shop metadata, change commission rate, or toggle active status.

---

### 5.3 Delivery Fleet Allocation
- **`GET /api/admin/riders`**: List all delivery partners grouped by town.
- **`PATCH /api/admin/riders/:id/town`**: Assign or reallocate a delivery boy to a different town (to balance the 2–3 riders per town ratio).

---

### 5.4 District-Wide Profit & Loss (P&L) Analytics
**`GET /api/admin/analytics/pnl`**  
Computes district-wide financial metrics and merchant balances.

- **Headers:** `Authorization: Bearer <super_admin_token>`
- **Query Parameters:** `from` (ISO Date), `to` (ISO Date), `townId` (optional), `shopId` (optional).
- **Response `200 OK`:**
  ```json
  {
    "period": { "from": "2026-11-01", "to": "2026-11-12" },
    "summary": {
      "totalOrdersCompleted": 184,
      "grossSalesVolume": 142650,
      "totalDeliveryFeesCollected": 6440,
      "platformCommissionRevenue": 14265,
      "platformDeliveryMargin": 1840,
      "platformNetProfit": 16105,
      "totalMerchantPayoutDue": 128385
    },
    "breakdownByTown": [
      {
        "townId": "6732a301b0c9a1003",
        "townName": "North Town",
        "ordersCompleted": 62,
        "salesVolume": 48100,
        "commissionEarned": 4810
      }
    ],
    "breakdownByShop": [
      {
        "shopId": "6732a201b0c9a1002",
        "shopName": "North Town Dairy",
        "ordersCompleted": 38,
        "salesVolume": 29400,
        "commissionPaid": 2940,
        "netPayoutDue": 26460
      }
    ]
  }
  ```
