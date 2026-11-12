# Documentation Changelog — JesFi Platform

**Current Specification Version:** 2.0.0  
**Date:** November 12, 2026  
**Auditor / Architect:** Senior Full-Stack Software Architect  

---

## 1. Version 2.0.0 — Architectural Pivot: District Multi-Store & Town Fleet Marketplace

### 1.1 Summary of Business Architecture Pivot
The platform architecture transitioned from a single dark-store model to a **District-Level Hyperlocal Multi-Store Marketplace**:
- **Geographic Scope**: 1 District comprising 4 Towns / Commercial Hubs.
- **Multi-Category Shops**: Independent merchant shops in each town (Grocery, Fruits & Veg, Bakery, Meat, Dairy, etc.).
- **Decentralized Fleet**: 2 to 3 dedicated Delivery Partners (Riders) stationed per town.
- **Actor Roles**: Expanded from 3 to 4 distinct roles:
  1. `super_admin`: Platform governance, town setup, shop onboarding, fleet allocation, and District-wide Profit & Loss (P&L) reporting.
  2. `shop_manager`: Dedicated shop dashboard for catalog management (add/edit/delete, stock out), order acceptance with delivery time commitment, town fleet assignment, and transit restock.
  3. `rider`: Local town delivery partner, pickup, live GPS streaming, and COD cash collection.
  4. `customer`: Proximity-aware mobile shopping, viewing products with shop name, address, and calculated distance (e.g. "2.4 km away"), single-shop cart, and COD checkout.

### 1.2 Updated Specifications in Version 2.0.0
- **`docs/ARCHITECTURE_DECISIONS.md`**:
  - Replaced ADR-01 (Single Dark Store) with ADR-01 (District-Town-Shop Multi-Vendor Hierarchy).
  - Added ADR-02 (Distance-Aware Product Catalog & Shop Proximity Search).
  - Added ADR-03 (Shop-Controlled Fulfillment & Delivery Time Commitment).
  - Added ADR-04 (Super Admin Centralized Governance & Financial P&L Engine).
  - Added ADR-05 (Single-Shop Cart Boundary).
  - Updated ADR-06 (COD Cash Collection & Merchant Settlement).
- **`docs/BUSINESS_RULES.md`**:
  - Defined District, Town, Shop, and Fleet operational hierarchy.
  - Specified distance calculation rules using MongoDB 2dsphere / Haversine formula.
  - Established single-shop cart validation rules.
  - Formalized shop order confirmation with mandatory estimated delivery time input.
  - Defined town rider assignment by shop managers.
  - Documented P&L formulas for gross revenue, platform commission, merchant payout, and net profit.
- **`docs/MVP_SCOPE_FINAL.md`**:
  - Updated MVP scope to cover 1 District, 4 Towns, multi-category shops, and 2-3 riders per town.
  - Outlined distinct modules for Super Admin Dashboard, Shop Manager Dashboard, Customer App, and Rider Interface.
- **`docs/DATABASE_SCHEMA.md`**:
  - Added `towns` collection schema with 2dsphere index.
  - Added `shops` collection schema with 2dsphere index and town foreign key.
  - Updated `users` collection: `role` enum `['customer', 'rider', 'shop_manager', 'super_admin']`, `shop` reference, `town` reference.
  - Updated `products` collection: `shop` and `town` foreign keys, `costPrice` for P&L tracking.
  - Updated `orders` collection: `shop`, `town`, `estimatedDeliveryMinutes`, `financials` subdocument (commission, payout, profit), and `payment.depositStatus`.
- **`docs/API_DOCUMENTATION.md`**:
  - Added Super Admin endpoints: Towns CRUD, Shops onboarding, Fleet allocation, and District P&L analytics.
  - Added Shop Manager endpoints: Shop catalog CRUD, order confirmation with delivery time, and town rider assignment.
  - Added Customer endpoints: Proximity-enriched product feed with shop metadata and distance.
  - Added Rider endpoints: Town-scoped task board and COD cash collection.
- **`docs/DEVELOPMENT_SEQUENCE.md`**:
  - Restructured Stage 2 implementation milestones (M2.1 through M2.6) around Super Admin, Shop Manager, and Town Fleet workflows.
- **`docs/OPEN_DECISIONS.md`**:
  - Documented single-shop cart confirmation, town fleet sizing (2-3 riders), delivery time commitment model, and P&L financial equations.

---

## 2. Version 1.0.0 Archive (Legacy Single Dark Store Alignment)
*(Archived history of Task 1.1 through 1.3.7 addressing initial COD-only single-hub inventory reconciliation and role alignment before the district multi-store pivot).*
