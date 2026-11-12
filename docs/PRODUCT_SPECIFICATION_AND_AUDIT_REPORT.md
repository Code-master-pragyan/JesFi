# JESFI (ZESFI) — MASTER PRODUCT AUDIT & TECHNICAL SPECIFICATION REPORT
**Platform:** Hyperlocal Multi-Store District Marketplace  
**Document Classification:** Comprehensive Technical & Business Specification (Audit & Implementation Blueprint)  
**Version:** 2.0.0  
**Effective Date:** November 2026  
**Auditor / Lead Architect:** Senior Full-Stack Software Architect  

---

## 1. Executive Summary & Product Vision

**JesFi** (also branded as **ZesFi**) is an on-demand, district-level hyperlocal grocery and multi-category retail ordering and delivery platform. 

Unlike traditional centralized e-commerce or single dark-store setups, JesFi models the real-world commercial structure of residential districts:
1. A **District** is segmented into distinct commercial **Towns / Clusters** (initial launch baseline: **4 Towns**).
2. Each Town hosts local **Merchant Shops** across multiple retail categories (Groceries, Fruits & Vegetables, Bakery, Meat & Poultry, Dairy, Daily Essentials).
3. Delivery logistics are decentralized: each town has a dedicated fleet of **2 to 3 Delivery Partners (Riders)** permanently stationed to fulfill hyper-local orders within 30–45 minutes.
4. **Decentralized Shop Control**: Shop managers control their own catalog, pricing, inventory availability (out-of-stock toggles), order acceptance, delivery time commitments, and local delivery boy assignment.
5. **Super Admin Governance**: A central district administrator oversees all towns, onboards shops, manages fleet allocation, monitors all live orders, and calculates platform **Profit & Loss (P&L)** and merchant commission settlements.
6. **Customer Transparency**: Customers browse items enriched with real-time distance from their delivery pin (e.g., *"1.8 km away"*, *"9.5 km away"*), enabling them to pick products from nearby shops for fast delivery.
7. **Cash on Delivery (COD) Exclusivity**: 100% of transactions are executed via Cash on Delivery, eliminating gateway fees, payment drop-offs, and complex refund reconciliation.

---

## 2. Business Model & Geographic Hierarchy

### 2.1 The 4-Tier Operational Hierarchy

$$\text{District} \longrightarrow \text{4 Towns (Hubs)} \longrightarrow \text{Merchant Shops (Multi-Category)} \longrightarrow \text{Town Delivery Fleets}$$

```mermaid
flowchart TD
    District["JesFi District (e.g. Kozhikode District)<br/><b>Super Admin Command Center</b>"]
    
    Town1["Town 1: Central Hub"]
    Town2["Town 2: North Hub"]
    Town3["Town 3: South Hub"]
    Town4["Town 4: East Hub"]
    
    District --> Town1
    District --> Town2
    District --> Town3
    District --> Town4
    
    Shop1A["Shop 1A: Green Grocers (Produce)"]
    Shop1B["Shop 1B: City Bakes (Bakery)"]
    Fleet1["Town 1 Fleet: 2–3 Dedicated Riders"]
    Town1 --> Shop1A
    Town1 --> Shop1B
    Town1 --> Fleet1
    
    Shop2A["Shop 2A: North Mart (Supermarket)"]
    Shop2B["Shop 2B: Fresh Meat Hub (Poultry)"]
    Fleet2["Town 2 Fleet: 2–3 Dedicated Riders"]
    Town2 --> Shop2A
    Town2 --> Shop2B
    Town2 --> Fleet2
```

### 2.2 Operational Parameters
- **District Size**: 1 Administrative District serving an initial target of ~1,000 registered users.
- **Town Radius**: Each town operates with a defined GPS center point and an effective service radius of 8–12 km (`serviceRadiusKm`).
- **Fleet Allocation**: 2 to 3 delivery boys per town (total 8–12 active riders district-wide).
- **Cart Isolation**: Strict **Single-Shop Cart Boundary**. A customer order is fulfilled by exactly one shop and delivered by one rider.

