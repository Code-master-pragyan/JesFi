# [HISTORICAL / DEPRECATED] ZesFi / JesFi — Project Requirements Document (PRD)

> ⚠️ **DEPRECATION & SUPERSEDED NOTICE:**  
> This document is retained for historical architectural reference only. It contains obsolete references to Razorpay, Redis, multi-store topologies, and legacy order lifecycle states.  
> **Authoritative References:**  
> - For confirmed MVP scope: See [`docs/MVP_SCOPE_FINAL.md`](./MVP_SCOPE_FINAL.md).  
> - For business rules, lifecycle, and permissions: See [`docs/BUSINESS_RULES.md`](./BUSINESS_RULES.md).  
> - For architecture decisions: See [`docs/ARCHITECTURE_DECISIONS.md`](./ARCHITECTURE_DECISIONS.md).

---

## 1. Overview & Vision
ZesFi (JesFi) is a hyperlocal quick-commerce platform delivering groceries, fresh essentials, fruits, vegetables, meat, and dairy within residential communities. It bridges customers with dark stores and local fulfillment hubs via:
- Customer-facing mobile ordering.
- Delivery Partner (Rider) routing & real-time GPS tracking.
- Store Operator & Dispatcher live management console.
- Unique **"Shopping Slip"** digitization engine for handwritten grocery lists.

---

## 2. User Roles & Personas

### 2.1 Customer
- **Authentication**: Phone-number OTP verification with fallback email/password.
- **Discovery**: Search products, category filtering, unit pricing, real-time stock availability.
- **Cart & Checkout**: Multi-item cart, delivery address selection with GPS pin coordinate capture, coupon/loyalty redemption, COD or Razorpay payment.
- **Shopping Slip**: Camera capture/upload of handwritten list, quotation review, acceptance $\to$ instant checkout.
- **Live Tracking**: Real-time status milestones (`placed` $\to$ `confirmed` $\to$ `assigned` $\to$ `out_for_delivery` $\to$ `delivered`) and live rider GPS location updates over WebSockets.

### 2.2 Delivery Partner (Rider)
- **Authentication**: Secure phone/rider ID login.
- **Order Queue**: View assigned orders with distance, delivery address, and customer contact.
- **Navigation**: 1-tap route launch to Google Maps / Apple Maps.
- **Location Streaming**: Automatic background GPS broadcast when order status is `out_for_delivery`.
- **Fulfillment**: Update status (`accepted`, `out_for_delivery`, `delivered`) and record delivery proof (OTP / signature / photo).

### 2.3 Store Admin & Operations Dispatcher
- **Catalog Management**: Add, edit, archive products, manage categories, pricing, unit quantities, and low-stock warnings.
- **Order Dispatch**: Real-time incoming order dashboard, dark store order preparation status, automatic or manual rider assignment.
- **Slip Digitization**: View uploaded shopping slip images, map items to catalog products, send itemized quotation to customer.
- **Financials & Analytics**: Daily sales, order volume, active riders, delivery SLA metrics.

---

## 3. Order Lifecycle State Machine

```
[Customer Places Order]
         │
         ▼
     [placed] ───────────────► [cancelled]
         │
         ▼ (Admin / Auto-Confirm)
    [confirmed]
         │
         ▼ (Dispatcher Assigns Rider)
     [assigned]
         │
         ▼ (Rider Accepts)
     [accepted]
         │
         ▼ (Rider Picks Up)
 [out_for_delivery] (GPS streaming active)
         │
         ▼ (Delivery Verification)
    [delivered]
```

---

## 4. Shopping Slip Digitization State Machine

```
[Customer Uploads Slip] ──► [slip_submitted]
                                  │
                                  ▼ (Store Operator reviews & matches inventory)
                            [quotation_ready] (Customer notified with line items & price)
                                  │
                 ┌────────────────┴────────────────┐
                 ▼                                 ▼
         [customer_approved]              [customer_rejected]
                 │
                 ▼
        [converted_to_order] (Enters normal Order state machine)
```

---

## 5. Non-Functional Requirements
- **Latency**: Sub-second API responses (<200ms for catalog search).
- **Real-Time Accuracy**: Location streaming throttled to 5–10s intervals during active transit to conserve mobile battery.
- **Security**: JWT-based session validation, password hashing via bcrypt, Razorpay webhook signature validation, rate-limiting on auth and order creation.
- **Availability & Persistence**: MongoDB multi-document ACID transactions for inventory deductions and wallet ledger balances.

