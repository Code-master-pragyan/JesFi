# Business Rules & Operational Workflows — JesFi Multi-Store Platform

**Document Version:** 2.0.0  
**Effective Date:** November 12, 2026  
**Status:** AUTHORITATIVE (Supersedes Version 1.0 Single Dark Store Business Rules)  

---

## 1. Geographic & Operational Hierarchy

The platform is structured into a four-tier operational hierarchy:

$$\text{District} \longrightarrow \text{Towns (4 Launch Zones)} \longrightarrow \text{Merchant Shops (Multi-Category)} \longrightarrow \text{Town Delivery Fleets}$$

```mermaid
flowchart TD
    District["JesFi District (e.g. Kozhikode District)"]
    
    Town1["Town 1: Central Town"]
    Town2["Town 2: North Town"]
    Town3["Town 3: South Town"]
    Town4["Town 4: East Town"]
    
    District --> Town1
    District --> Town2
    District --> Town3
    District --> Town4
    
    Shop1A["Shop 1A: Fresh Greens (Grocery)"]
    Shop1B["Shop 1B: Town Bakers (Bakery)"]
    Fleet1["Town 1 Fleet: 2–3 Dedicated Riders"]
    
    Town1 --> Shop1A
    Town1 --> Shop1B
    Town1 --> Fleet1
    
    Shop2A["Shop 2A: North Mart (Supermarket)"]
    Fleet2["Town 2 Fleet: 2–3 Dedicated Riders"]
    Town2 --> Shop2A
    Town2 --> Fleet2
```

### 1.1 District Parameters
- **District Scope:** Initial launch covers 1 primary administrative district.
- **Governing Body:** Super Admin platform management.
- **Global Financial Oversight:** Super Admin controls all town definitions, shop approvals, platform commission rates, and overall profit-and-loss calculations.

### 1.2 Town / Cluster Parameters
- **Launch Baseline:** Exactly **4 Towns** / commercial hubs within the district.
- **Geographic Center:** Each town has central GPS coordinates (`lat`, `lng`) and a designated operating service radius in kilometers (`serviceRadiusKm`, default: 8–12 km).
- **Dedicated Fleet:** Each town has **2 to 3 dedicated Delivery Partners (Riders)** permanently attached to fulfill local orders originating in that town.

### 1.3 Merchant Shop Parameters
- **Shop Ownership:** Each shop is registered within a specific town.
- **Categories:** Diverse retail categories including Groceries, Fruits & Vegetables, Bakery, Meat & Poultry, Dairy, and Daily Essentials.
- **Management:** Each shop is managed by an authenticated **Shop Manager** via a dedicated web dashboard.
- **Catalog Independence:** Each shop sets its own retail prices, cost prices, inventory quantities, and availability.

---

## 2. Actor Roles & Permissions Matrix

The platform strictly enforces four user roles:

| Capability / Action | Customer | Rider | Shop Manager | Super Admin |
| :--- | :---: | :---: | :---: | :---: |
| **Browse products & view distance tags** | Yes | No | No | Yes |
| **Place Cash on Delivery (COD) order** | Yes | No | No | No |
| **Cancel pending order (pre-confirmation)** | Yes | No | No | Yes |
| **Manage own shop catalog (CRUD products & stock)** | No | No | Yes (Own shop only) | Yes (All shops) |
| **Receive shop order & set estimated delivery time**| No | No | Yes (Own shop only) | Override |
| **Assign delivery boy from town fleet** | No | No | Yes (Own town fleet) | Override |
| **Accept/Reject order assignment** | No | Yes | No | No |
| **Update live GPS during delivery** | No | Yes | No | No |
| **Collect COD cash from customer** | No | Yes | No | No |
| **Inspect & restock transit returned goods** | No | No | Yes (Own shop) | Audit |
| **Create & manage Towns** | No | No | No | Yes |
| **Create & onboard new Shops** | No | No | No | Yes |
| **Assign riders to Towns** | No | No | No | Yes |
| **View District P&L and commission analytics** | No | No | No | Yes |

---

## 3. Product Catalog, Distance Calculation & Multi-Shop Visibility

### 3.1 Multi-Shop Listing Model
When the same item (e.g. *“Fresh Farm Milk 500ml”* or *“Basmati Rice 5kg”*) is sold by multiple shops across different towns:
1. The customer mobile application displays the product grouped or listed with each merchant shop's offering.
2. Each product card explicitly displays:
   - Product Name, Category, Unit, and Selling Price.
   - Merchant Shop Name, Category, and Town Address.
   - **Calculated Geodesic Distance** from the customer's active delivery pin (e.g. `1.8 km away`, `6.4 km away`, `14.2 km away`).
