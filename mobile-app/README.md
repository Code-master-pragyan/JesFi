# JesFi Android app

Expo / React Native Android client for the JesFi Node.js + MongoDB backend.

## Connect to backend
1. Start the backend from the project root using its README.
2. The phone and development computer must be on the same Wi-Fi for local testing.
3. Find your computer's LAN IPv4 address (Windows: `ipconfig`; macOS/Linux: `ifconfig` or `ip addr`).
4. Copy `.env.example` to `.env` in this `mobile` folder and set:
   `EXPO_PUBLIC_API_URL=http://YOUR_COMPUTER_LAN_IP:5000`
   Do not use `localhost` on a physical phone: localhost refers to the phone itself.
5. Ensure your computer firewall allows inbound TCP port 5000 on the private network.

## Run on Android
Install Node.js 20+ and Expo Go on the Android phone.
```
cd mobile
npm install
npx expo start
```
Scan the QR code with Expo Go. For a USB/emulator setup, use `npm run android`.

## Build an installable APK
Create an Expo account, then:
```
npm install -g eas-cli
eas login
eas build:configure
eas build --platform android --profile preview
```
EAS builds the APK in the cloud and provides a download URL. A Google Play release should use the production profile and Play Console signing/release process.

## Mobile app capabilities
- Customer registration/login, category browsing, product search, catalogue, cart and Cash on Delivery checkout.
- Delivery address book: save, edit, delete, select and set a default address; each saved address includes a GPS map pin and reverse-geocoded address suggestion.
- Coordinates saved with the order in MongoDB.
- Admin order listing and assignment to seeded delivery partners.
- Rider order list, one-tap Google Maps navigation to customer's saved pin, status updates and foreground GPS sharing.
- Socket.IO connection for live order status/location events.

## Important limitations / launch checklist
- Android location access is foreground-only. It does not track a rider continuously in the background; background tracking needs additional permissions, a foreground service, battery-policy handling and privacy disclosures.
- This is a development starter, not a finished public Play Store release. Add customer/rider phone verification, password reset, privacy policy, terms, support, robust address validation, map preview/pin adjustment, push notifications, payment integration, production monitoring, security review and load testing.
- Set production API URL to an HTTPS domain before public release. Never ship database credentials or JWT secret in the mobile app.
- Backend checkout uses MongoDB transactions; use MongoDB Atlas or a replica-set-enabled local MongoDB.
- The current app can be used with seeded admin and rider accounts. Admin assigns orders to rider accounts created by the seed script.
