# JesFi (ZesFi) — Developer Quickstart & Infrastructure Guide
**Architecture Version:** 2.0.0 (District Multi-Store Marketplace)  
**Document Type:** Onboarding & Startup Manual  

---

## 1. Repository Architecture

```text
JesFi-Android-Delivery/
├── docs/                   # Authoritative technical, business, and schema specifications
├── backend/                # Node.js + Express + MongoDB REST API & Socket.IO server
├── mobile-app/             # React Native + Expo SDK 54 client (Customer & Rider interfaces)
└── admin-dashboard/        # React 18 + Vite + Tailwind CSS console (Super Admin & Shop Manager)
```

---

## 2. Prerequisites & Runtime Versions

Ensure your development environment meets the following requirements:
- **Node.js**: `v20.x` or newer LTS (`v22.19.0` verified).
- **npm**: `10.x` or newer (`10.9.3` verified).
- **Mobile Development**:
  - Physical Android device with **Expo Go** app installed (connected to the same Wi-Fi network), **OR**
  - Android Studio Emulator (API 34+).
- **Database**:
  - Local MongoDB Community Server running on `mongodb://127.0.0.1:27017`, **OR**
  - MongoDB Atlas M0 replica-set connection string.

---

## 3. How to Install Dependencies

Each application maintains its own isolated dependencies and deterministic `package-lock.json`:

### 3.1 Backend
```bash
cd backend
npm install
```

### 3.2 Admin Dashboard
```bash
cd admin-dashboard
npm install
```

### 3.3 Mobile Application
```bash
cd mobile-app
npm install
```

---

## 4. Environment Variables Configuration

Before launching, copy the `.env.example` templates to `.env` in each respective folder:

### 4.1 Backend (`backend/.env`)
Create `backend/.env` from `backend/.env.example`:
```env
PORT=5000
NODE_ENV=development
MONGODB_URI=mongodb://127.0.0.1:27017/jesfi
JWT_SECRET=replace_this_with_a_secure_random_secret_at_least_32_characters
CLIENT_ORIGIN=http://localhost:5173

# Cloudinary Media Storage Credentials (Owner Action)
CLOUDINARY_CLOUD_NAME=your_cloudinary_cloud_name
CLOUDINARY_API_KEY=your_cloudinary_api_key
CLOUDINARY_API_SECRET=your_cloudinary_api_secret

# Super Admin & Rider Seed Defaults
SUPER_ADMIN_NAME="JesFi Super Admin"
SUPER_ADMIN_EMAIL=admin@jesfi.local
SUPER_ADMIN_PASSWORD=ChangeMe_Admin_123!
RIDER_NAME="JesFi Rider"
RIDER_EMAIL=rider@jesfi.local
RIDER_PASSWORD=ChangeMe_Rider_123!
```

### 4.2 Admin Dashboard (`admin-dashboard/.env`)
Create `admin-dashboard/.env` from `admin-dashboard/.env.example`:
```env
VITE_API_URL=http://localhost:5000/api
VITE_SOCKET_URL=http://localhost:5000
```

### 4.3 Mobile Application (`mobile-app/.env`)
Create `mobile-app/.env` from `mobile-app/.env.example`:
```env
# Use your computer's local network IP for physical Android device testing:
EXPO_PUBLIC_API_URL=http://192.168.1.10:5000
# For Android Studio Emulator, use:
# EXPO_PUBLIC_API_URL=http://10.0.2.2:5000
```

---

## 5. How to Start the Applications

### 5.1 Start Backend Server
```bash
cd backend
npm run dev
```
- Server starts at `http://localhost:5000`.
- Health check: `GET http://localhost:5000/api/health`.

### 5.2 Start Admin Dashboard
```bash
cd admin-dashboard
npm run dev
```
- Local dashboard runs at `http://localhost:5173`.
- Production build validation: `npm run build`.

### 5.3 Start Mobile Application
```bash
cd mobile-app
npm start
```
- Opens Metro bundler and QR code. Scan with **Expo Go** on Android.
- For USB-connected emulator: `npm run android`.

---

## 6. External Credentials Required from Project Owner

The following credentials must be provisioned and supplied by the project owner for production staging:
1. **Cloudinary Account**:
   - `CLOUDINARY_CLOUD_NAME`
   - `CLOUDINARY_API_KEY`
   - `CLOUDINARY_API_SECRET`
   *(Required to accept physical shopping-slip photos and product catalog images).*
2. **MongoDB Atlas M0 Cluster**:
   - A standard MongoDB connection URI with multi-document replica-set support for stock deduction transactions.
3. **Render Account**:
   - For backend web service deployment.