3. Customers can filter the catalog by Category, Town, or Shop, or sort products by **Proximity (Shortest Distance First)** or **Price**.

### 3.2 Real-Time Distance Calculation
- Customer selects or GPS-locates their delivery address: $(lat_c, lng_c)$.
- Shop has fixed physical coordinates: $(lat_s, lng_s)$.
- Geodesic distance $D$ is computed on catalog fetch using MongoDB `$geoNear` aggregation or the spherical Haversine formula:
  $$D = 2R \arcsin\left(\sqrt{\sin^2\left(\frac{\Delta \phi}{2}\right) + \cos(\phi_c)\cos(\phi_s)\sin^2\left(\frac{\Delta \lambda}{2}\right)}\right)$$
  where $R = 6371\text{ km}$.
- Distance is formatted cleanly on the client (e.g., `dist < 1 km ? "${Math.round(dist * 1000)} m" : "${dist.toFixed(1)} km"`).

### 3.3 Inventory & Out-of-Stock Management
- **Shop-Level Ownership:** Stock counts are maintained independently per product per shop.
- **Out-of-Stock Toggle:** When a shop runs out of an item, the Shop Manager can either:
  1. Set `stock: 0`, or
  2. Toggle `isAvailable: false`.
- **Display Impact:** The product card for that specific shop immediately marks the item as **"Out of Stock"** or hides it from the catalog feed. If another shop 8 km away still has stock, its product card remains active and purchasable.

---

## 4. Single-Shop Cart & Checkout Rules

### 4.1 Strict Single-Shop Boundary
- A customer cart can contain items from **exactly ONE (1) shop** at a time.
- If a customer with items in their cart from *Shop A* attempts to add an item from *Shop B*, the mobile app presents an explicit prompt:
  > *"Replace cart items? Your cart contains items from [Shop A]. Would you like to clear your cart and start a new order from [Shop B]?"*
- **Rationale:** Prevents multi-hub dispatch conflicts, duplicate delivery fees, and uncoordinated multi-rider deliveries.

### 4.2 Cash on Delivery Exclusivity
- All orders are processed exclusively under **Cash on Delivery (COD)**.
- No online advance payments, credit wallets, or token transactions are permitted.

---

## 5. Canonical Order Lifecycle & State Transitions

The multi-store order lifecycle features **seven (7) canonical statuses** enriched with shop commitment and town fleet dispatch:

```mermaid
stateDiagram-v2
    [*] --> pending: Customer places order
    pending --> confirmed: Shop accepts & sets delivery time (Stock deducted)
    pending --> cancelled: Customer cancels (No stock restored)
    confirmed --> preparing: Shop starts order packaging
    confirmed --> cancelled: In-store cancellation (Stock restored atomically)
    preparing --> ready_for_pickup: Shop packs order & assigns Town Rider
    preparing --> cancelled: In-store cancellation (Stock restored atomically)
    ready_for_pickup --> out_for_delivery: Assigned Rider picks up package
    ready_for_pickup --> cancelled: In-store cancellation (Stock restored atomically)
    out_for_delivery --> delivered: Rider delivers & collects COD cash
    out_for_delivery --> cancelled: Transit cancellation (Rider returns goods to shop; requiresReconciliation)
    delivered --> [*]
    cancelled --> [*]
```

### 5.1 Step-by-Step Transition Protocol

#### 1. `pending` (Customer Order Placement)
- Customer submits checkout for a specific shop.
- Order is stored with `status: 'pending'`, `shop: shopId`, `town: townId`.
- **Inventory Action:** Stock is validated but **not** yet deducted.
- Real-time event `order:new` is emitted to the specific Shop Manager's room (`shop:<shopId>`).

#### 2. `confirmed` (Shop Commitment & Stock Reservation)
- Shop Manager reviews order items on their dashboard.
- **Mandatory Input:** Shop Manager enters **Estimated Delivery Time** (e.g. `30` or `45` minutes).
- **Atomic Stock Deduction:** Transitioning to `confirmed` executes an atomic MongoDB transaction that reserves/deducts item quantities from that shop's catalog:
  ```javascript
  await Product.updateOne({ _id: item.productId, shop: shopId, stock: { $gte: item.qty } }, { $inc: { stock: -item.qty } });
  ```
