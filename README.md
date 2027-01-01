# JesFi — Hyperlocal Multi-Store Delivery Platform

JesFi is a production hyperlocal grocery, food, pharmacy, vegetable, meat, and general-store delivery platform built for district-level town operations (configured for **Darrang, Assam**). It connects **Customers**, **Shopkeepers**, **Shop Managers**, **Delivery Riders**, and **Super Admins** across three Android applications, a unified role-based web dashboard, a Node.js/Express/MongoDB backend, and a static marketing/policy site.

---

## Repository Structure

```text
JesFi-Android-Delivery/
├── backend/                  # Node.js + Express + Mongoose + Socket.IO API server
├── mobile-app/               # Customer Android app (Expo SDK 54 / React Native 0.81.5)
├── rider-app/                # Delivery Rider Android app (Expo SDK 54 / React Native 0.81.5)
├── shopkeeper-app/           # Shopkeeper Android app (Expo SDK 54 / React Native 0.81.5)
├── admin-dashboard/          # Unified React + Vite web portal (Super Admin + Shop Manager)
├── jesfi-web/                # Static landing & Google Play policy pages (Vercel)
├── docs/                     # Existing stage reports + handover documentation
│   └── handover/             # Complete 12-part Developer Handover Documentation
├── .github/workflows/        # GitHub Actions (keep-render-awake.yml)
└── scratch/                  # Local diagnostic scripts (git-ignored)
```

---

## Production Topology

| Component | Platform | Production URL / Identifier |
| :--- | :--- | :--- |
| **Backend API & Socket.IO** | Render | `https://api.jesfi.in` |
| **Database** | MongoDB Atlas | `MONGODB_URI` (`jesfi` database) |
| **Super Admin Portal** | Vercel (`admin-dashboard`) | `https://admin.jesfi.in` |
| **Shop Manager Portal** | Vercel (`admin-dashboard`) | `https://manager.jesfi.in` |
| **Dashboard Auth Portal** | Vercel (`admin-dashboard`) | `https://authentication.jesfi.in` |
| **Public / Policy Website** | Vercel (`jesfi-web`) | Static legal/landing pages |
| **Customer Android App** | Google Play / EAS | `com.jesfi.grocery` (`1.0.17`, `versionCode 18`) |
| **Rider Android App** | Google Play / EAS | `com.jesfi.rider` (`1.0.5`, `versionCode 6`) |
| **Shopkeeper Android App** | Google Play / EAS | `com.jesfi.shopkeeper` (`1.0.3`, `versionCode 4`) |

---

## Developer Handover Documentation

All detailed architecture, setup, API, database, business logic, release, and transfer guides live in `docs/handover/`:

1. [01-PROJECT-OVERVIEW.md](docs/handover/01-PROJECT-OVERVIEW.md) — Business purpose, features, tech stack, roles, and repo layout
2. [02-SYSTEM-ARCHITECTURE.md](docs/handover/02-SYSTEM-ARCHITECTURE.md) — System architecture, request lifecycle, auth, Socket.IO, and Mermaid diagrams
3. [03-DEVELOPMENT-SETUP.md](docs/handover/03-DEVELOPMENT-SETUP.md) — Software requirements, installation, env vars, Android SDK/Java/Gradle, and tests
4. [04-BACKEND-AND-API.md](docs/handover/04-BACKEND-AND-API.md) — Backend structure, REST endpoints, middleware, error handling, and Socket.IO events
5. [05-DATABASE-GUIDE.md](docs/handover/05-DATABASE-GUIDE.md) — MongoDB schemas, relationships, indexes, validation, and backup/restore
6. [06-BUSINESS-LOGIC.md](docs/handover/06-BUSINESS-LOGIC.md) — Orders, inventory, delivery fees, rider tracking, COD/UPI, webhooks, commissions, coins/coupons, slips, and search
7. [07-APPLICATION-GUIDE.md](docs/handover/07-APPLICATION-GUIDE.md) — Deep dive into all 3 mobile apps, Super Admin & Shop Manager portals, and `jesfi-web`
8. [08-DEPLOYMENT-GUIDE.md](docs/handover/08-DEPLOYMENT-GUIDE.md) — Render, Vercel, MongoDB Atlas, DNS, verification, and rollback procedures
9. [09-ANDROID-RELEASE-GUIDE.md](docs/handover/09-ANDROID-RELEASE-GUIDE.md) — Expo/EAS, local Gradle builds, `.aab`/`.apk`, keystores, FCM, and Play Console
10. [10-EXTERNAL-SERVICES.md](docs/handover/10-EXTERNAL-SERVICES.md) — Inventory of all external services, credential names, ownership transfer, and billing
11. [11-MAINTENANCE-AND-TROUBLESHOOTING.md](docs/handover/11-MAINTENANCE-AND-TROUBLESHOOTING.md) — Debugging, logs, webhooks, Android builds, known technical debt, and roadmap
12. [12-FINAL-HANDOVER-CHECKLIST.md](docs/handover/12-FINAL-HANDOVER-CHECKLIST.md) — Step-by-step ownership, secret rotation, and access removal checklist

---

## Quick Start (Local Development)

```bash
# 1. Backend
cd backend
npm install
cp .env.example .env   # Fill MONGODB_URI, JWT_SECRET, etc.
npm run dev            # Starts Express + Socket.IO on 0.0.0.0:5000

# 2. Admin & Manager Dashboard
cd admin-dashboard
npm install
cp .env.example .env   # Set VITE_API_URL=http://localhost:5000/api
npm run dev            # Starts Vite on http://localhost:5173

# 3. Mobile Apps (example: mobile-app)
cd mobile-app
npm install
npx expo start
```

See [03-DEVELOPMENT-SETUP.md](docs/handover/03-DEVELOPMENT-SETUP.md) for full local setup, Android emulator/LAN networking, and test suite commands.