---

## 3. Actor Roles & System Capabilities

The platform operates through **four (4) distinct authenticated roles**:

```mermaid
classDiagram
    class SuperAdmin {
        +createTown()
        +onboardShop()
        +allocateFleet()
        +viewDistrictOrders()
        +calculatePnL()
        +overrideActions()
    }
    class ShopManager {
        +manageCatalog()
        +toggleOutOfStock()
        +acceptOrderAndSetTime()
        +assignTownRider()
        +reconcileTransitReturns()
    }
    class Rider {
        +viewTownTaskBoard()
        +confirmPickup()
        +streamLiveGPS()
        +collectCODCash()
        +confirmDelivery()
    }
    class Customer {
        +setDeliveryPin()
        +browseDistanceCatalog()
        +checkoutSingleShopCOD()
        +trackLiveOrder()
        +cancelPendingOrder()
        +uploadShoppingSlip()
    }
```

### 3.1 Super Admin (District Command Center)
- **Town Management**: Create and configure the 4 launch towns, defining center coordinates and operating boundaries.
- **Merchant Onboarding**: Register shops, assign them to a town, attach shop managers, configure operating hours, and set platform commission percentages ($C\%$).
- **Fleet Allocation**: Provision delivery boys and balance the 2–3 riders per town ratio.
- **District Surveillance**: Full read/write visibility into all orders across all shops and towns in real time.
- **Profit & Loss (P&L) Engine**: Automated financial reporting calculating gross merchandise value (GMV), platform commission earned, merchant payouts due, delivery fee margins, and platform net profit.

### 3.2 Shop Manager (Merchant Web Console)
- **Catalog Management**: Add, update, and delete shop products; set selling prices, cost prices, and units.
- **Inventory Control**: Update stock numbers and instantly toggle items **"Out of Stock"** when depleted.
- **Live Dispatch Center**: Audio chime and instant notification for incoming `pending` orders.
- **Delivery Commitment**: Inputs the **Estimated Delivery Time (minutes)** upon order confirmation.
- **Fleet Dispatch**: Selects and assigns an available delivery boy from the shop's town fleet once the order is packed (`ready_for_pickup`).
- **Transit Reconciliation**: Physically inspects returned goods from transit-cancelled orders and executes audited inventory restocking.

### 3.3 Delivery Partner / Rider (Mobile Application)
- **Town-Scoped Task Board**: Receives delivery assignments originating strictly within their designated town.
- **Navigation**: One-tap external GPS navigation to the merchant shop for pickup and to the customer's doorstep.
- **Milestone Execution**: Confirms physical pickup (`out_for_delivery`) and streams real-time GPS coordinates.
- **Cash Management**: Collects the full COD cash amount from the customer and confirms delivery (`collect-cod`).

### 3.4 Customer (Mobile Application)
- **Address Book & GPS**: Saves home/work delivery addresses with verified GPS coordinates and reverse-geocoded landmarks.
- **Distance-Aware Browsing**: Searches or browses products; sees multiple listings of the same product across different shops with explicit distance indicators (e.g. *"2.4 km away"* vs *"11.0 km away"*).
- **Single-Shop Checkout**: Builds cart from one preferred shop; places order with Cash on Delivery.
- **Live Tracking**: Observes milestone progression, shop-committed estimated delivery time, and the rider's moving GPS pin on the map.
- **Pending Cancellation**: Can instantly cancel an order while it remains in `pending` before the shop accepts it.

---

## 4. End-to-End Operational Workflows

### 4.1 Order Placement to Delivery State Machine

