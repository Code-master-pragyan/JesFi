# 04 — Backend and API Reference

## 1. Backend Folder Structure (`backend/`)

```text
backend/
├── src/
│   ├── server.js               # Express + Socket.IO entry point, middleware & route mounts
│   ├── middleware.js           # JWT auth, RBAC guards (allow, canManageShop, canOperateInTown)
│   ├── socket.js               # Socket.IO auth, room management & event emitters
│   ├── seed.js                 # Initial Super Admin, Rider & sample catalog seeder
│   ├── config/cloudinary.js    # Cloudinary SDK initialization
│   ├── middleware/upload.js    # Multer memory upload & file validation
│   ├── models/                 # 15 Mongoose models
│   ├── routes/                 # 18 Express route modules
│   ├── services/               # Pricing, Google Routes, Razorpay, OTP, Search, Push, Email
│   ├── search/                 # Search V2 (enrichment/, query/, retrieval/, taxonomy/)
│   └── utils/                  # corsConfig, dateRange, geo, networkDiscovery, transactionRetry
├── scripts/                    # Operational, backup, migration & keep-awake scripts
├── services/whatsappOtpService.js  # Standalone WhatsApp OTP provider helper
└── test-*.js                   # Integration & contract test scripts
```

---

## 2. API Endpoint Reference

### Health & Webhooks
| Method & Path | Auth | Purpose |
| :--- | :--- | :--- |
| `GET /api/health` | Public | Server & DB health check (skipped by rate limiter) |
| `POST /api/webhooks/razorpay` | `X-Razorpay-Signature` HMAC | Raw-body Razorpay payment/QR webhook processor |

### Authentication (`/api/auth`) & Account
| Method & Path | Auth | Purpose |
| :--- | :--- | :--- |
| `POST /api/auth/register` | Public | Customer registration |
| `POST /api/auth/login` | Public (`loginLimiter`) | Email/phone + password login |
| `POST /api/auth/logout` | Public | Clear `jesfi_token` cookie |
| `POST /api/auth/otp/request` | Public (`otpRequestLimiter`) | Request Email or WhatsApp OTP |
| `POST /api/auth/otp/verify` | Public (`otpVerifyLimiter`) | Verify OTP & issue JWT |
| `POST /api/auth/forgot-password` | Public (`forgotPasswordLimiter`) | Send password-reset OTP |
| `POST /api/auth/reset-password` | Public (`passwordChangeLimiter`) | Reset password using OTP |
| `GET /api/auth/me` | `auth` | Get authenticated user profile |
| `DELETE /api/auth/me` (alias `DELETE /api/users/me`) | `auth` | Soft/account deletion |
| `PUT /api/auth/change-password` / `PUT /api/auth/change-email` | `auth` (`passwordChangeLimiter`) | Update credentials |
| `GET /api/auth/coins` | `auth` | Get JesFi Coins balance |
| `GET /api/auth/riders` | `super_admin`, `shop_manager` | List riders for assignment |

### Discovery: Towns, Shops, Products & Homepage
| Method & Path | Auth | Purpose |
| :--- | :--- | :--- |
| `GET /api/towns`, `GET /api/towns/nearest`, `GET /api/towns/:townId` | Public | Active towns & nearest town lookup |
| `GET /api/shops`, `GET /api/shops/:shopId` | Public | Public shop listing & details |
| `GET /api/shops/manage/*` (`my-shop`, `my-town`, `shops`, `settings`, `status`, `overview`) | `shop_manager` | Manager town/shop CRUD & overview |
| `GET /api/products/categories`, `GET /api/products/suggestions`, `GET /api/products`, `GET /api/products/:id` | Public | Categories, autocomplete, search & product detail |
| `GET /api/products/merchant`, `POST/PATCH/DELETE /api/products` | `super_admin`, `shop_manager` | Product catalog & stock management |
| `GET /api/products/search-telemetry` | `super_admin` | Search V2 telemetry |
| `GET /api/homepage/showcase`, `GET /api/homepage/order-success-sound` | Public | Active showcase banners & order-success audio |
| `GET /api/geocoding/forward`, `POST /api/geocoding/forward`, `GET /api/geocoding/reverse` | Public (`geocodeLimiter`) | Address geocoding & reverse geocoding |

### Shopkeeper Portal (`/api/shopkeeper`)
| Method & Path | Auth | Purpose |
| :--- | :--- | :--- |
| `POST /api/shopkeeper/auth/login` | Public (`shopkeeperLoginLimiter`) | Phone (+ optional email) shopkeeper login |
| `GET /api/shopkeeper/me` | `shopkeeper`, `shop_manager`, `super_admin` | Fetch shopkeeper & shop profile |
| `PATCH /api/shopkeeper/shop/status` | `shopkeeper`, `shop_manager`, `super_admin` | Toggle `isAcceptingOrders` |
| `GET /api/shopkeeper/orders` | `shopkeeper`, `shop_manager`, `super_admin` | List shop orders |
| `PATCH /api/shopkeeper/orders/:orderId/accept`, `.../decline` | `shopkeeper`, `shop_manager`, `super_admin` | Accept or decline incoming order |

