# 06 — Business Logic

## 1. Customer Ordering Lifecycle

1. **Cart Rules**: Customers may add items from **multiple shops within the same town** (`Order.shops[]`), but cannot mix items from different towns in one order.
2. **Order States (`Order.status`)**:
   - **UPI Checkout**: Starts in `awaiting_payment` with a 15-minute `paymentExpiresAt` window; moves to `pending` once Razorpay payment is verified.
   - **COD Checkout**: Starts directly in `pending`.
   - **Fulfillment Progression**: `pending` → `confirmed` → `preparing` → `ready_for_pickup` → `out_for_delivery` (rider pickup) → `delivered`.
   - **Cancellation / Expiry**: `cancelled` (by customer/manager/admin, or automatically by `checkoutExpiryService.js` every 60s when `awaiting_payment` expires). Stock, applied coins, and coupon reservations are restored atomically.

---

## 2. Product & Inventory Management

- Each `Product` stores `retailPrice` (customer price) and `wholesalePrice` (shop payout price), plus `stock` and optional `variants[]` / `colorVariants[]`.
- Stock is reserved atomically during order creation (`inventory.reserved: true`) and restored if cancelled or expired (`inventory.restored: true`).
- `catalogSource` distinguishes `merchant_catalog` (publicly browsable) from `shopping_slip_internal` (hidden synthetic items created for slip quotations).

---

## 3. Delivery Distance & Fee Calculations

Implemented in `backend/src/services/deliveryPricingService.js` and `googleRoutesService.js`:
- **Distance**: Calculated via **Google Routes API v2** (`computeRoutes`, `TRAFFIC_UNAWARE`, with 24-hour grid cache + 10–15 minute route cache and `GOOGLE_ROUTES_DAILY_CAP` default `2000`), automatically falling back to Haversine straight-line distance if the API is unavailable or capped.
- **Pricing Policy (`AppConfig`)**:
  - `delivery_rate_per_km` (default `DEFAULT_DELIVERY_RATE_PER_KM = 10`) serves as the **Default Fixed Delivery Charge** when category overrides are off.
  - `category_fixed_delivery_fees`: When `enabled` for a category:
    - **`Others`** (`Godown Fixed`): charges a **fixed ₹ amount** (`fixedFee`).
    - **All other categories**: charges **`distanceKm × fixedFee`** (per-KM rate).
  - When category override is `disabled`, the global Default Fixed Charge applies.

---

## 4. Rider Assignment & Live Tracking

- Shop Managers or Super Admins assign an active rider in the same town (`PATCH /api/orders/:orderId/assign-rider`), triggering `orders:assigned` Socket.IO and high-priority FCM (`order_ring.wav`).
- On pickup (`PATCH /api/orders/:orderId/pickup`), status becomes `out_for_delivery` and the customer app unlocks `GoogleInAppMap`.
- `rider-app` streams GPS via Socket.IO (`rider:location_update`, throttled to 800ms per order on backend) or REST `PATCH /api/orders/:orderId/location`.
- On delivery (`PATCH /api/orders/:orderId/delivered`), `riderMetricsService.js` computes pickup-to-delivery road distance (`computePickupToDeliveryKm`), awards `+5` `riderPoints`, and increments `totalDeliveries` and `Product.soldCount`.

---

## 5. COD, UPI & Razorpay Webhooks

- **UPI Checkout (`orderPaymentService.js`, `razorpayService.js`)**:
  - `POST /api/orders/:orderId/razorpay-order` creates a Razorpay order (`PaymentAttempt` `CHECKOUT_ORDER`) for `Math.round(totalAmount * 100)` paise.
  - Confirmed either synchronously via `POST /api/orders/:orderId/verify-payment` (HMAC signature check + Razorpay fetch) or asynchronously via `POST /api/webhooks/razorpay` (`razorpayWebhookProcessor.js`).
  - Late payments arriving after order cancellation/expiry are flagged with `requiresRefund` / `refundStatus: 'pending_manual'` for admin review.
- **COD & Rider UPI QR Fallback**:
  - Rider marks cash collected via `PATCH /api/orders/:orderId/collect-cod`, OR generates a single-use fixed-amount Razorpay UPI QR (`POST /api/orders/:orderId/upi-qr`, `COD_QR_FALLBACK`, `close_by` 120s–7200s) for customers who prefer UPI at the doorstep.
- **Webhooks (`POST /api/webhooks/razorpay`)**:
  - Uses `express.raw` before `express.json()` to verify `X-Razorpay-Signature`, deduplicates by `WebhookEvent.razorpayEventId`, and updates order/payment state idempotently.

---

## 6. Platform Commissions & Settlements

- **Margin Model**:
  - `totalRetailValue` = sum of item retail prices.
  - `totalWholesaleValue` = `shopPayoutAmount` (owed to shop).
  - `totalProductMargin` = `totalRetailValue - totalWholesaleValue` = `platformCommissionAmount` (`platformNetProfit`).
- **Shop Settlements**: `Order.shopSettlements[]` tracks per-shop manual settlement (`pending` / `settled`, `UPI` / `BANK_TRANSFER`, `utrReference`).
- **Rider Payouts**: `Order.financials.riderPayoutAmount` currently defaults to `0` with `riderPayoutStatus: 'pending_policy'`.

---

## 7. Coins, Coupons & Discounts

- **JesFi Coins**: Customers earn `Math.floor(subtotal / 100)` coins (1 coin per ₹100). Credited immediately on COD placement or upon UPI verification; reversed idempotently (`coinsReversed`) on cancellation/expiry. Customers can apply coins at checkout for `coinDiscount`.
- **Coupons**: 6-character uppercase alphanumeric codes (`[A-Z0-9]{6}`), validated via `POST /api/coupons/validate`, and claimed once per customer (`$addToSet: { usedBy }`) inside the checkout transaction.

---

## 8. Shopping Slip Functionality (`routes/slips.js`)

1. Customer uploads slip photo via `POST /api/uploads/slip` (Cloudinary, max 5 MB JPEG/PNG/WebP) and submits `POST /api/slips` (`submitted`).
2. Town Manager / Super Admin inspects the image in `QuotationBuilderModal` and submits line items + delivery fee (`PATCH /api/slips/:id/quote` → `quoted`).
3. Customer accepts (`POST /api/slips/:id/accept`) or Manager/Admin directly confirms (`POST /api/slips/:id/confirm`), converting the slip into a real `Order` (`status: 'converted'`).

---

## 9. Advanced Product Search

Controlled by `ADVANCED_SEARCH_V2_ENABLED` (default `'false'`):
- **Legacy Engine (`productSearchService.js`, active by default)**: Synonym expansion, multi-token matching, bounded Levenshtein typo fallback, relevance scoring, and shop distance tie-breaking.
- **Search V2 (`src/search/**`, behind feature flag)**: Query understanding (`queryUnderstandingService`), multi-channel retrieval (`retrievalPlanner`), stale-metadata-safe resolution (`metadataResolver`), price/quantity/variant constraint evaluation, deterministic ranking, and admission control (`searchAdmissionController`).
