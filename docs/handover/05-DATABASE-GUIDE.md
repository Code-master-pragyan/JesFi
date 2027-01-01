# 05 — Database Guide (MongoDB & Mongoose)

## 1. Collections & Schemas (`backend/src/models/`)

JesFi uses **15 core Mongoose models** in MongoDB (`jesfi` database):

1. **`User` (`users`)**:
   - Fields: `name`, `email` (unique, lowercased), `phone` (partial unique when non-empty string, normalized 10-digit), `passwordHash` (`select: false`), `role` (`customer | rider | shopkeeper | shop_manager | super_admin`), `isActive`, `coins`, `riderPoints`, `totalDeliveries`, `addresses[]`, `shop` (ref `Shop`), `town` (ref `Town`), `pushTokens[]`, `webPushSubscriptions[]`, `notificationPreferences`.
2. **`Town` (`towns`)**:
   - Fields: `name` (unique), `district`, `location` (GeoJSON `Point`, `2dsphere`), `serviceRadiusKm`, `manager` (ref `User`, unique sparse), `isActive`.
3. **`Shop` (`shops`)**:
   - Fields: `name`, `town` (ref `Town`), `category`, `address`, `location` (GeoJSON `Point`, `2dsphere`), `phone`, `shopkeeperName`, `shopkeeperEmail`, `shopkeeperPhone`, `shopkeeperUser` (ref `User`), `manager` (ref `User`), `commissionRate`, `isActive`, `isAcceptingOrders`, `operatingHours`, `logo`, `image`.
4. **`Product` (`products`)**:
   - Fields: `shop` (ref `Shop`), `town` (ref `Town`), `name`, `description`, `category`, `retailPrice`, `price`, `wholesalePrice`, `costPrice`, `stock`, `variants[]`, `colorVariants[]`, `isAvailable`, `catalogSource` (`merchant_catalog | shopping_slip_internal`), `searchMeta` (embedded `taxonomyIds`, `primaryTaxonomyId`, `brand`, `productType`, `aliases`, `tags`, `attributes`, `confidence`, `isStale`), `rating`, `ratingCount`, `soldCount`.
5. **`Order` (`orders`)**:
   - Fields: `customer` (ref `User`), `shop` (ref `Shop`), `shops[]` (ref `Shop`), `town` (ref `Town`), `items[]` (`product`, `shop`, `quantity`, `price`, `wholesalePrice`, etc.), `subtotal`, `deliveryDistanceKm`, `deliveryRatePerKm`, `deliveryFee`, `coinsApplied`, `coinDiscount`, `couponCode`, `couponDiscount`, `coinsEarned`, `coinsCredited`, `coinsReversed`, `totalAmount`, `status` (`awaiting_payment | pending | confirmed | preparing | ready_for_pickup | out_for_delivery | delivered | cancelled`), `paymentExpiresAt`, `statusHistory[]`, `financials` (`totalRetailValue`, `totalWholesaleValue`, `totalProductMargin`, `platformCommissionAmount`, `shopPayoutAmount`, `riderPayoutAmount`, `riderPayoutStatus`, `platformNetProfit`), `inventory` (`reserved`, `restored`, `requiresReconciliation`, `reconciliation`), `rider` (ref `User`), `riderLocation`, `payment` (`method: COD | UPI`, `status`, `depositStatus`, `refundStatus`, `razorpay.*`), `shopSettlements[]`, `idempotencyKey`.
6. **`PaymentAttempt` (`paymentattempts`)**: Tracks `CHECKOUT_ORDER` and `COD_QR_FALLBACK` attempts (`order`, `customer`, `rider`, `razorpayOrderId`, `razorpayQrCodeId`, `razorpayPaymentId`, `amountPaise`, `status`, `requiresRefund`).
7. **`WebhookEvent` (`webhookevents`)**: Idempotency log (`razorpayEventId` unique, `eventType`, `relatedPaymentId`, `relatedQrCodeId`, `processingStatus`), with a **60-day TTL** on `createdAt`.
8. **`ShoppingSlip` (`shoppingslips`)**: `customer`, `shop`, `town`, `imageUrl`, `deliveryAddress`, `status` (`submitted | reviewing | quoted | accepted | rejected | converted`), `quotedItems[]`, `subtotal`, `deliveryFee`, `totalQuotedAmount`, `orderId`.
9. **`Coupon` (`coupons`)**: `code` (unique 6-char `[A-Z0-9]{6}`), `discountAmount`, `isActive`, `usedBy[]` (ref `User`), `usageCount`, `createdBy`.
10. **`Notification` (`notifications`)**: `recipient`, `audience`, `type`, `event`, `title`, `message`, `data`, `isRead`, `readBy[]`, `eventId` (unique sparse), with a **90-day TTL** on `createdAt`.
11. **`Otp` (`otps`)**: `identifier`, `type` (`phone | email`), `channel` (`whatsapp | email | sms`), `purpose`, `codeHash` (SHA-256), `expiresAt` (**TTL `expireAfterSeconds: 0`**), `resendAvailableAt`, `attempts`, `maxAttempts`, `isVerified`.
12. **`Review` (`reviews`)**: `order`, `product`, `customer`, `rating` (1–5), `comment`.
13. **`Wishlist` (`wishlists`)**: `customer`, `product`, `shop`, `town`.
14. **`ShowcaseBanner` (`showcasebanners`)**: `title`, `imageUrl`, `mediaType` (`image | video`), `publicId`, `aspectRatio`, `mediaFraming`, `displayOrder`, `targetUrl`, `isActive`.
15. **`AppConfig` (`appconfigs`)**: Key-value configuration store (`key` unique, `value` Mixed, `description`, `updatedBy`). Used for `delivery_rate_per_km`, `category_fixed_delivery_fees`, and `order_success_audio`.

