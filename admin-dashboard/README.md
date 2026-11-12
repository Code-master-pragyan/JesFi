# JesFi / ZesFi — Operations & Admin Dashboard

Modern web dashboard for store managers, operators, and dispatchers to manage dark store inventory, process incoming orders, digitize customer shopping slips, and track active delivery partners in real time.

---

## 1. Tech Stack
- **Framework**: React 18+ with Vite
- **Styling**: Tailwind CSS
- **Real-Time Layer**: Socket.IO Client
- **Icons & UI**: Lucide React
- **Maps**: Leaflet / React-Leaflet or Google Maps JavaScript API

---

## 2. Directory Architecture
```
admin-dashboard/
├── src/
│   ├── assets/            # Brand logos, icons, sounds
│   ├── components/        # Reusable UI components
│   │   ├── OrderCard.jsx
│   │   ├── DispatchMap.jsx
│   │   ├── InventoryTable.jsx
│   │   └── RiderList.jsx
│   ├── context/           # AuthContext, NotificationContext
│   ├── pages/
│   │   ├── Login.jsx
│   │   ├── LiveOrders.jsx     # Dispatch grid with audio alerts
│   │   ├── Catalog.jsx        # Product & stock management
│   │   ├── SlipsReview.jsx    # Handwritten slip quotation converter
│   │   ├── Riders.jsx         # Delivery partner performance & tracking
│   │   └── Analytics.jsx      # Daily sales & metrics
│   ├── services/          # API & WebSocket client
│   ├── App.jsx
│   └── main.jsx
├── index.html
├── package.json
├── tailwind.config.js
├── vite.config.js
└── README.md
```

---

## 3. Environment Setup

Create `.env` in this directory:
```env
VITE_API_URL=http://localhost:5000/api
VITE_SOCKET_URL=http://localhost:5000
```

---

## 4. Key Operational Modules to Implement

### 4.1 Live Order Dispatch Center
- **Sound Alerts**: Audio chime on new incoming orders (`orders:changed` socket event).
- **Status Pipeline**: Drag-and-drop or single-click status progression (`confirmed` $\to$ `assigned` $\to$ `out_for_delivery`).
- **Rider Assignment**: Quick dropdown listing nearby idle delivery partners.

### 4.2 Shopping Slip Digitization Tool
- Split-screen UI: Customer's handwritten list photo on the left, catalog search & quotation builder on the right.
- Add matching items, adjust quantities, calculate total, and hit **"Send Quotation to Customer"**.

### 4.3 Real-Time Fleet Map
- Geospatial map displaying dark store hub location, active delivery pins, and live rider GPS pins.

### 4.4 Inventory & Stock Control
- Real-time stock decrement sync.
- Low-stock badge alerts and bulk price/availability toggle.

