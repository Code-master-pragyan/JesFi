# JesFi / ZesFi — Backend API & Real-Time Engine

Production-grade RESTful API and WebSocket event dispatcher powering the JesFi hyperlocal grocery delivery platform.

---

## 1. Tech Stack
- **Runtime**: Node.js (v20+ LTS)
- **Framework**: Express.js
- **Database**: MongoDB with Mongoose ODM (utilizes multi-document ACID transactions)
- **Real-Time Layer**: Socket.IO (WebSockets)
- **Security**: Helmet, CORS, Express-Rate-Limit, JWT, BcryptJS

---

## 2. Directory Architecture
```
backend/
├── src/
│   ├── models/            # Mongoose schemas (User, Product, Order, ShoppingSlip)
│   ├── routes/            # Express endpoint routers (auth, products, addresses, orders)
│   ├── middleware.js      # JWT authentication and role validation guards
│   ├── seed.js            # Database seeder for demo catalog and admin/rider accounts
│   ├── server.js          # Main Express server and MongoDB connector
│   └── socket.js          # Socket.IO connection and room management
├── .env.example           # Environment variables template
├── package.json
└── README.md
```

---

## 3. Environment Setup

Create `.env` based on `.env.example`:
```env
PORT=5000
MONGODB_URI=mongodb://127.0.0.1:27017/jesfi
JWT_SECRET=your_super_secret_key_at_least_32_characters
CLIENT_ORIGIN=http://localhost:5173

# Admin & Rider Seed Defaults
ADMIN_NAME="JesFi Admin"
ADMIN_EMAIL="admin@jesfi.local"
ADMIN_PASSWORD="ChangeMe_Admin_123!"

RIDER_NAME="JesFi Rider"
RIDER_EMAIL="rider@jesfi.local"
RIDER_PASSWORD="ChangeMe_Rider_123!"
```

---

## 4. Getting Started

### 4.1 Install Dependencies
```bash
npm install
```

### 4.2 Seed Catalog & Test Accounts
```bash
npm run seed
```

### 4.3 Start Development Server
```bash
npm run dev
```
Server runs at `http://localhost:5000`. Test health: `GET http://localhost:5000/api/health`.

---

## 5. Scope of Works Needed for Full Production

The following workstreams need to be implemented directly in this folder:
1. **SMS OTP Gateway**: Integrate Fast2SMS/Twilio into `src/routes/auth.js` for mobile-first login.
2. **Payment Processing**: Integrate Razorpay SDK in `src/routes/payments.js` with webhook signature verification.
3. **Shopping Slip Digitization**: Create `src/models/ShoppingSlip.js` and `src/routes/slips.js` with Cloudinary signed image upload support.
4. **Push Notifications**: Connect Firebase Admin SDK (`firebase-admin`) to broadcast FCM push alerts on order milestone changes.
5. **Redis Caching**: Cache product catalog queries and implement Redis rate-limiting.

