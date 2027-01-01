# 02 — System Architecture

## 1. High-Level Architecture

JesFi uses a centralized **monolith API + real-time WebSocket server** (`backend/src/server.js`) backed by **MongoDB Atlas**, serving three React Native Android clients (`mobile-app`, `rider-app`, `shopkeeper-app`) and one multi-tenant React SPA (`admin-dashboard`) hosted on Vercel.

```mermaid
flowchart TB
    subgraph Clients
        CUST["mobile-app (Customer)<br/>com.jesfi.grocery"]
        RIDER["rider-app (Rider)<br/>com.jesfi.rider"]
        SHOP["shopkeeper-app (Shopkeeper)<br/>com.jesfi.shopkeeper"]
        ADMIN["admin-dashboard<br/>admin.jesfi.in / manager.jesfi.in"]
        WEB["jesfi-web<br/>Static Legal & Landing"]
    end

    subgraph Hosting
        API["Render: backend/src/server.js<br/>Express + Socket.IO (https://api.jesfi.in)"]
        DB[("MongoDB Atlas<br/>jesfi")]
    end

    subgraph External
        RZP["Razorpay<br/>UPI Orders, QR & Webhooks"]
        CLD["Cloudinary<br/>Images & Showcase Videos"]
        GMAP["Google Routes API v2 & Maps SDK<br/>Road Distance & Polylines"]
        FCM["FCM / Expo Push & Web Push<br/>Push Notifications"]
        MAIL["Brevo / Resend / SMTP<br/>OTP & Alerts"]
    end

    CUST <-->|HTTPS REST + WSS| API
    RIDER <-->|HTTPS REST + WSS| API
    SHOP <-->|HTTPS REST + WSS| API
    ADMIN <-->|HTTPS REST + WSS + HttpOnly Cookie| API

    API <--> DB
    API <--> RZP
    API <--> CLD
    API <--> GMAP
    API --> FCM
    API --> MAIL
```

---

## 2. Backend Request Lifecycle (`backend/src/server.js`)

Incoming HTTP requests pass through the following middleware pipeline in exact order:

