# Architecture Decisions Document (ADD) — JesFi Hyperlocal Multi-Store Platform

**Document Version:** 2.0.0  
**Effective Date:** November 12, 2026  
**Status:** AUTHORITATIVE (Supersedes Version 1.0 Single Dark Store Architecture)  

---

## 1. Context & Business Scale

JesFi (ZesFi) is evolving from a single dark-store prototype into a **District-Level Hyperlocal Multi-Store Grocery & Multi-Category Marketplace**.

- **Geographic Focus:** Exactly **ONE (1) District** comprising **multiple Towns** (initial launch baseline: **4 Towns / Geographic Clusters**).
- **Vendor Structure:** Multiple merchant **Shops** across diverse retail categories (Groceries, Fruits & Vegetables, Dairy, Bakery, Meat, Essentials) distributed across the 4 towns.
- **Logistics & Fleet:** Hyperlocal decentralized fleet: **2 to 3 dedicated Delivery Partners (Riders)** stationed per town/location.
- **Administrative Hierarchy:**
  1. **Super Admin**: Central district-wide authority managing towns, onboarding shops, overseeing all orders, and controlling district Profit & Loss (P&L) and platform commissions.
  2. **Shop Manager**: Dedicated web dashboard per shop for merchant catalog management (add/edit/delete products, price, stock, out-of-stock toggles), order acceptance, delivery time commitment, and rider assignment from the town fleet.
  3. **Delivery Partner (Rider)**: Local delivery boy fulfilling orders within their assigned town, sharing live GPS, and collecting Cash on Delivery (COD).
  4. **Customer**: Mobile app user browsing distance-tagged products across nearby shops, viewing relative proximity (e.g. "5 km away", "15 km away"), and placing shop-specific COD orders.
- **Payment Method:** Strictly **Cash on Delivery (COD)**. Online payment gateways remain excluded.

---

## 2. Core Architecture Decisions

### ADR-01: District-Town-Shop Multi-Vendor Hierarchy
- **Decision:** The platform topology is organized hierarchically into:
  $$\text{District} \longrightarrow \text{Towns (Zones)} \longrightarrow \text{Shops} \longrightarrow \text{Products \& Orders}$$
- **Rationale:** Residential districts in semi-urban and tier-2/3 regions operate through local commercial town hubs. A centralized single dark store cannot economically serve a full district due to transit distance and perishable goods spoilage. Distributing merchant shops across 4 towns with dedicated town delivery boys ensures 30–45 minute fulfillment.
- **Implications:**
  - Database introduces explicit `towns` and `shops` collections.
  - Every shop is tethered to a specific town with latitude/longitude coordinates.
  - Delivery boys (riders) are registered and assigned to a specific town zone.
  - Order fulfillment is localized: orders placed with a shop in Town A are delivered by a rider stationed in Town A.

---

### ADR-02: Distance-Aware Product Catalog & Shop Proximity
- **Decision:** Products belong directly to individual shops. When a product is stocked by multiple shops across different towns, the customer app displays multiple product-shop cards indicating:
  - Product details and unit price.
  - Merchant Shop Name, Category, and Town Address.
  - Real-time geodesic distance from the customer's selected delivery pin (e.g. *"2.4 km away"*, *"12.8 km away"*).
- **Rationale:** Empowers customers to choose between faster local delivery from a nearby neighborhood shop versus ordering specialty items from a distant town shop.
- **Technical Strategy:**
  - MongoDB 2dsphere geospatial indexing on `shops.location` (`type: 'Point', coordinates: [lng, lat]`).
  - Catalog query computes distance using MongoDB `$geoNear` or the Haversine spherical formula between `customerDeliveryPin` and `shop.location`.
  - Stock levels and availability are controlled independently by each shop manager. When a shop runs out of stock, only that shop's listing is toggled inactive/out-of-stock.

---