```mermaid
sequenceDiagram
    autonumber
    actor C as Customer
    participant App as Mobile App
    participant API as Backend API
    participant DB as MongoDB
    actor S as Shop Manager
    actor R as Town Rider

    C->>App: Browses catalog (selects delivery pin)
    App->>API: GET /api/products?lat=..&lng=..
    API-->>App: Products with Shop Name & Distance ("2.4 km away")
    C->>App: Adds items from Shop A & checks out (COD)
    App->>API: POST /api/orders (shopId, items, address, deliveryLocation)
    API->>DB: Create Order (status: 'pending')
    API-->>S: Socket: 'order:new' to shop room
    
    S->>API: PATCH /api/shop/orders/:id/confirm { estimatedDeliveryMinutes: 35 }
    API->>DB: Atomic stock deduction & status: 'confirmed'
    API-->>C: Socket: 'order:confirmed' (Estimated arrival: 35 mins)
    
    S->>API: PATCH /api/shop/orders/:id/prepare (status: 'preparing')
    Note over S: Shop packages goods
    
    S->>API: PATCH /api/shop/orders/:id/assign-rider { riderId }
    API->>DB: Status: 'ready_for_pickup', rider: riderId
    API-->>R: Socket: 'order:assigned' on Rider Task Board
    
    R->>S: Arrives at shop counter & takes package
    R->>API: PATCH /api/rider/orders/:id/pickup (status: 'out_for_delivery')
    loop In-Transit GPS Streaming
        R->>API: PATCH /api/orders/:id/location { lat, lng }
        API-->>C: Socket: 'rider:location' (Live map update)
    end
    
    R->>C: Doorstep handover & collects cash
    R->>API: PATCH /api/orders/:id/collect-cod
    API->>DB: status: 'delivered', payment.status: 'collected'
    API-->>C: Order Completed Notification
```

### 4.2 Cancellation & Inventory Invariants

| Cancellation Stage | Permitted Actors | Stock Deduction Status | System Action & Invariants |
| :--- | :--- | :--- | :--- |
| **During `pending`** | Customer or Shop | Stock was **never** deducted | Status updated to `cancelled`. No database stock restoration needed. |
| **In-Store (`confirmed`, `preparing`, `ready_for_pickup`)** | Shop Manager | Stock was deducted at confirmation | Atomic transaction restores the exact quantities back to the shop's product stock. |
| **In-Transit (`out_for_delivery`)** | Rider / Customer doorstep rejection | Stock was deducted; goods are with rider | **No automatic stock restoration.** System flags `inventory.requiresReconciliation = true`. Rider returns goods to shop. Shop manager conducts physical inspection and executes audited restock for undamaged goods. |

---

## 5. Financial Architecture & Profit and Loss (P&L) Engine

```mermaid
flowchart LR
    Customer["Customer Order<br/>Subtotal (S) + Delivery Fee (D)"]
    Customer -->|Pays Full COD| Rider["Rider Collects Cash"]
    
    Rider --> Settlement["Settlement Processing"]
    
    Settlement -->|Subtotal - Commission| Shop["Shop Payout: S × (1 - C%)"]
    Settlement -->|Per-Delivery Rate| RiderPay["Rider Earning: Flat ₹25/drop"]
    Settlement -->|Platform Net Revenue| Platform["Platform Profit:<br/>Commission + Delivery Margin"]
```

### 5.1 Financial Formulas
- **Order Subtotal ($S$):** $\sum (\text{item.price} \times \text{item.quantity})$
- **Customer Delivery Fee ($D_c$):** ₹35 (base town delivery fee).
- **Total Cash Collected ($T$):** $S + D_c$
- **Platform Commission ($R_{comm}$):** $S \times \frac{C}{100}$ (where $C\%$ is configured per shop, default $10\%$).
- **Merchant Payout ($P_{shop}$):** $S - R_{comm}$
- **Rider Payout ($P_{rider}$):** Standard delivery wage (e.g. ₹25 per completed delivery).
- **Platform Delivery Fee Share ($M_{del}$):** $D_c - P_{rider} = 35 - 25 = ₹10$.
- **Platform Net Profit ($\Pi$):** $R_{comm} + M_{del}$.

---

## 6. System Architecture & Tech Stack

