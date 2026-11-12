# Development Sequence & Milestones — JesFi Multi-Store Platform

**Document Version:** 2.0.0  
**Effective Date:** November 12, 2026  
**Status:** AUTHORITATIVE (Supersedes Version 1.0 Single Dark Store Sequence)  

---

## 1. Overview of Stage 2 Implementation

Stage 2 transforms the JesFi prototype into an operational **District Multi-Store Marketplace** through six logical milestones.

```mermaid
flowchart TD
    M1["Milestone 2.1: Multi-Vendor Core Architecture & Schemas"]
    M2["Milestone 2.2: Super Admin Command Center & P&L Engine"]
    M3["Milestone 2.3: Shop Manager Operations Portal"]
    M4["Milestone 2.4: Customer Mobile App & Proximity Browsing"]
    M5["Milestone 2.5: Rider Town Fulfillment & COD Collection"]
    M6["Milestone 2.6: Multi-Town End-to-End Staging & QA"]

    M1 --> M2
    M1 --> M3
    M1 --> M4
    M3 --> M5
    M4 --> M6
    M5 --> M6
```

---

## 2. Milestone Breakdown

### Milestone 2.1 — Multi-Vendor Core Architecture & Infrastructure Refinement
**Goal:** Establish database models, role authentication, media upload, and package lockfiles.
1. **Initialize Git Repository:** Run `git init` and commit baseline Stage 1 & 2 documentation.
2. **Package & Lockfile Standardization:**
   - Install dependencies in `backend`, `mobile-app`, and `admin-dashboard`.
   - Add `cloudinary`, `multer` in backend.
   - Add `expo-image-picker`, `@react-native-async-storage/async-storage` in mobile.
3. **Database Schemas & Models:**
   - Implement `Town.js` (with 2dsphere index).
   - Implement `Shop.js` (with 2dsphere index and town reference).
   - Update `User.js` with roles `['customer', 'rider', 'shop_manager', 'super_admin']`, `shop`, and `town`.
   - Update `Product.js` with `shop`, `town`, and `costPrice`.
   - Update `Order.js` with `shop`, `town`, `estimatedDeliveryMinutes`, `financials`, `payment.depositStatus`, and `inventory.reconciliation`.
4. **Media Handling:** Implement `POST /api/uploads/slip` and `POST /api/uploads/product` with Cloudinary streaming.
5. **Database Seeder:** Update `src/seed.js` to seed 1 District, 4 Towns, sample shops in each town, 2–3 delivery boys per town, and Super Admin account.

---

### Milestone 2.2 — Super Admin Command Center & Financial P&L Engine
**Goal:** Web interface for district-wide governance, shop onboarding, and financial auditing.
1. **Towns & Clusters Management:** UI to create/edit the 4 towns and configure service radius.
2. **Shop Merchant Onboarding:** UI to register shops, select town, assign shop manager, and set platform commission percentage ($C\%$).
3. **Delivery Fleet Allocation:** Interface to allocate delivery partners to specific towns (maintaining 2–3 riders per town).
4. **District-Wide Live Order Monitor:** Real-time visibility into all active orders across all shops.
5. **Profit & Loss (P&L) Analytics:** Dashboard displaying gross sales, platform commissions, shop payouts due, and net profit.

---

### Milestone 2.3 — Shop Manager Operations Portal
**Goal:** Dedicated dashboard for individual merchant shops to manage catalog, accept orders, and assign riders.
1. **Merchant Authentication:** Secure login for shop managers redirecting to their shop console.
2. **Shop Catalog Management:** Add/edit/delete products, set unit prices, update inventory stock, and toggle **"Out of Stock"**.
3. **Order Acceptance & Time Commitment:**
   - Incoming audio/visual alert for `pending` orders.
   - Modal to input **Estimated Delivery Time** (e.g. 35 mins) to advance to `confirmed` and trigger atomic stock deduction.
4. **Preparation & Fleet Dispatch:**
   - Advance order to `preparing` $\to$ `ready_for_pickup`.
   - Dropdown of available delivery boys assigned to this shop's town to assign the order.
5. **Shopping-Slip Digitization:** Interface to view customer slip images submitted to this shop and build itemized quotes.
6. **Transit Restock Reconciliation:** Audit and restock sellable items returned by riders from cancelled transit deliveries.

---

### Milestone 2.4 — Customer Mobile Application & Proximity Browsing
**Goal:** Customer shopping experience with distance-tagged products and single-shop checkout.
1. **Session & Address Book:** Persistent JWT auth using `AsyncStorage`; saved delivery addresses with GPS map pins.
2. **Distance-Enriched Catalog:**
   - Feed of products showing shop name, address, and calculated distance (e.g. *"1.5 km away"*, *"8.2 km away"*).
   - Proximity sorting (closest shops first) and category filtering.
3. **Single-Shop Cart Enforcement:** Enforce single-shop cart items with prompt to clear cart if adding from another shop.
4. **Checkout & Real-Time Tracking:**
   - Cash on Delivery checkout with customer notes.
   - Live order tracking screen showing shop-committed delivery time, milestone status, and live rider GPS map pin.
   - One-tap cancellation while in `pending`.
5. **Shopping-Slip Capture:** Camera and gallery image picker to upload physical grocery lists.

---

### Milestone 2.5 — Delivery Partner (Rider) Mobile Fulfillment
**Goal:** Fast, localized town delivery execution and cash collection.
1. **Town Active Task Board:** View assigned deliveries originating from shops within the rider's town.
2. **Order Pickup:** Tap **"Pick Up & Start Delivery"** (`out_for_delivery`).
3. **Live GPS Streaming:** Background/foreground location streaming to customer and shop.
4. **COD Cash Collection:** Collect cash total and confirm **"Collected ₹X Cash & Mark Delivered"** (`collect-cod`).

---

### Milestone 2.6 — Staging Deployment, End-to-End Testing & Multi-Town QA
**Goal:** Deployment to Render Free and Atlas M0; multi-actor field testing.
1. **Staging Environment Setup:** Deploy backend and admin dashboards to Render; connect to MongoDB Atlas M0.
2. **Multi-Town Simulation:**
   - Place simultaneous orders across Town 1 and Town 2.
   - Verify that Town 1 orders only dispatch to Town 1 delivery boys.
   - Verify that shop-committed delivery times display accurately to customers.
   - Verify that Super Admin P&L calculations accurately deduct platform commissions and calculate shop payouts.
3. **Physical Android Device Testing:** Generate preview APK via EAS Build and verify GPS accuracy and camera uploads.
