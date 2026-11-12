# [HISTORICAL / DEPRECATED] Phased Development Roadmap

> ⚠️ **DEPRECATION & SUPERSEDED NOTICE:**  
> This generic 12-week roadmap contains obsolete phases (Razorpay payment integration, cashback wallet ledger, Redis caching).  
> **Authoritative Reference:**  
> - For the confirmed development sequence targeted through December 21, 2026: See [`docs/DEVELOPMENT_SEQUENCE.md`](./DEVELOPMENT_SEQUENCE.md).

---

## Phase 1: Authentication & Phone OTP Engine (Week 1–2)
- [ ] Connect SMS Gateway (Fast2SMS / Twilio).
- [ ] Implement phone OTP generation, rate-limiting, and verification.
- [ ] Store secure session tokens on mobile using `expo-secure-store`.
- [ ] Role-based route protection for Customer, Delivery Partner, and Admin.

---

## Phase 2: Mobile App Refactoring & Core UI/UX (Week 3–4)
- [ ] Modularize [`mobile/App.js`](file:///c:/Users/ASUS/Downloads/JesFi-Android-Delivery-Updated/JesFi-Android-Delivery/mobile/App.js) into React Navigation screens and components.
- [ ] Implement modern Blinkit-style yellow & dark theme with category banners.
- [ ] Integrate React Native Maps with interactive pins for address selection.
- [ ] Real-time order tracking map with live rider movement over WebSockets.

---

## Phase 3: The "Shopping Slip" Digitization Engine (Week 5–6)
- [ ] Set up Cloudinary or S3 signed image uploads.
- [ ] Build mobile camera & gallery slip upload screen.
- [ ] Build Admin quotation view: store manager converts slip image into product lines.
- [ ] Customer approval flow: 1-tap accept quotation $\to$ Instant checkout.

---

## Phase 4: Payment Gateway & Cashback Wallet (Week 7–8)
- [ ] Integrate Razorpay Mobile Checkout (UPI, Cards, NetBanking).
- [ ] Backend Razorpay HMAC-SHA256 signature verification & webhooks.
- [ ] ZesFi Coins Cashback ledger (earn coins on deliveries, redeem at checkout).

---

## Phase 5: Operations & Dark Store Admin Portal (Week 9–10)
- [ ] Scaffold standalone React + Vite + Tailwind CSS admin app in `admin-dashboard/`.
- [ ] Live dispatch grid with real-time order notifications.
- [ ] Interactive live map showing active riders and delivery destinations.
- [ ] Inventory catalog management with bulk CSV upload and low-stock alerts.

---

## Phase 6: Push Notifications, DevOps & Production Hardening (Week 11–12)
- [ ] Firebase Cloud Messaging (FCM) integration for background push alerts.
- [ ] Redis caching for product catalog and session rate-limiting.
- [ ] Background GPS tracking task on Android for delivery partners.
- [ ] EAS production Android build (`.aab` / `.apk`) and production server deployment (AWS/DigitalOcean/Render).

