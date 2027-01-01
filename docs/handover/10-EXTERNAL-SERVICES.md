# 10 — External Services & Ownership Transfer

All external services actually integrated in the JesFi codebase:

| Service | Purpose in JesFi | Credential / Env Var Names | Ownership Transfer & Billing |
| :--- | :--- | :--- | :--- |
| **MongoDB Atlas** | Primary database (`jesfi`), 2dsphere geo queries, transactions | `MONGODB_URI` | Transfer Organization/Project ownership to client; verify cluster tier & automated backups. |
| **Render** | Hosts `backend` Express + Socket.IO server (`api.jesfi.in`) | Render service env vars + custom domain | Transfer Render team/service or recreate under client Render account; Starter (`$7/mo`) or higher prevents sleep. |
| **Vercel** | Hosts `admin-dashboard` (`admin/manager/authentication.jesfi.in`) & `jesfi-web` | `VITE_API_URL`, `VITE_SOCKET_URL`, `VITE_GOOGLE_MAPS_API_KEY` | Transfer Vercel projects & domain bindings to client Vercel account. |
| **Domain Registrar (`jesfi.in`)** | DNS for `api`, `admin`, `manager`, `authentication` | Registrar login | Transfer `jesfi.in` domain ownership/registrar access to client. |
| **Google Cloud Platform** | **Google Routes API v2** (backend road distance/polylines) & **Google Maps SDK / JS API** (apps + dashboard) | `GOOGLE_ROUTES_API_KEY`, `GOOGLE_MAPS_ANDROID_API_KEY`, `VITE_GOOGLE_MAPS_API_KEY` | Transfer GCP project / billing account; enforce Android package + SHA-1 restrictions on client keys. |
| **Firebase (Google)** | FCM push notifications for all 3 Android apps (`jesfi-17e2c`) | `google-services.json`, `FIREBASE_SERVICE_ACCOUNT_PATH` (if used) | Add client Google account as **Owner** in Firebase Console (`jesfi-17e2c`), then remove previous developer. |
| **Razorpay** | UPI Checkout Orders, Webhooks, and Rider COD UPI QR fallback | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Transfer Razorpay business account / KYC ownership & update webhook URL (`https://api.jesfi.in/api/webhooks/razorpay`). |
| **Cloudinary** | Stores product photos, shop images, showcase videos, shopping slips | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Transfer Cloudinary account & billing plan (Free tier credit limits affect heavy image/video traffic). |
| **Brevo / Resend / SMTP** | Transactional Email OTPs & password-reset emails | `BREVO_API_KEY`, `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_SMTP_*` | Transfer or replace API keys under client's Brevo/Resend account. |
| **Expo / EAS** | Cloud Android builds (`.aab`/`.apk`) & push token routing | `EXPO_ACCESS_TOKEN`, `owner`, `extra.eas.projectId` | Transfer Expo projects (`jesfi`, `jesfi-rider`, `jesfi-shopkeeper`) or re-run `eas init` under client Expo org. |
| **Google Play Console** | Android app distribution (`com.jesfi.grocery`, `com.jesfi.rider`, `com.jesfi.shopkeeper`) | Play Console account + Upload Keystores | Transfer apps or grant client Account Owner access in Google Play Console. |
| **GitHub** | Private source repo + `keep-render-awake.yml` Action | GitHub repository access | Transfer repository ownership to client GitHub account/org. |

*(Note: WhatsApp OTP is gated behind `WHATSAPP_AUTH_ENABLED=false` pending WhatsApp Business message template approval; Web Push uses self-generated `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` pairs rather than a paid external SaaS.)*