- Estimated arrival timestamp is calculated and broadcast to the customer.

#### 3. `preparing` (Merchant Packaging)
- Shop staff assemble, weigh, and bag the items.
- Order status changes to `preparing`.

#### 4. `ready_for_pickup` (Fleet Assignment)
- Order is packed and sealed at the counter.
- **Rider Assignment:** Shop Manager opens the dropdown of active delivery boys registered to their town and selects an idle rider.
- The assigned rider receives an urgent push/socket notification on their mobile screen.

#### 5. `out_for_delivery` (In-Transit)
- The delivery boy arrives at the shop, verifies the order bag, and taps **"Pick Up & Start Delivery"**.
- Rider GPS tracking activates; coordinates stream via Socket.IO to the customer and shop dashboard.

#### 6. `delivered` (COD Collection & Completion)
- Rider reaches customer doorstep, collects cash total in full, and hands over goods.
- Rider taps **"Collected ₹X Cash & Mark Delivered"** (`PATCH /api/orders/:id/collect-cod`).
- Payment status transitions: `payment.status = 'collected'`, `payment.collectedBy = riderId`.

#### 7. `cancelled` (Multi-Tier Cancellation & Inventory Invariants)
- **Pre-confirmation Cancellation (`pending`):** Customer or Shop cancels. No stock was reserved, so no inventory restoration is executed.
- **In-Store Cancellation (`confirmed`, `preparing`, `ready_for_pickup`):** Cancelled while still at the shop. The system executes an atomic transaction restoring the exact reserved quantities back to the shop's product stock.
- **Transit Cancellation (`out_for_delivery`):** Customer rejects order at the doorstep or cannot be reached. Goods are in the rider's custody.
  - **No automatic inventory restoration.**
  - `inventory.requiresReconciliation` is set to `true`.
  - Rider physically returns items to the merchant shop.
  - Shop Manager performs physical inspection and executes the audited restock workflow (`PATCH /api/orders/:id/reconcile-inventory`).

---

## 6. Financial Architecture & Profit and Loss (P&L) Engine

The Super Admin operates a centralized financial engine calculating profit, commissions, and merchant payables across all shops.

```mermaid
flowchart LR
    Customer["Customer Pays COD: ₹Total"]
    Customer --> Rider["Rider Collects Cash"]
    
    Rider --> Settlement["Settlement Calculation"]
    
    Settlement --> ShopPayout["Shop Payout: Subtotal - Commission"]
    Settlement --> PlatformProfit["Platform Net Revenue: Commission + Platform Delivery Margin"]
    Settlement --> RiderEarning["Rider Earning: Per-Delivery Rate"]
```

### 6.1 Cost & Price Structure
Each product in the database maintains two price points:
1. `price` (Retail Selling Price charged to customer).
2. `costPrice` (Wholesale / Cost of Goods Sold, optional or merchant baseline).

### 6.2 Revenue & Commission Invariants
For any completed order:
- **Order Subtotal ($S$):** $\sum (\text{item.price} \times \text{item.quantity})$
- **Customer Delivery Fee ($D_c$):** Base town fee (e.g. ₹35) or distance-tiered fee.
- **Total Amount Collected ($T$):** $S + D_c$
- **Platform Commission Rate ($C\%$):** Configurable per shop or standard platform rate (e.g., $10\%$).
- **Platform Commission Revenue ($R_{comm}$):** $S \times \frac{C}{100}$
- **Shop Merchant Payout ($P_{shop}$):** $S - R_{comm}$
- **Rider Delivery Payout ($P_{rider}$):** Fixed delivery rate per drop (e.g. ₹25).
- **Platform Delivery Margin ($M_{del}$):** $D_c - P_{rider}$
- **Platform Net Profit ($\Pi_{platform}$):** $R_{comm} + M_{del}$

### 6.3 Super Admin P&L Reporting
The Super Admin Dashboard computes dynamic real-time reporting filters:
- **By Town:** Revenue, completed orders, and delivery efficiency across Town 1, 2, 3, 4.
- **By Shop:** Gross sales, platform commission earned, and outstanding payout balance.
- **By Category:** Highest-grossing categories (Grocery vs Bakery vs Meat).
- **Daily Net Margin:** Overall platform net profit after deducting delivery expenses.
