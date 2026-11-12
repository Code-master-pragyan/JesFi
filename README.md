# JesFi — Node.js + MongoDB edition

This is a runnable starter application with a real API, MongoDB persistence, password-hashed accounts, role-based authorization, order management, rider assignment/status updates, GPS location updates and Socket.IO live events.

## Requirements
- Node.js 20 or newer
- MongoDB locally **or** a MongoDB Atlas database
- VS Code (optional)

## 1. Configure the database
### Option A — MongoDB Atlas
1. Create a free cluster at https://www.mongodb.com/atlas.
2. Create a database user and allow your development IP address in Network Access.
3. Copy the Node.js connection string. Replace `<password>` with the database user's password. Do not share this string publicly.

### Option B — local MongoDB
Install and start MongoDB Community Server. The default URI in `.env.example` uses `mongodb://127.0.0.1:27017/jesfi`.

## 2. Configure the project
1. Extract the ZIP and open the `JesFi-Node-MongoDB` folder in VS Code.
2. Open the VS Code terminal in that folder.
3. Run `npm install`.
4. Copy `.env.example` to a new file named `.env`.
5. Edit `.env`: set `MONGODB_URI`, and replace `JWT_SECRET` with a long random secret. Set unique strong admin and rider emails/passwords. Do not keep the example passwords.

Example:
```
MONGODB_URI=mongodb+srv://YOUR_DB_USER:YOUR_DB_PASSWORD@YOUR_CLUSTER/jesfi?retryWrites=true&w=majority
JWT_SECRET=paste-a-long-random-secret-here
ADMIN_EMAIL=admin@yourdomain.com
ADMIN_PASSWORD=use-a-strong-unique-password
RIDER_EMAIL=rider@yourdomain.com
RIDER_PASSWORD=use-another-strong-password
```

6. Create initial admin/rider accounts and sample products:
   `npm run seed`
7. Start the server:
   `npm run dev`
8. Open http://localhost:5000 in your browser. Do **not** open `public/index.html` directly; the frontend must use the Express server.

## 3. Sign in
- Register a normal customer using Login / Register.
- Sign in as the admin using the credentials you placed in `.env`.
- Sign in as the rider using the rider credentials you placed in `.env`.
- The seed command creates admin and rider accounts; it refuses the example `ChangeMe_...` passwords.

## Included API
- `POST /api/auth/register` — customer registration
- `POST /api/auth/login` — login
- `GET /api/auth/me` — current account
- `GET /api/products` — product catalog with `search` and `category` query filters\n- `GET /api/products/categories` — available product categories\n- `GET/POST /api/addresses` — list and save customer delivery addresses\n- `PATCH /api/addresses/:id` — edit a saved address\n- `PATCH /api/addresses/:id/default` — select the default delivery address\n- `DELETE /api/addresses/:id` — delete a saved address
- `POST/PATCH/DELETE /api/products` — admin product management
- `POST /api/orders` — customer checkout (COD)
- `GET /api/orders/mine` — customer's orders
- `GET /api/orders` — admin orders / rider's assigned active orders
- `PATCH /api/orders/:id/status` — admin/rider status updates and admin rider assignment
- `PATCH /api/orders/:id/location` — rider GPS update during delivery
- Socket.IO `order:watch`, `order:updated`, `rider:location`, `orders:changed` — authorized live order events

## Notes before a real public launch
- This is a functional starter, not a fully audited production commerce platform.
- The included browser UI is a compact API-connected starter screen, not a pixel-for-pixel port of the earlier JesFi demo design.
- The Android shop includes product category filters, product search and a customer address book with GPS pins, default-address selection and deletion. Checkout supports Cash on Delivery only. Payment gateway, refunds, invoices, SMS/WhatsApp alerts, maps/continuous background GPS, image upload, tax/shipping configuration and customer support need additional integration.
- MongoDB transactions require a replica set; MongoDB Atlas supports this. For local development, use a replica-set-enabled MongoDB instance or adapt the checkout transaction logic for your local setup.
- Admin/rider accounts must be provisioned by the owner. Never expose seed credentials or `.env`.
- Before launch, use HTTPS, configure CORS to your exact domain, set database backups and least-privilege access, add email/phone verification, stronger validation, audit logs, monitoring and security testing.
- Socket live events are emitted for order changes. Customers must press “Live updates” on an order to subscribe; the rider screen currently shares a GPS position on request rather than continuously in the background.


## Android app
See [`mobile/README.md`](mobile/README.md) for the Android app, GPS address capture, rider navigation and APK build instructions.
