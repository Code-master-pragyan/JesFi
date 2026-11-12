# [HISTORICAL / DEPRECATED] System Architecture & Technical Specifications

> ⚠️ **DEPRECATION & SUPERSEDED NOTICE:**  
> This architectural document contains legacy specifications including Razorpay webhooks, Redis caching, and Firebase Cloud Messaging (FCM), which have been excluded from the initial single-store MVP.  
> **Authoritative References:**  
> - For confirmed architecture decisions: See [`docs/ARCHITECTURE_DECISIONS.md`](./ARCHITECTURE_DECISIONS.md).  
> - For the active API contract: See [`docs/API_DOCUMENTATION.md`](./API_DOCUMENTATION.md).  
> - For the active database schemas: See [`docs/DATABASE_SCHEMA.md`](./DATABASE_SCHEMA.md).

---

## 1. High-Level Architecture

```
┌────────────────────────────────────────────────────────┐
│                   Client Layer                         │
│  ┌─────────────────────────┐  ┌─────────────────────┐  │
│  │ Mobile App (React Native│  │ Admin Dashboard     │  │
│  │ / Expo) - Customer/Rider│  │ (React + Vite + TW) │  │
│  └────────────┬────────────┘  └──────────┬──────────┘  │
└───────────────┼──────────────────────────┼─────────────┘
                │ HTTP REST / WebSocket    │ HTTP REST / WebSocket
                ▼                          ▼
┌────────────────────────────────────────────────────────┐
│                   Backend API Layer                    │
│             Node.js / Express.js Engine                │
│  ┌───────────────────────┐  ┌───────────────────────┐  │
│  │ REST Routing & Auth   │  │ Socket.IO Server      │  │
│  │ Rate Limit & Security │  │ Real-Time Rooms       │  │
│  └───────────┬───────────┘  └───────────┬───────────┘  │
└──────────────┼──────────────────────────┼──────────────┘
               │                          │
               ▼                          ▼
┌────────────────────────────────────────────────────────┐
│               Data & Cloud Infrastructure              │
│  ┌────────────────┐  ┌───────────────┐  ┌───────────┐  │
│  │ MongoDB Atlas  │  │ Redis Cache   │  │Cloudinary │  │
│  │ (Data Store)   │  │ (Sessions/OTP)│  │ (Media)   │  │
│  └────────────────┘  └───────────────┘  └───────────┘  │
│  ┌────────────────┐  ┌───────────────┐                 │
│  │ Razorpay (Pay) │  │ Firebase FCM  │                 │
│  └────────────────┘  └───────────────┘                 │
└────────────────────────────────────────────────────────┘
```

---

## 2. Real-Time WebSocket Streaming Model

- **Namespace**: `/`
- **Room Strategy**:
  - `order:{orderId}`: Room joined by customer who placed the order and assigned rider.
  - `admin:orders`: Room subscribed to by dispatchers to receive global `orders:changed` events.
- **Events**:
  - `order:watch` (client $\to$ server): Subscribes client token to `order:{orderId}` room.
  - `order:updated` (server $\to$ room): Broadcasts status milestone changes.
  - `rider:location` (rider $\to$ server $\to$ room): Emits `{ lat, lng, updatedAt }` during `out_for_delivery`.

---

## 3. Payment Flow & Signature Verification (Razorpay)

1. **Order Initiation**: Mobile app requests `POST /api/payments/razorpay/create-order` with order items and address.
2. **Backend**: Calculates total on server, initiates order via Razorpay API, returns `razorpayOrderId`.
3. **Mobile Payment Sheet**: Native Razorpay SDK opens UPI / Card / NetBanking modal.
4. **Verification**:
   ```javascript
   const crypto = require('crypto');
   const hmac = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET);
   hmac.update(`${razorpayOrderId}|${razorpayPaymentId}`);
   const generatedSignature = hmac.digest('hex');
   const isValid = generatedSignature === razorpaySignature;
   ```
5. **Confirmation**: If valid, order status moves to `confirmed`, stock is committed, and push notification triggers.

---

## 4. Environment Configuration (`.env`)

```env
# Server
PORT=5000
NODE_ENV=development
CLIENT_ORIGIN=http://localhost:5173

# Database & Cache
MONGODB_URI=mongodb+srv://...
REDIS_URI=redis://localhost:6379

# Security
JWT_SECRET=super_secret_jwt_key_at_least_32_characters

# Payments
RAZORPAY_KEY_ID=rzp_test_...
RAZORPAY_KEY_SECRET=...
RAZORPAY_WEBHOOK_SECRET=...

# Cloud Storage
CLOUDINARY_CLOUD_NAME=...
CLOUDINARY_API_KEY=...
CLOUDINARY_API_SECRET=...

# Push & SMS
FIREBASE_SERVICE_ACCOUNT_JSON=...
SMS_GATEWAY_API_KEY=...
```