```text
┌─────────────────────────────────────────────────────────────────────────────────┐
│                                 CLIENT LAYER                                    │
│  ┌──────────────────────────────┐            ┌───────────────────────────────┐  │
│  │   Customer & Rider Mobile    │            │    Super Admin & Shop Web     │  │
│  │   React Native + Expo SDK 54 │            │    React 18 + Vite + Tailwind │  │
│  └──────────────┬───────────────┘            └───────────────┬───────────────┘  │
└─────────────────┼────────────────────────────────────────────┼──────────────────┘
                  │ HTTPS REST / WSS WebSockets                │
┌─────────────────▼────────────────────────────────────────────▼──────────────────┐
│                             BACKEND ENGINE (Node.js)                            │
│  ┌───────────────────────────────────────────────────────────────────────────┐  │
│  │ Express.js API Gateway (Helmet, CORS, Rate-Limiting, JWT Auth Guards)     │  │
│  ├───────────────────────────────────────────────────────────────────────────┤  │
│  │ Socket.IO Server (Room Isolation: shop:<id>, order:<id>, town:<id>)       │  │
│  ├───────────────────────────────────────────────────────────────────────────┤  │
│  │ Geospatial Engine (MongoDB $geoNear 2dsphere / Haversine Distance)        │  │
│  ├───────────────────────────────────────────────────────────────────────────┤  │
│  │ Multi-Document ACID Transactions (Inventory Deduction & Restoration)      │  │
│  └──────────────────────────────────────┬────────────────────────────────────┘  │
└─────────────────────────────────────────┼───────────────────────────────────────┘
                                          │
┌─────────────────────────────────────────▼───────────────────────────────────────┐
│                                STORAGE LAYER                                    │
│  ┌──────────────────────────────────────┐    ┌───────────────────────────────┐  │
│  │ MongoDB Atlas M0 (Replica Set)       │    │ Cloudinary Media CDN          │  │
│  │ Towns, Shops, Users, Products, Orders│    │ Product & Shopping Slip Images│  │
│  └──────────────────────────────────────┘    └───────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────────────┘
```

---

## 7. Canonical Database Schema (Mongoose Models)

### 7.1 `Town` Model (`backend/src/models/Town.js`)
```javascript
const mongoose = require('mongoose');

const townSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, unique: true },
  district: { type: String, required: true, default: 'Kozhikode', trim: true },
  location: {
    type: { type: String, enum: ['Point'], default: 'Point' },
    coordinates: { type: [Number], required: true } // [longitude, latitude]
  },
  serviceRadiusKm: { type: Number, required: true, default: 10, min: 1 },
  isActive: { type: Boolean, default: true, index: true }
}, { timestamps: true });

townSchema.index({ location: '2dsphere' });
module.exports = mongoose.model('Town', townSchema);
```

### 7.2 `Shop` Model (`backend/src/models/Shop.js`)
```javascript
const mongoose = require('mongoose');

const shopSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  town: { type: mongoose.Schema.Types.ObjectId, ref: 'Town', required: true, index: true },
  category: { 
    type: String, 
    required: true, 
    enum: ['Grocery', 'Fruits & Vegetables', 'Bakery', 'Meat & Poultry', 'Dairy', 'Daily Essentials', 'General'],
    default: 'Grocery',
    index: true 
  },
  address: { type: String, required: true, trim: true },
  location: {
    type: { type: String, enum: ['Point'], default: 'Point' },
    coordinates: { type: [Number], required: true } // [longitude, latitude]
  },
  phone: { type: String, required: true, trim: true },
  manager: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  commissionRate: { type: Number, required: true, default: 10, min: 0, max: 100 },
  isActive: { type: Boolean, default: true, index: true },
  operatingHours: {
    opensAt: { type: String, default: '08:00' },
    closesAt: { type: String, default: '21:00' }
  }
}, { timestamps: true });

shopSchema.index({ location: '2dsphere' });
shopSchema.index({ town: 1, category: 1, isActive: 1 });
module.exports = mongoose.model('Shop', shopSchema);
```

