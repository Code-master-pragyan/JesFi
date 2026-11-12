# Open Decisions & Architectural Clarifications — JesFi Multi-Store Platform

**Document Version:** 2.0.0  
**Effective Date:** November 12, 2026  
**Status:** AUTHORITATIVE (Supersedes Version 1.0)  

---

## 1. Resolved Business & Architectural Decisions

### OD-01: Multi-Store District Scale & Capacity Baseline
- **Context:** The platform targets 1 District comprising 4 Towns / commercial clusters.
- **Decision:** The operational scale baseline is approximately 1,000 registered users and an initial engineering target of 100–200 daily orders aggregated across all shops in the 4 towns.
- **Hosting Strategy:** Render Free and MongoDB Atlas M0 remain the bootstrap hosting environment, leveraging lean compound indexes and geospatial indexing.

---

### OD-02: Single-Shop Cart vs. Multi-Shop Cart
- **Context:** Customers may browse products from multiple merchant shops in different towns.
- **Decision:** A customer checkout cart is restricted to **exactly ONE (1) shop per order**.
- **Rationale:** Allowing items from multiple shops in a single checkout causes severe fulfillment friction: multiple riders required, split arrival times, multiplied delivery costs, and complex cancellation semantics. If a customer desires products from two shops, they place two separate orders.

---

### OD-03: Town Fleet Sizing & Dispatch Isolation
- **Context:** Each town maintains 2 to 3 delivery boys.
- **Decision:** Town fleets are strictly localized:
  - A delivery boy assigned to Town A only receives orders from merchant shops located in Town A.
  - Shop managers in Town A select from Town A's active fleet.
  - Super Admin maintains override authority to reassign riders between towns if one town experiences a traffic surge.

---

### OD-04: Shop-Level Delivery Time Commitment
- **Context:** Different shops experience varying queue lengths and packaging times.
- **Decision:** The Shop Manager explicitly enters the **Estimated Delivery Time (in minutes)** when confirming an incoming `pending` order.
- **Benefit:** Provides realistic, merchant-committed delivery estimates to the customer rather than inaccurate automated algorithmic guesses.

---

### OD-05: Platform Commission & P&L Engine
- **Context:** Super Admin needs to track gross merchandise value (GMV), platform revenue, and merchant payables.
- **Decision:** 
  - Each shop has a configurable platform commission rate (default $10\%$).
  - Platform net revenue equals $\text{Commission Revenue} + (\text{Customer Delivery Fee} - \text{Rider Payout})$.
  - Super Admin dashboard provides a real-time Profit & Loss breakdown by town, shop, and date range.

---

### OD-06: Authentication Model (Password vs. SMS OTP)
- **Decision:** Initial MVP uses email/phone + password authentication with JWT sessions. SMS OTP gateways (Twilio / Fast2SMS) remain deferred to preserve budget.
