# JesFi MVP — Final Scope Specification

**Document Version:** 2.0.0  
**Effective Date:** November 12, 2026  
**Status:** AUTHORITATIVE (Supersedes Version 1.0 Single Dark Store Scope)  

---

## 1. Executive Summary & Operating Model

JesFi (ZesFi) is a **District-Level Hyperlocal Multi-Store Grocery & Retail Delivery Platform** designed for fast, local fulfillment across interconnected towns.

### 1.1 Core Operating Dimensions
- **Geographic Boundary:** Exactly **ONE (1) District** featuring **4 Towns / Geographic Clusters** at launch.
- **Merchant Network:** Multiple independent **Shops** across diverse categories (Groceries, Fruits & Vegetables, Bakery, Meat, Dairy, Daily Essentials) located across the towns.
- **Delivery Fleet:** Hyperlocal fleet consisting of **2 to 3 dedicated Delivery Partners (Riders) stationed per town**.
- **User Population Target:** Approximately 1,000 registered users and an engineering baseline target of 100–200 daily orders across the district network.
- **Payment Method:** **Cash on Delivery (COD) ONLY**.

---

## 2. In-Scope MVP Capabilities

### 2.1 Customer Mobile Application (React Native / Expo)
1. **User Authentication:** Mobile registration and login with JWT session persistence.
2. **Address & GPS Pin Management:** Saved addresses with GPS coordinates and reverse-geocoded location suggestions.
3. **Distance-Tagged Product Browsing:**
   - Products listed by merchant shops with real-time distance from the customer's delivery pin (e.g. *"1.5 km away"*, *"8.2 km away"*).
   - Category navigation chips and instant search bar.
   - Proximity sorting (nearest shops first).
4. **Single-Shop Cart:** Enforces single-shop checkout; prevents multi-hub dispatch confusion.
5. **Cash on Delivery Checkout:** Order placement with customer notes and address pin.
6. **Live Order Tracking:** Real-time status tracker (`pending`, `confirmed`, `preparing`, `ready_for_pickup`, `out_for_delivery`, `delivered`, `cancelled`) with display of shop-committed estimated delivery time and live rider GPS pin.
7. **Customer Cancellation:** One-tap cancellation permitted strictly while order remains in `pending`.
8. **Shopping Slip Upload:** Customer captures or uploads physical grocery list photo, selects preferred local shop, and receives itemized quote.

### 2.2 Shop Manager Web Dashboard (React + Vite + Tailwind)
1. **Merchant Authentication:** Secure credentials for individual shop managers.
2. **Shop Catalog Management:**
   - Add, edit, and delete products belonging to the shop.
   - Set retail price, unit, and optional cost price.
   - Update stock counts and instant **"Out of Stock"** toggle.
3. **Live Shop Dispatch Console:**
   - Real-time notification of incoming `pending` orders for this shop.
   - **Order Acceptance:** Manager inputs **Estimated Delivery Time** (e.g. 30 mins) to confirm the order.
   - Status updates: `confirmed` $\to$ `preparing` $\to$ `ready_for_pickup`.
   - **Town Fleet Assignment:** Dropdown listing active delivery boys assigned to this shop's town to dispatch orders.
4. **Handwritten Slip Quotation Builder:**
   - View customer slip photo uploaded for this shop.
   - Digitization tool to build itemized quote from shop catalog and transmit quote to customer.
5. **Transit Return Reconciliation:** Inspect goods returned from cancelled transit deliveries and execute audited restock.

### 2.3 Super Admin Web Dashboard (District Command Center)
1. **Towns & Clusters Management:**
   - Create and manage the 4 launch towns (name, center coordinates, service radius, status).
2. **Shops & Merchant Onboarding:**
   - Create new merchant shops, assign to a town, set category, configure address/coordinates, set commission rate, and issue shop manager credentials.
3. **Delivery Fleet Allocation:**
   - Register delivery boys and allocate them to specific town zones (maintaining 2–3 riders per town).
4. **Global Order Surveillance:**
   - Real-time observation of all active orders across all shops and towns in the district.
5. **Profit & Loss (P&L) Engine:**
   - District-wide gross sales, subtotal, and delivery fee totals.
   - Calculation of platform commission revenue ($C\%$) per shop.
   - Calculation of merchant payouts and rider earnings.
   - Platform net profit reporting by day, week, town, and shop.

### 2.4 Delivery Partner (Rider) Mobile Interface
1. **Town-Scoped Active Task Board:** View active pickup tasks originating from shops in the rider's assigned town.
2. **One-Tap Navigation:** Launch Google Maps / Apple Maps navigation to the merchant shop and to the customer's delivery pin.
3. **Fulfillment Actions:** Confirm pickup (`out_for_delivery`), stream live GPS coordinates, collect COD cash (`collect-cod`), and confirm delivery completion (`delivered`).

---

## 3. Explicitly Out-of-Scope (Excluded from MVP)

The following capabilities are strictly excluded to preserve velocity and budget:

1. **Online Payment Gateways:** Razorpay, Stripe, Paytm, Cashfree, UPI intents, credit/debit card processing, and webhooks are **EXCLUDED**.
2. **Customer Digital Wallets:** In-app wallets, balance top-ups, and cashback balances are **EXCLUDED**.
3. **Multi-Shop Unified Cart:** Bundling items from different shops into a single order is **EXCLUDED**.
4. **AI / Automated OCR for Slips:** Computer vision and LLM parsing of handwritten lists are **EXCLUDED**; quotation is strictly manual.
5. **Automated Algorithmic Fleet Dispatch:** Uber/Swiggy-style auto-batching algorithms are **EXCLUDED**; shop managers manually assign available town riders from their town fleet.
6. **Paid Customer Subscriptions:** VIP plans, prime memberships, and recurring fees are **EXCLUDED**.
7. **Cross-District Operations:** Inter-district long-haul shipping is **EXCLUDED**; scope is strictly 1 district.
8. **Heavy Infrastructure:** Redis clusters, Kafka, Kubernetes, and microservice meshes are **EXCLUDED**.

---

## 4. Technical Stack

| Layer | Technology |
| :--- | :--- |
| **Backend Runtime** | Node.js (LTS v20+) + Express.js |
| **Database** | MongoDB Atlas M0 (Free Tier) with Mongoose ODM & 2dsphere indexes |
| **Real-Time Layer** | Socket.IO WebSockets |
| **Media Storage** | Cloudinary (CDN-backed image storage) |
| **Customer & Rider App** | React Native with Expo SDK 54 |
| **Admin Dashboards** | React 18 + Vite + Tailwind CSS (Super Admin & Shop Manager roles) |
| **Hosting Target** | Render Free Web Service |
| **Security** | Helmet, CORS, Express-Rate-Limit, BcryptJS, JWT |