### 7.3 `User` Model (`backend/src/models/User.js`)
```javascript
const mongoose = require('mongoose');

const addressSchema = new mongoose.Schema({
  label: { type: String, required: true, trim: true },
  address: { type: String, required: true, trim: true },
  lat: { type: Number, required: true, min: -90, max: 90 },
  lng: { type: Number, required: true, min: -180, max: 180 },
  isDefault: { type: Boolean, default: false }
}, { timestamps: true });

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
  phone: { type: String, default: '', trim: true },
  passwordHash: { type: String, required: true, select: false },
  role: { 
    type: String, 
    enum: ['customer', 'rider', 'shop_manager', 'super_admin'], 
    default: 'customer', 
    index: true 
  },
  isActive: { type: Boolean, default: true },
  addresses: { type: [addressSchema], default: [] },
  shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', default: null }, // If shop_manager
  town: { type: mongoose.Schema.Types.ObjectId, ref: 'Town', default: null }  // If rider
}, { timestamps: true });

module.exports = mongoose.model('User', userSchema);
```

### 7.4 `Product` Model (`backend/src/models/Product.js`)
```javascript
const mongoose = require('mongoose');

const productSchema = new mongoose.Schema({
  shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true, index: true },
  town: { type: mongoose.Schema.Types.ObjectId, ref: 'Town', required: true, index: true },
  name: { type: String, required: true, trim: true },
  category: { type: String, required: true, trim: true, index: true },
  description: { type: String, default: '', trim: true },
  unit: { type: String, default: '1 unit', trim: true },
  price: { type: Number, required: true, min: 0 },
  costPrice: { type: Number, default: 0, min: 0 },
  originalPrice: { type: Number, min: 0 },
  stock: { type: Number, default: 0, min: 0 },
  image: { type: String, default: '' },
  isAvailable: { type: Boolean, default: true, index: true }
}, { timestamps: true });

productSchema.index({ name: 'text', description: 'text' });
productSchema.index({ shop: 1, isAvailable: 1, stock: 1 });
productSchema.index({ town: 1, isAvailable: 1, stock: 1 });
module.exports = mongoose.model('Product', productSchema);
```

### 7.5 `Order` Model (`backend/src/models/Order.js`)
```javascript
const mongoose = require('mongoose');

const orderItemSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  name: { type: String, required: true },
  price: { type: Number, required: true, min: 0 },
  costPrice: { type: Number, default: 0, min: 0 },
  quantity: { type: Number, required: true, min: 1 },
  image: { type: String, default: '' }
}, { _id: false });

const orderStatusHistorySchema = new mongoose.Schema({
  status: { type: String, required: true },
  at: { type: Date, default: Date.now },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
}, { _id: false });

const orderSchema = new mongoose.Schema({
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  customerName: { type: String, required: true },
  phone: { type: String, required: true },
  address: { type: String, required: true },
  deliveryLocation: {
    lat: { type: Number, required: true, min: -90, max: 90 },
    lng: { type: Number, required: true, min: -180, max: 180 }
  },
  shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true, index: true },
  town: { type: mongoose.Schema.Types.ObjectId, ref: 'Town', required: true, index: true },
  items: { type: [orderItemSchema], required: true },
  subtotal: { type: Number, required: true, min: 0 },
  deliveryFee: { type: Number, required: true, default: 35, min: 0 },
  totalAmount: { type: Number, required: true, min: 0 },
  
  estimatedDeliveryMinutes: { type: Number, default: null },
  estimatedDeliveryAt: { type: Date, default: null },
  
  status: {
    type: String,
    enum: ['pending', 'confirmed', 'preparing', 'ready_for_pickup', 'out_for_delivery', 'delivered', 'cancelled'],
    default: 'pending',
    index: true
  },
  statusHistory: { type: [orderStatusHistorySchema], default: () => [{ status: 'pending' }] },
  cancellationReason: { type: String, default: '' },
  cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  
  financials: {
    platformCommissionRate: { type: Number, required: true, default: 10 },
    platformCommissionAmount: { type: Number, required: true, default: 0 },
    shopPayoutAmount: { type: Number, required: true, default: 0 },
    riderPayoutAmount: { type: Number, required: true, default: 0 },
    platformNetProfit: { type: Number, required: true, default: 0 }
  },
  
  inventory: {
    reserved: { type: Boolean, default: false },
    reservedAt: { type: Date, default: null },
    restored: { type: Boolean, default: false },
    restoredAt: { type: Date, default: null },
    requiresReconciliation: { type: Boolean, default: false, index: true },
    reconciliation: { type: Object, default: null }
  },
  
  rider: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
  riderLocation: { lat: Number, lng: Number, updatedAt: Date },
  
  payment: {
    method: { type: String, default: 'COD', immutable: true },
    status: { type: String, enum: ['pending', 'collected'], default: 'pending', index: true },
    collectedAt: { type: Date, default: null },
    collectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    depositStatus: { 
      type: String, 
      enum: ['not_collected', 'held_by_rider', 'deposited_at_shop', 'settled'], 
      default: 'not_collected' 
    },
    depositedAt: { type: Date, default: null }
  }
}, { timestamps: true });

module.exports = mongoose.model('Order', orderSchema);
```