### ADR-03: Shop-Controlled Fulfillment & Delivery Time Commitment
- **Decision:** Order acceptance, preparation timing, and rider assignment are decentralized to the **Shop Manager Dashboard**.
- **Workflow:**
  1. Customer places order for Shop $S$ in Town $T$.
  2. Order is instantly routed to Shop $S$'s dashboard with live audio/visual notification.
  3. **Shop Manager confirms order and sets the Estimated Delivery Time** (e.g., 30 minutes, 45 minutes) based on current preparation queue.
  4. **Shop Manager assigns an available Delivery Boy** from Town $T$'s active fleet.
  5. The chosen rider receives the pickup assignment, collects the order from the shop, and delivers to the customer.

---

### ADR-04: Super Admin Centralized Governance & Financial P&L Engine
- **Decision:** A unified Super Admin Portal oversees all district operations and financial performance.
- **Super Admin Capabilities:**
  - Create and configure Towns / Geographic Clusters.
  - Onboard new Merchant Shops and provision Shop Manager credentials.
  - Provision and assign Delivery Boys to specific Towns.
  - Real-time global observability: view live order pipelines across all shops and towns simultaneously.
  - **Profit & Loss (P&L) Engine:**
    - Tracks Wholesale/Cost Price (`costPrice`) vs Retail Selling Price (`price`).
    - Configures merchant platform commission percentages ($C\%$) or fixed margins per shop/category.
    - Computes platform net revenue: $\text{Commission} + \text{Platform Delivery Fee Share}$.
    - Calculates merchant payouts and delivery boy payouts.
  - Global operational override: ability to pause shops, reassign orders, or adjust system parameters.

---

### ADR-05: Single-Shop Order Boundaries
- **Decision:** A customer checkout cart contains items from **exactly ONE (1) shop** per order.
- **Rationale:** Cross-shop multi-vendor carts in a hyperlocal grocery context create multiple split deliveries, doubled delivery fees, conflicting delivery timings, and rider coordination bottlenecks. If a customer wishes to buy from two different shops, they place two independent orders.
- **Implication:** The mobile cart validates that all items originate from the same `shopId`. Selecting items from a second shop prompts the customer to either clear the existing cart or checkout the current shop first.

---

### ADR-06: Cash on Delivery (COD) & Hyperlocal Settlement
- **Decision:** COD remains the exclusive payment method.
- **Collection & Remittance Flow:**
  1. Rider collects total cash amount from the customer upon physical handover.
  2. Rider records cash collection via Rider mobile app (`PATCH /api/orders/:id/collect-cod`).
  3. Rider deposits collected cash at the merchant shop or designated town collection hub at the end of their shift.
  4. Super Admin dashboard tracks total cash collected, merchant payables, rider delivery fees, and platform net profit.
- **Exclusions:** Razorpay, Stripe, digital wallets, and online payment gateways remain strictly excluded.

---

### ADR-07: Media Storage & Ephemeral Cloud Hosting
- **Decision:** Cloudinary remains the persistent media storage layer; Render Free and MongoDB Atlas M0 remain the deployment footprint.
- **Cloudinary Usage:**
  - Product images uploaded by Shop Managers or Super Admin are hosted on Cloudinary with auto-WebP conversion.
  - Customer shopping-slip photos are securely streamed to Cloudinary.
- **Atlas M0 Multi-Store Scaling Considerations:**
  - Shared cluster tier requires lean document modeling and strict indexing on `shop`, `town`, and `location`.
  - Multi-store catalog queries must leverage compound indexes: `{ town: 1, isAvailable: 1, category: 1 }` and 2dsphere spatial indexes.

---

### ADR-08: Shopping-Slip Quotation in Multi-Shop Context
- **Decision:** When a customer uploads a handwritten shopping slip, they select their preferred target shop or town.
- **Quotation Handling:**
  - The targeted shop manager receives the slip image.
  - The shop manager itemizes the available products from their catalog and generates the quote.
  - Once accepted by the customer, it converts into a standard shop order for fulfillment.