*(Offline search migration scripts also reference `enrichment_job_runs` and `enrichment_journal_entries` via `src/search/enrichment/enrichmentMigrationModels.js` with `autoCreate: false, autoIndex: false`.)*

---

## 2. Entity Relationships

```mermaid
erDiagram
    TOWN ||--o{ SHOP : contains
    TOWN ||--o| USER : "managed by (shop_manager)"
    SHOP ||--o{ PRODUCT : lists
    SHOP ||--o| USER : "operated by (shopkeeper)"
    USER ||--o{ ORDER : "places (customer)"
    USER ||--o{ ORDER : "delivers (rider)"
    TOWN ||--o{ ORDER : scopes
    ORDER ||--o{ PAYMENTATTEMPT : tracks
    USER ||--o{ SHOPPINGSLIP : submits
    SHOP ||--o{ SHOPPINGSLIP : receives
    SHOPPINGSLIP ||--o| ORDER : converts_to
    USER ||--o{ WISHLIST : saves
    PRODUCT ||--o{ WISHLIST : referenced_in
    ORDER ||--o{ REVIEW : rated_by
```

---

## 3. Important Indexes

- **Geospatial (`2dsphere`)**: `Town.location`, `Shop.location`
- **Shop & Product Discovery**: `Shop { town: 1, category: 1, isActive: 1 }`; `Product` text index `(name, description)`, `{ shop: 1, isAvailable: 1, stock: 1 }`, `{ town: 1, isAvailable: 1, stock: 1 }`, plus `searchMeta.*` indexes
- **Uniqueness & Idempotency**:
  - `User.email` (unique), `User.phone` (partial unique when non-empty string)
  - `Order` partial unique on `(customer, idempotencyKey)` and on `payment.razorpay.{razorpayOrderId, qrCodeId, paymentId}`
  - `PaymentAttempt` partial unique on `razorpayOrderId`, `razorpayQrCodeId`, `razorpayPaymentId`
  - `Review` unique `(order, product, customer)`; `Wishlist` unique `(customer, product)`
- **Automatic Cleanup (TTL)**: `Otp.expiresAt` (`0s`), `WebhookEvent.createdAt` (`60d`), `Notification.createdAt` (`90d`).

---

## 4. Data Validation & Transactions

- **Product Pricing Integrity**: `Product` enforces `retailPrice >= wholesalePrice` so platform margins cannot go negative.
- **MongoDB Replica-Set Transactions**: Order placement (`POST /api/orders`), UPI confirmation, cancellation/expiry stock restoration, and coupon redemption use Mongoose sessions/transactions (`src/utils/transactionRetry.js`). MongoDB Atlas provides replica-set support out of the box; standalone local MongoDB without `--replSet` will fail transactional writes.

---

## 5. Backup & Restoration Procedures

1. **MongoDB Atlas Automated Backups**: Enable Continuous Backup / Cloud Backup snapshots in MongoDB Atlas for point-in-time recovery.
2. **Catalog Backup Script**: `backend/scripts/backup-product-catalog.js` exports product catalog snapshots before enrichment or schema migrations.
3. **Manual Dump & Restore (`mongodump` / `mongorestore`)**:
   ```bash
   # Backup
   mongodump --uri="mongodb+srv://<user>:<password>@<cluster>.mongodb.net/jesfi" --out=./backup-$(date +%F)

   # Restore (to staging or recovery cluster)
   mongorestore --uri="mongodb+srv://<user>:<password>@<cluster>.mongodb.net/jesfi" ./backup-YYYY-MM-DD/jesfi
   ```