---

## 8. Canonical REST API & Real-Time Events Contract

### 8.1 Customer APIs
- `GET /api/products?lat=..&lng=..&search=..&category=..`: Distance-enriched product feed sorted by proximity.
- `GET /api/towns`: List active towns in the district.
- `GET /api/shops?townId=..`: List shops within a town.
- `POST /api/orders`: Place single-shop COD order (status set to `pending`).
- `GET /api/orders/mine`: Customer order history.
- `GET /api/orders/:id`: Full order tracking details.
- `PATCH /api/orders/:id/cancel`: Customer cancellation (valid strictly in `pending`).
- `POST /api/uploads/slip`: Cloudinary upload of shopping slip photo.
- `POST /api/slips`: Submit slip to a target shop.

### 8.2 Shop Manager APIs
- `GET /api/shop/products`: List products belonging to this shop.
- `POST /api/shop/products`: Add product to shop catalog.
- `PATCH /api/shop/products/:id`: Update price, unit, or details.
- `PATCH /api/shop/products/:id/stock`: Update stock or toggle out-of-stock.
- `DELETE /api/shop/products/:id`: Remove product.
- `GET /api/shop/orders?status=..`: Live shop order queue.
- `PATCH /api/shop/orders/:id/confirm`: Accept order, enter `estimatedDeliveryMinutes`, and execute atomic stock deduction.
- `PATCH /api/shop/orders/:id/prepare`: Advance order to `preparing`.
- `PATCH /api/shop/orders/:id/assign-rider`: Set `ready_for_pickup` and assign an available town delivery boy.
- `PATCH /api/shop/orders/:id/reconcile-inventory`: Restock physically inspected goods from transit cancellations.

### 8.3 Delivery Partner (Rider) APIs
- `GET /api/rider/orders`: View active assigned delivery tasks in the rider's town.
- `PATCH /api/rider/orders/:id/pickup`: Confirm order collection from shop (`out_for_delivery`).
- `PATCH /api/orders/:id/location`: Stream live GPS coordinates (`lat`, `lng`).
- `PATCH /api/orders/:id/collect-cod`: Mark cash collected and complete delivery (`delivered`).

### 8.4 Super Admin APIs
- `GET/POST/PATCH /api/admin/towns`: Manage the 4 district towns and their boundaries.
- `GET/POST/PATCH /api/admin/shops`: Onboard merchant shops, link to towns, and set commission rates.
- `GET/PATCH /api/admin/riders`: Allocate delivery boys to specific town zones.
- `GET /api/admin/orders`: Global live order stream across all shops and towns.
- `GET /api/admin/analytics/pnl`: Profit & Loss calculation report with breakdowns by shop and town.

