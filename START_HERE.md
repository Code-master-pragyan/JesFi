# JesFi (ZesFi) — District Multi-Store Hyperlocal Marketplace

Welcome to the **JesFi** developer repository.

JesFi is a hyperlocal multi-store grocery and multi-category retail delivery platform operating across commercial towns in a district.

---

## 1. Core Architecture Overview

- **Geographic Scope**: 1 District comprising **4 Towns** / Commercial Hubs.
- **Merchant Shops**: Multiple merchant shops across categories (Grocery, Fruits & Veg, Bakery, Meat, Dairy, Essentials).
- **Delivery Fleet**: Hyperlocal fleet with **2 to 3 dedicated Delivery Partners (Riders)** stationed per town.
- **Payment Method**: Strictly **Cash on Delivery (COD)**.
- **System Roles**:
  1. `super_admin`: District command center, town setup, shop onboarding, fleet allocation, and District-wide Profit & Loss (P&L) reporting.
  2. `shop_manager`: Dedicated shop dashboard for catalog CRUD, out-of-stock toggles, order confirmation with estimated delivery time commitment, and town rider assignment.
  3. `rider`: Local town delivery partner, pickup, live GPS navigation, and COD cash collection.
  4. `customer`: Proximity-aware mobile shopping viewing products with shop name, address, and calculated distance (e.g. *"2.4 km away"*), single-shop cart, and COD checkout.

---

## 2. Authoritative Documentation Guide

Always consult the **Version 2.0.0** documentation in `docs/`:

1. [`docs/ARCHITECTURE_DECISIONS.md`](docs/ARCHITECTURE_DECISIONS.md): Architectural decisions (Multi-vendor topology, distance calculation, P&L engine, COD).
2. [`docs/BUSINESS_RULES.md`](docs/BUSINESS_RULES.md): Detailed business invariants, order state transitions, fleet rules, and P&L formulas.
3. [`docs/MVP_SCOPE_FINAL.md`](docs/MVP_SCOPE_FINAL.md): Formal MVP functional scope and explicit exclusions.
4. [`docs/DATABASE_SCHEMA.md`](docs/DATABASE_SCHEMA.md): Canonical Mongoose schemas (`Town`, `Shop`, `User`, `Product`, `Order`, `ShoppingSlip`).
5. [`docs/API_DOCUMENTATION.md`](docs/API_DOCUMENTATION.md): Complete REST endpoint contract for Super Admin, Shop Manager, Rider, and Customer.
6. [`docs/DEVELOPMENT_SEQUENCE.md`](docs/DEVELOPMENT_SEQUENCE.md): Implementation milestone roadmap (Milestones 2.1 to 2.6).
7. [`docs/OPEN_DECISIONS.md`](docs/OPEN_DECISIONS.md): Resolved operational choices and design parameters.
8. [`docs/TASK_1.4_READINESS_AUDIT.md`](docs/TASK_1.4_READINESS_AUDIT.md): Technical readiness audit of the starting codebase.

---

## 3. Repository Structure

```text
JesFi-Android-Delivery/
├── docs/                   # Authoritative technical & architectural documentation
├── backend/                # Node.js + Express + MongoDB REST API & Socket.IO server
├── mobile-app/             # React Native + Expo mobile application (Customer & Rider modes)
└── admin-dashboard/        # React + Vite + Tailwind web dashboards (Super Admin & Shop Manager)
```