### Orders, Payments & Delivery (`/api/orders`)
| Method & Path | Auth | Purpose |
| :--- | :--- | :--- |
| `GET /api/orders/delivery-rate`, `GET /api/orders/delivery-fee` | Public | Current delivery pricing & quote calculation |
| `POST /api/orders` | `customer` (`checkoutLimiter`) | Place COD or UPI order (idempotent) |
| `GET /api/orders/reconcile-idempotency`, `GET /api/orders/my-orders` | `customer` | Reconcile weak-network checkout & list orders |
| `POST /api/orders/:orderId/razorpay-order`, `POST /api/orders/:orderId/verify-payment` | `customer` (`paymentActionLimiter`) | Create Razorpay order & verify UPI signature |
| `GET /api/orders/:orderId/payment-status`, `GET /api/orders/:orderId/route`, `GET /api/orders/:orderId` | `auth` | Payment status, Google route polyline, order detail |
| `POST /api/orders/:orderId/rate` | `customer` | Rate delivered order products |
| `PATCH /api/orders/:orderId/cancel` | `customer`, `shop_manager`, `super_admin` | Cancel order & restore inventory/coins |
| `GET /api/orders/shop` | `shop_manager` | List town shop orders |
| `PATCH /api/orders/:orderId/confirm`, `.../preparing`, `.../ready`, `.../assign-rider` | `shop_manager`, `super_admin` | Progress order status & assign rider |
| `GET /api/orders/rider/tasks` | `rider` | Active & past rider tasks |
| `PATCH /api/orders/:orderId/pickup`, `.../collect-cod`, `.../delivered`, `.../location` | `rider` | Pickup, COD collection, delivery & GPS update |
| `POST /api/orders/:orderId/upi-qr` | `rider` (`paymentActionLimiter`) | Generate fixed-amount Razorpay UPI QR for COD |

### Customer Utilities, Slips, Uploads & Notifications
- **Addresses (`/api/addresses`, `customer`)**: `GET /`, `POST /`, `PATCH /:id`, `PATCH /:id/default`, `DELETE /:id`
- **Wishlist (`/api/wishlist`, `auth`)**: `GET /`, `POST /`, `DELETE /:productId`, `GET /check/:productId`
- **Coupons (`/api/coupons`, `auth`)**: `POST /validate`
- **Shopping Slips (`/api/slips`)**: `POST /`, `GET /mine`, `POST /:id/accept`, `PATCH /:id/reject` (`customer`); `GET /`, `PATCH /:id/quote`, `POST /:id/confirm` (`super_admin`, `shop_manager`); `PATCH /:id/cancel` (`customer`, `shop_manager`, `super_admin`); `GET /:id` (`auth`)
- **Uploads (`/api/uploads`)**: `POST /slip` (`customer`, `slipUploadLimiter`), `POST /shop`, `POST /product` (`super_admin`, `shop_manager`)
- **Notifications (`/api/notifications`, `auth`)**: `GET /`, `GET /unread-count`, `PATCH /:id/read`, `PATCH /read-all`, `DELETE /:id`, `POST /push-token`, `POST /register-token`, `DELETE /push-token`, `GET/PATCH /preferences`, `GET /web-push/vapid-public-key`, `POST /web-push/subscribe`, `POST /web-push/unsubscribe`, `POST /web-push/test`

### Super Admin (`/api/admin`, `super_admin` only)
- **Towns & Shops**: `GET/POST /towns`, `GET/PATCH /towns/:townId`, `PATCH /towns/:townId/status`; `GET/POST /shops`, `GET/PATCH /shops/:shopId`, `PATCH /shops/:shopId/status`, `PATCH /shops/:shopId/manager`
- **Users, Managers & Riders**: `GET /users`, `GET/POST /managers`, `PATCH/DELETE /managers/:managerId`, `PATCH /managers/:managerId/status`, `GET/POST /riders`, `PATCH/DELETE /riders/:riderId`, `PATCH /riders/:riderId/status`
- **Orders, Analytics & Finance**: `GET /orders`, `GET /orders/:orderId`, `GET /cod-reconciliation`, `GET /analytics/{overview,revenue,towns,shops,riders}`, `GET /dashboard`
- **Showcase, Coupons, Broadcasts & Settings**: `/homepage-showcase/*`, `GET/POST /coupons`, `DELETE /coupons/:id`, `POST /notifications/broadcast`, `GET /notifications/broadcasts`, `GET/PUT /settings/delivery-rate`, `GET/PUT /settings/category-delivery-fees`, `/order-success-sound*`, `PUT /profile/password`

---

## 3. Request, Response & Error Handling Conventions

- **Standard JSON Response**:
  - Success: `{ success: true, ...payload }` (or domain keys such as `{ order }`, `{ products }`).
  - Error: `{ success: false, message: "..." }` with HTTP `400` (validation / malformed JSON), `401` (missing/invalid JWT), `403` (role/ownership mismatch or inactive user), `404` (not found), `409` (duplicate/conflict), `429` (rate limit), or `500`/`503`.

---

## 4. Socket.IO Events (`backend/src/socket.js`)

| Direction | Event | Payload / Purpose |
| :--- | :--- | :--- |
| Client → Server | `order:join`, `order:watch`, `order:leave` | Subscribe/unsubscribe to `order:${orderId}` room (authorized) |
| Client → Server | `shop:join`, `town:join`, `town:leave` | Subscribe to shop or town room (`town:${id}:public` for customers) |
| Client → Server | `rider:location_update` | Rider `{ orderId, lat, lng }` (800ms throttle per order) |
| Server → Client | `order:created`, `shop:new_order`, `orders:changed` | New order placed / list refresh |
| Server → Client | `order:confirmed`, `order:preparing`, `order:ready_for_pickup`, `order:ready` | Order preparation status updates |
| Server → Client | `order:rider_assigned`, `orders:assigned`, `order:out_for_delivery`, `order:delivered`, `order:cancelled` | Rider assignment & delivery lifecycle |
| Server → Client | `order:payment`, `rider:location_updated`, `shop:status_changed`, `slips:changed`, `notification:new` | Payment confirmation, live GPS, shop open/closed, slip updates, in-app notifications |