### 8.5 Real-Time Socket.IO Matrix
- `order:new` $\to$ Emitted to `shop:<shopId>` on new customer order.
- `order:confirmed` $\to$ Emitted to `order:<orderId>` with estimated delivery time.
- `order:assigned` $\to$ Emitted to `rider:<riderId>` when shop assigns delivery partner.
- `rider:location` $\to$ Emitted to `order:<orderId>` broadcasting rider GPS.
- `order:updated` $\to$ Broadcast on status milestone changes.

---

## 9. Codebase Audit & Gap Analysis

| Component | Status in Existing Codebase | Gap Against Version 2.0.0 Architecture | Remediation in Backend Development |
| :--- | :--- | :--- | :--- |
| **`backend/src/models/Town.js`** | Missing | No town entity exists | Create `Town.js` with 2dsphere index |
| **`backend/src/models/Shop.js`** | Missing | No shop entity exists | Create `Shop.js` with town ref & 2dsphere index |
| **`backend/src/models/User.js`** | Partial | Role enum is `['customer', 'admin', 'rider']` | Add `shop_manager`, `super_admin`, `shop`, `town` |
| **`backend/src/models/Product.js`**| Partial | Global products, no shop or town reference | Add `shop`, `town`, and `costPrice` fields |
| **`backend/src/models/Order.js`** | Incompatible | Legacy statuses (`placed`, `assigned`); no shop/town | Align with 7 statuses, `shop`, `town`, `financials` |
| **`backend/src/routes/orders.js`** | Incompatible | Deducts stock at `placed`; no shop acceptance | Refactor stock deduction to `pending` $\to$ `confirmed` |
| **Media Uploads** | Missing | No `cloudinary` or `multer` installed | Install packages & implement `/api/uploads` route |
| **Lockfiles & Node Modules** | Missing | No `package-lock.json` or `node_modules` | Run clean install to generate lockfile |
| **Seeder Script (`seed.js`)** | Outdated | Seeds single admin & 4 general products | Update to seed 1 District, 4 Towns, sample shops, and 2-3 riders per town |

---

## 10. Step-by-Step Backend Development Execution Plan

To begin backend implementation cleanly, follow this exact sequence:

```mermaid
flowchart TD
    Step1["Step 1: Initialize Git & Repository Baseline"]
    Step2["Step 2: Install Backend Packages & Generate Lockfile<br/>(express, mongoose, socket.io, cloudinary, multer, etc.)"]
    Step3["Step 3: Implement Database Models<br/>(Town, Shop, User, Product, Order, ShoppingSlip)"]
    Step4["Step 4: Update Middleware & Role Guards<br/>(JWT auth decoding shop and town IDs)"]
    Step5["Step 5: Build Cloudinary Media Upload Routes<br/>(POST /api/uploads/slip, POST /api/uploads/product)"]
    Step6["Step 6: Implement Core Business Route Controllers<br/>(Towns, Shops, Distance-Aware Products, Order Lifecycle)"]
    Step7["Step 7: Implement Super Admin P&L Analytics Engine"]
    Step8["Step 8: Update Seeder Script & Verify Syntax"]

    Step1 --> Step2 --> Step3 --> Step4 --> Step5 --> Step6 --> Step7 --> Step8
```

### Immediate Action Items for Backend Development:
1. **Initialize Git**:
   ```powershell
   git init
   git add .
   git commit -m "chore: baseline repository and v2.0.0 multi-store architecture documentation"
   ```
2. **Install Backend Dependencies**:
   ```powershell
   cd backend
   npm install cloudinary multer multer-storage-cloudinary
   ```
3. **Configure `.env`**:
   Ensure `MONGODB_URI`, `JWT_SECRET`, and Cloudinary credentials (`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`) are configured.
4. **Deploy Mongoose Models**: Write `Town.js`, `Shop.js`, update `User.js`, `Product.js`, and `Order.js` strictly following the canonical schemas in Section 7.
5. **Run Seeder & Test Routes**: Execute `node src/seed.js` and verify all endpoints via REST tests.