1. **Proxy Trust**: `app.set('trust proxy', 1)` (required behind Render's reverse proxy for accurate `req.ip` rate limiting).
2. **Security Headers**: `helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'cross-origin' }, crossOriginEmbedderPolicy: false })`.
3. **CORS (`src/utils/corsConfig.js`)**:
   - In non-production (`NODE_ENV !== 'production'`), allows `*`.
   - In production, validates `Origin` against `CLIENT_ORIGIN` plus `https://authentication.jesfi.in`, `https://manager.jesfi.in`, and `https://admin.jesfi.in`. Requests without an `Origin` header (native mobile apps, curl) are allowed.
4. **Raw Webhook Mount**: `/api/webhooks` is mounted **before** `express.json()` so `express.raw({ type: 'application/json', limit: '1mb' })` preserves exact raw body bytes for Razorpay HMAC-SHA256 signature verification.
5. **JSON Body Parser**: `express.json({ limit: '1mb' })`.
6. **Static Media**: `/uploads` and `/assets` with `Cross-Origin-Resource-Policy: cross-origin`, `Access-Control-Allow-Origin: *`, and `Accept-Ranges: bytes`.
7. **Global Rate Limiter**: `express-rate-limit` on `/api` (15-minute window, `RATE_LIMIT_MAX` or `3000` in production / `5000` in development; skips `/api/health`).
8. **Route Handlers & Route-Specific Limiters**: Login, OTP, checkout, payment, slip upload, and geocoding routes apply stricter per-route limiters.
9. **Global Error Handler**: Catches malformed JSON (`SyntaxError` / `entity.parse.failed` → `400`) and unhandled errors (`err.status || 500`) returning `{ success: false, message }`.

---

## 3. Authentication & Authorization (`backend/src/middleware.js`)

- **Token Issuance**: JWT signed with `JWT_SECRET` (`jsonwebtoken`), configurable via `JWT_EXPIRES_IN`.
- **Token Transport**:
  - **Mobile apps**: `Authorization: Bearer <token>` stored in `AsyncStorage`.
  - **Web Dashboard (`admin-dashboard`)**: HttpOnly cookie (`jesfi_token`) with `credentials: 'include'` on production `*.jesfi.in` subdomains, and Bearer token in `localStorage` (`jesfi_admin_token`) on localhost.
- **Verification (`auth` middleware)**:
  - Verifies JWT signature and loads `User` (`_id name email phone role isActive shop town`) via `.lean()`.
  - Rejects disabled users (`isActive === false`) with HTTP `403`.
  - Non-production includes a dev bypass (`jesfi_demo_jwt_token_development_only`) that is strictly blocked when `NODE_ENV === 'production'`.
- **Authorization Helpers**:
  - `allow(...roles)`: Role-based access guard.
  - `canManageShop(user, shop)`: Allows `super_admin`, `shop_manager` of the shop's town, or `shopkeeper` assigned to that shop.
  - `canOperateInTown(user, townId)`: Restricts `shop_manager` to their assigned `user.town`.

---

## 4. Real-Time Communication (`backend/src/socket.js`)

Socket.IO attaches to the same HTTP server on `0.0.0.0:${PORT}` and shares CORS origins with Express.

- **Handshake Auth**: Reads JWT from `socket.handshake.auth.token`, `Authorization` header, or `jesfi_token` cookie; rejects unauthenticated or inactive users.
- **Room Topology**:
  - `user:${userId}` — joined automatically for every authenticated user.
  - `admin:global` — joined automatically for `super_admin`.
  - `shop:${shopId}` — joined automatically for `shopkeeper` / `shop_manager` with `user.shop`, and for all shops in `user.town` for `shop_manager`.
  - `town:${townId}` — joined for `shop_manager` / `super_admin`.
  - `town:${townId}:public` — joined by `customer` on `town:join` (prevents leaking shop/order PII to customers).
  - `order:${orderId}` — joined via `order:join` / `order:watch` after verifying order ownership/role authorization.

```mermaid
sequenceDiagram
    participant C as Customer App
    participant S as Backend (Express + Socket.IO)
    participant M as Shop Manager / Shopkeeper
    participant R as Rider App

    C->>S: POST /api/orders (COD or UPI)
    S-->>M: Socket: order:created / shop:new_order + Push
    M->>S: PATCH /api/orders/:id/confirm -> preparing -> ready
    S-->>C: Socket: order:confirmed / order:preparing / order:ready_for_pickup
    M->>S: PATCH /api/orders/:id/assign-rider
    S-->>R: Socket: orders:assigned + FCM (order_ring.wav)
    R->>S: PATCH /api/orders/:id/pickup
    S-->>C: Socket: order:out_for_delivery (opens GoogleInAppMap)
    loop Every ~10s / 15m while delivering
        R->>S: Socket: rider:location_update (800ms throttle)
        S-->>C: Socket: rider:location_updated
    end
    R->>S: PATCH /api/orders/:id/delivered
    S-->>C: Socket: order:delivered
```

---

## 5. Background Schedulers & Reliability

- **Checkout Expiry Sweep (`src/services/checkoutExpiryService.js`)**: Runs every 60 seconds inside `server.js` to expire `awaiting_payment` UPI orders past their 15-minute `paymentExpiresAt`, restoring reserved product stock, reversing applied coins, and releasing coupon reservations.
- **Render Keep-Awake**: `.github/workflows/keep-render-awake.yml` pings `https://api.jesfi.in/api/health` every 10 minutes via GitHub Actions cron (plus `backend/scripts/keep-render-awake.js` for manual/standalone pinging).
- **HTTP Timeouts**: `server.keepAliveTimeout = 65000`, `server.headersTimeout = 66000`, `server.requestTimeout = 30000`.
