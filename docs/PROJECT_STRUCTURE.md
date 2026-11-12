# [HISTORICAL / DEPRECATED] ZesFi Project Directory Structure

> ⚠️ **DEPRECATION & SUPERSEDED NOTICE:**  
> This directory blueprint includes legacy references to Razorpay config, Redis, and multi-tier controllers.  
> **Authoritative References:**  
> - For active workspace layout: See [`START_HERE.md`](../START_HERE.md).  
> - For authoritative component breakdown: See [`docs/MVP_SCOPE_FINAL.md`](./MVP_SCOPE_FINAL.md).

---

```
JesFi-Android-Delivery/
├── docs/                      # Complete specifications & architectural documentation
│   ├── PROJECT_REQUIREMENTS.md
│   ├── SYSTEM_ARCHITECTURE.md
│   ├── API_DOCUMENTATION.md
│   ├── DATABASE_SCHEMA.md
│   ├── PROJECT_STRUCTURE.md
│   └── DEVELOPMENT_ROADMAP.md
│
├── backend/                   # Node.js + Express + Socket.IO REST & Real-time engine
│   ├── package.json
│   ├── .env.example
│   ├── README.md
│   ├── src/
│   │   ├── config/            # DB, Redis, Cloudinary, Razorpay, Socket configs
│   │   ├── controllers/       # Business logic (auth, orders, products, slips)
│   │   ├── middleware/        # JWT auth, role validation, rate limiters
│   │   ├── models/            # Mongoose models (User, Product, Order, Slip)
│   │   ├── routes/            # Express routers
│   │   ├── services/          # SMS OTP, Cloudinary upload, Push notifications
│   │   ├── socket/            # WebSocket room handlers & connection manager
│   │   ├── seed.js            # Initial catalog & demo accounts seeder
│   │   └── server.js          # App entrypoint
│   └── public/                # Static fallback files
│
├── mobile-app/                # React Native + Expo unified application
│   ├── package.json
│   ├── app.json
│   ├── eas.json
│   ├── .env.example
│   ├── README.md
│   ├── App.js                 # Root App entry with provider wrappers
│   └── src/
│       ├── navigation/        # AuthStack, CustomerTabs, RiderTabs
│       ├── screens/
│       │   ├── auth/          # Login, OTP verification, Register
│       │   ├── customer/      # Shop, ProductDetail, Cart, AddressBook, OrderTrack, SlipUpload
│       │   └── rider/         # AssignedOrders, ActiveDeliveryMap, ProofOfDelivery
│       ├── components/        # Reusable UI cards, buttons, modals, badges
│       ├── context/           # AuthContext, CartContext, SocketContext
│       └── services/          # API client, Background Location Task
│
└── admin-dashboard/           # React + Vite + Tailwind CSS Dark Store portal
    ├── package.json
    ├── vite.config.js
    ├── tailwind.config.js
    ├── README.md
    └── src/
        ├── components/        # Dispatch map, live rider table, order cards
        ├── pages/             # Dashboard, Orders, Catalog, SlipsReview, Riders
        └── services/          # API & WebSocket client
```

