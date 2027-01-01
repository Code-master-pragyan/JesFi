# 08 — Deployment Guide

## 1. Backend Deployment on Render

- **Service Type**: Node.js Web Service (`backend/` root directory)
- **Production URL**: `https://api.jesfi.in`
- **Build Command**: `npm install`
- **Start Command**: `npm start` (`node src/server.js`)
- **Node Version**: `>= 20` (`engines.node` in `backend/package.json`)
- **Health Check Path**: `/api/health`
- **Keep-Awake**: `.github/workflows/keep-render-awake.yml` pings `https://api.jesfi.in/api/health` every 10 minutes via `curl`. (On Render Starter `$7/mo` or higher, the instance does not sleep on inactivity; the workflow remains harmless as a health monitor.)

---

## 2. Dashboard & Website Deployment on Vercel

### `admin-dashboard`
- **Framework Preset**: Vite
- **Build Command**: `npm run build` (`vite build`)
- **Output Directory**: `dist`
- **Routing (`admin-dashboard/vercel.json`)**: Rewrites `/(.*)` → `/index.html` for React Router SPA routes.
- **Assigned Domains**:
  - `admin.jesfi.in`
  - `manager.jesfi.in`
  - `authentication.jesfi.in`
- **Environment Variables**: `VITE_API_URL=https://api.jesfi.in/api`, `VITE_SOCKET_URL=https://api.jesfi.in`, `VITE_GOOGLE_MAPS_API_KEY`.

### `jesfi-web`
- **Framework Preset**: Other (Static HTML)
- **Routing (`jesfi-web/vercel.json`)**: `cleanUrls: true`, `trailingSlash: false`, rewrites `/delete-account`, `/privacy-policy`, `/terms`, `/refund-policy` to `.html` files.

---

## 3. MongoDB Atlas Configuration

- **Cluster Requirement**: Replica set (standard on MongoDB Atlas M0/M2/M10+) is **required** for Mongoose multi-document transactions during checkout, payment verification, and stock restoration.
- **Network Access**: Allow Render outbound IPs (or `0.0.0.0/0` with strong DB user credentials + TLS).
- **Connection Pooling**: Controlled by `MONGO_MAX_POOL_SIZE` (default `20`) and `MONGO_MIN_POOL_SIZE` (default `2`) in `backend/src/server.js`.

---

## 4. Production Environment Variable Checklist

Ensure all secrets in `backend/.env.example` are configured in Render's Environment tab (never committed to Git):
- Core: `NODE_ENV=production`, `PORT`, `MONGODB_URI`, `JWT_SECRET` (`>=32` chars), `CLIENT_ORIGIN`
- Maps & Media: `GOOGLE_ROUTES_API_KEY`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
- Payments: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
- Email / Push: `BREVO_API_KEY` (and/or `RESEND_API_KEY` / SMTP), `EMAIL_FROM`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`
- Feature Flags: `WHATSAPP_AUTH_ENABLED=false` (until WhatsApp template verified), `ADVANCED_SEARCH_V2_ENABLED=false`

---

## 5. Domain & DNS Configuration

| Hostname | Target | Purpose |
| :--- | :--- | :--- |
| `api.jesfi.in` | Render custom domain CNAME | Backend REST API & Socket.IO |
| `admin.jesfi.in` | Vercel CNAME | Super Admin Dashboard |
| `manager.jesfi.in` | Vercel CNAME | Shop Manager Portal |
| `authentication.jesfi.in` | Vercel CNAME | Shared Dashboard Login / Forgot Password |

*(Note: Because `admin-dashboard` uses HttpOnly cookies across `*.jesfi.in`, `api.jesfi.in` and the dashboard subdomains must remain under the same root domain `jesfi.in` with HTTPS enabled.)*

---

## 6. Deployment Verification & Rollback

1. **Verify Backend**:
   ```bash
   curl -fsS https://api.jesfi.in/api/health
   ```
2. **Verify Dashboard**: Open `https://authentication.jesfi.in`, sign in as Super Admin (`admin.jesfi.in`) and Shop Manager (`manager.jesfi.in`), confirm Socket.IO connects without CORS errors.
3. **Verify Razorpay Webhook**: Trigger a test payment or check Render logs for `POST /api/webhooks/razorpay` returning `200`.
4. **Rollback**:
   - **Render**: Use Render Dashboard → *Deploys* → *Rollback to previous deploy*.
   - **Vercel**: Use Vercel Dashboard → *Deployments* → *Promote to Production* on the previous healthy build.
