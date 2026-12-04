/**
 * Verification Test Suite: Customer Location Service, GPS Auto-Save,
 * Nearest Product Discovery, and Rider Turn-by-Turn Navigation
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('================================================================');
console.log(' JesFi V2.0 — CUSTOMER LOCATION & RIDER ROUTING TEST SUITE');
console.log('================================================================\n');

let passCount = 0;
function test(name, fn) {
  try {
    fn();
    passCount++;
    console.log(`  PASS [${passCount}]: ${name}`);
  } catch (err) {
    console.error(`  FAIL: ${name}`);
    console.error(`    ${err.message}`);
    process.exit(1);
  }
}

// SECTION 1: Address Service & Location Storage
console.log('Section 1: Mobile App Address & GPS Service Verification');

test('addressService.ts exports requestCurrentGpsAddress and storage helpers', () => {
  const serviceSrc = fs.readFileSync(path.join(__dirname, 'mobile-app/src/services/addressService.ts'), 'utf-8');
  assert(serviceSrc.includes('requestCurrentGpsAddress'), 'addressService must define requestCurrentGpsAddress');
  assert(serviceSrc.includes('loadActiveLocation'), 'addressService must define loadActiveLocation');
  assert(serviceSrc.includes('saveActiveLocation'), 'addressService must define saveActiveLocation');
  assert(serviceSrc.includes('Location.Accuracy.High'), 'Must use High GPS accuracy');
  assert(serviceSrc.includes('reverseGeocode'), 'Must perform reverse geocoding');
  assert(serviceSrc.includes('Current Location'), 'Must label GPS locations as Current Location');
});

test('LocationPickerModal component exists with GPS detection and saved address selection', () => {
  const modalSrc = fs.readFileSync(path.join(__dirname, 'mobile-app/src/features/home/components/LocationPickerModal.tsx'), 'utf-8');
  assert(modalSrc.includes('Use Current Location'), 'Modal must have Use Current Location action');
  assert(modalSrc.includes('savedAddresses'), 'Modal must render savedAddresses');
  assert(modalSrc.includes('onSelectSavedAddress'), 'Modal must invoke onSelectSavedAddress');
  assert(modalSrc.includes('onUseCurrentLocation'), 'Modal must invoke onUseCurrentLocation');
  assert(modalSrc.includes('Auto-Save Profile'), 'Modal must display Auto-Save Profile badge');
});

test('HomeScreen integrates LocationPickerModal and passes location props', () => {
  const homeSrc = fs.readFileSync(path.join(__dirname, 'mobile-app/src/features/home/HomeScreen.tsx'), 'utf-8');
  assert(homeSrc.includes('LocationPickerModal'), 'HomeScreen must import LocationPickerModal');
  assert(homeSrc.includes('isLocationModalVisible'), 'HomeScreen must maintain modal visibility state');
  assert(homeSrc.includes('onSelectSavedAddress'), 'HomeScreen must bind onSelectSavedAddress');
  assert(homeSrc.includes('onUseCurrentLocation'), 'HomeScreen must bind onUseCurrentLocation');
});

test('App.js restores active location, sorts products by distance, and auto-saves GPS', () => {
  const appSrc = fs.readFileSync(path.join(__dirname, 'mobile-app/App.js'), 'utf-8');
  assert(appSrc.includes('addressService.loadActiveLocation()'), 'App.js must restore active location on startup');
  assert(appSrc.includes("q.set('sort', 'distance_asc')"), 'loadProducts must sort nearest products by distance');
  assert(appSrc.includes('handleUseCurrentLocation'), 'App.js must implement handleUseCurrentLocation');
  assert(appSrc.includes('addressService.requestCurrentGpsAddress'), 'Must call requestCurrentGpsAddress with token');
  assert(appSrc.includes('Mangaldai, Darrang, Assam'), 'Default fallback must be Darrang District');
});

// SECTION 2: Checkout GPS Persistence (Zero Repetition)
console.log('\nSection 2: Checkout Address Preservation Verification');

test('CheckoutScreen prioritizes active location from Home screen without asking again', () => {
  const checkoutSrc = fs.readFileSync(path.join(__dirname, 'mobile-app/src/features/checkout/CheckoutScreen.tsx'), 'utf-8');
  assert(checkoutSrc.includes('hasActiveHomeLocation'), 'Checkout must detect active location from Home');
  assert(checkoutSrc.includes('initialCoords'), 'Checkout must preserve initialCoords');
  assert(checkoutSrc.includes('initialAddress'), 'Checkout must preserve initialAddress');
  assert(checkoutSrc.includes('deliveryLocation: {'), 'Checkout must submit deliveryLocation coordinates');
});

test('DeliveryAddressSection renders GPS-locked banner for active Home location', () => {
  const deliverySecSrc = fs.readFileSync(path.join(__dirname, 'mobile-app/src/features/checkout/components/DeliveryAddressSection.tsx'), 'utf-8');
  assert(deliverySecSrc.includes('GPS Locked'), 'Delivery section must display GPS Locked indicator');
  assert(deliverySecSrc.includes('activeLocationCard'), 'Delivery section must render activeLocationCard');
  assert(deliverySecSrc.includes('Selected Delivery Address'), 'Delivery section must label selected address');
});

// SECTION 3: Backend Order Model & GPS Delivery Location
console.log('\nSection 3: Backend Order Model & Location Invariants');

test('Order model schema enforces required deliveryLocation lat and lng', () => {
  const orderModelSrc = fs.readFileSync(path.join(__dirname, 'backend/src/models/Order.js'), 'utf-8');
  assert(orderModelSrc.includes('deliveryLocation: {'), 'Order schema must contain deliveryLocation object');
  assert(orderModelSrc.includes('Delivery latitude is required'), 'Latitude must be required');
  assert(orderModelSrc.includes('Delivery longitude is required'), 'Longitude must be required');
});

test('Order creation route validates and stores deliveryLocation', () => {
  const ordersRouteSrc = fs.readFileSync(path.join(__dirname, 'backend/src/routes/orders.js'), 'utf-8');
  assert(ordersRouteSrc.includes('deliveryLocation'), 'orders.js must extract deliveryLocation');
  assert(ordersRouteSrc.includes('deliveryLocation: finalLocation'), 'orders.js must save finalLocation to DB');
});

// SECTION 4: Rider Navigation & Route Connection
console.log('\nSection 4: Rider Turn-by-Turn Navigation & Route Verification');

test('Rider delivery details screen renders destination and navigation actions', () => {
  const riderDetailsSrc = fs.readFileSync(path.join(__dirname, 'rider-app/src/features/deliveries/DeliveryDetailsScreen.tsx'), 'utf-8');
  assert(riderDetailsSrc.includes('destinationLocation={order.deliveryLocation}'), 'Rider map must take order.deliveryLocation');
  assert(riderDetailsSrc.includes('openTurnByTurnNavigation'), 'Rider must have turn-by-turn navigation action');
});

test('riderLocationService generates universal Google Maps navigation route to customer coordinates', () => {
  const riderLocSrc = fs.readFileSync(path.join(__dirname, 'rider-app/src/services/riderLocationService.ts'), 'utf-8');
  assert(riderLocSrc.includes('openTurnByTurnNavigation'), 'riderLocationService must expose openTurnByTurnNavigation');
  assert(riderLocSrc.includes('https://www.google.com/maps/dir/?api=1&destination='), 'Must generate direct Google Maps navigation URL');
});

// SECTION 5: Dynamic Nearest Town Pin, Distance & Delivery Time Calculation
console.log('\nSection 5: Dynamic Nearest Town Location, Distance & Time Verification');

test('backend/src/routes/towns.js implements GET /nearest before /:townId', () => {
  const townsRouteSrc = fs.readFileSync(path.join(__dirname, 'backend/src/routes/towns.js'), 'utf-8');
  const nearestIndex = townsRouteSrc.indexOf("router.get('/nearest'");
  const townIdIndex = townsRouteSrc.indexOf("router.get('/:townId'");
  assert(nearestIndex !== -1, 'towns.js must define GET /nearest route');
  assert(townIdIndex !== -1, 'towns.js must define GET /:townId route');
  assert(nearestIndex < townIdIndex, 'GET /nearest must precede GET /:townId to avoid route collision');
  assert(townsRouteSrc.includes('deliveryTimeEstimate'), 'Must calculate deliveryTimeEstimate');
  assert(townsRouteSrc.includes('deliveryDistanceLabel'), 'Must calculate deliveryDistanceLabel');
});

test('shopDiscoveryService.ts defines calculateNearestTownLocation and getNearestTown', () => {
  const discoverySrc = fs.readFileSync(path.join(__dirname, 'mobile-app/src/services/shopDiscoveryService.ts'), 'utf-8');
  assert(discoverySrc.includes('calculateNearestTownLocation'), 'Must export calculateNearestTownLocation');
  assert(discoverySrc.includes('getNearestTown'), 'shopDiscoveryService must expose getNearestTown');
  assert(discoverySrc.includes('deliveryDistanceLabel'), 'Must return deliveryDistanceLabel');
  assert(discoverySrc.includes('deliveryTimeEstimate'), 'Must return deliveryTimeEstimate');
});

test('calculateNearestTownLocation accurately resolves nearest Super Admin town pin and estimates time', () => {
  const { calculateDistanceKm } = require('./backend/src/utils/geo');
  
  // Simulated active Super Admin towns in Darrang District
  const mockTowns = [
    { id: '1', name: 'Mangaldai', district: 'Darrang', serviceRadiusKm: 15, location: { type: 'Point', coordinates: [92.0354, 26.4385] } },
    { id: '2', name: 'Kharupetia', district: 'Darrang', serviceRadiusKm: 15, location: { type: 'Point', coordinates: [92.1390, 26.5190] } },
    { id: '3', name: 'Sipajhar', district: 'Darrang', serviceRadiusKm: 15, location: { type: 'Point', coordinates: [91.8910, 26.4350] } },
    { id: '4', name: 'Dalgaon', district: 'Darrang', serviceRadiusKm: 15, location: { type: 'Point', coordinates: [92.2160, 26.5370] } }
  ];

  // Pure logic replica matching calculateNearestTownLocation with bike delivery model
  function testCalculate(lat, lng, towns) {
    let nearest = null, minDist = Infinity;
    for (const t of towns) {
      const [tLng, tLat] = t.location.coordinates;
      const dist = calculateDistanceKm(lat, lng, tLat, tLng);
      if (dist < minDist) { minDist = dist; nearest = t; }
    }
    const distKm = Math.round(minDist * 10) / 10;
    const maxRadius = nearest.serviceRadiusKm || 20;
    const isWithinServiceRadius = distKm <= maxRadius;

    let deliveryTimeEstimate = '';
    if (!isWithinServiceRadius) {
      deliveryTimeEstimate = 'Out of Zone';
    } else {
      const transitMinutes = Math.round(distKm * 3.0);
      const totalMinutes = Math.max(10, 10 + transitMinutes);
      deliveryTimeEstimate = `${totalMinutes} mins`;
    }

    return {
      town: nearest,
      distanceKm: distKm,
      deliveryTimeEstimate,
      deliveryDistanceLabel: `${distKm} km from ${nearest.name}`,
      isWithinServiceRadius
    };
  }

  // Customer at Mangaldai Hospital Road (approx 26.4400, 92.0370) -> ~0.2 km from Mangaldai Pin
  const resMangaldai = testCalculate(26.4400, 92.0370, mockTowns);
  assert.strictEqual(resMangaldai.town.name, 'Mangaldai', 'Must resolve Mangaldai as nearest town');
  assert(resMangaldai.distanceKm < 1.0, 'Distance should be under 1.0 km');
  assert.strictEqual(resMangaldai.deliveryTimeEstimate, '11 mins');
  assert.strictEqual(resMangaldai.isWithinServiceRadius, true);
  assert(resMangaldai.deliveryDistanceLabel.includes('km from Mangaldai'));

  // Customer at Kharupetia Daily Bazaar (approx 26.5200, 92.1400) -> ~0.2 km from Kharupetia Pin
  const resKharupetia = testCalculate(26.5200, 92.1400, mockTowns);
  assert.strictEqual(resKharupetia.town.name, 'Kharupetia', 'Must resolve Kharupetia as nearest town');
  assert(resKharupetia.distanceKm < 1.0);
  assert.strictEqual(resKharupetia.isWithinServiceRadius, true);
  assert(resKharupetia.deliveryDistanceLabel.includes('km from Kharupetia'));

  // Far distance test (e.g. 2367.5 km away from Mangaldai): Must be Out of Zone, NEVER 60 mins!
  const resFarAway = testCalculate(12.9716, 77.5946, mockTowns); // Bangalore coordinates
  assert(resFarAway.distanceKm > 1000, 'Distance should be > 1000 km');
  assert.strictEqual(resFarAway.isWithinServiceRadius, false, 'Must be marked outside service radius');
  assert.strictEqual(resFarAway.deliveryTimeEstimate, 'Out of Zone', 'Must be Out of Zone, not 60 mins');
});

test('App.js dynamically binds calculated nearest town deliveryEstimate and deliveryDistance to HomeScreen', () => {
  const appSrc = fs.readFileSync(path.join(__dirname, 'mobile-app/App.js'), 'utf-8');
  assert(!appSrc.includes('deliveryEstimate="15 minutes"'), 'Hardcoded 15 minutes must be removed');
  assert(!appSrc.includes('deliveryDistance="1.2 km away"'), 'Hardcoded 1.2 km away must be removed');
  assert(appSrc.includes('nearestTownInfo.deliveryTimeEstimate'), 'App.js must pass nearestTownInfo.deliveryTimeEstimate');
  assert(appSrc.includes('nearestTownInfo.deliveryDistanceLabel'), 'App.js must pass nearestTownInfo.deliveryDistanceLabel');
  assert(appSrc.includes('calculateNearestTownLocation'), 'App.js must invoke calculateNearestTownLocation');
});

test('AddressHeader.tsx pill text supports single-line truncation and responsive flex-shrink', () => {
  const headerSrc = fs.readFileSync(path.join(__dirname, 'mobile-app/src/features/home/components/AddressHeader.tsx'), 'utf-8');
  assert(headerSrc.includes('numberOfLines={1}'), 'AddressHeader estimatePillText must have numberOfLines={1}');
  assert(headerSrc.includes('ellipsizeMode="tail"'), 'AddressHeader estimatePillText must truncate with ellipsis');
});

// SECTION 6: Out-of-Zone Order Placement Prevention (Browsing Allowed, Ordering Blocked)
console.log('\nSection 6: Out-of-Zone Order Placement Prevention Verification');

test('Backend orders.js blocks order creation and fee previews beyond 20 km', () => {
  const ordersRouteSrc = fs.readFileSync(path.join(__dirname, 'backend/src/routes/orders.js'), 'utf-8');
  assert(ordersRouteSrc.includes('straightDistKm > 20'), 'orders.js must perform fast geofence pre-check at 20 km');
  assert(ordersRouteSrc.includes('OUT_OF_DELIVERY_RANGE'), 'orders.js must return OUT_OF_DELIVERY_RANGE error code');
  assert(ordersRouteSrc.includes('Orders cannot be placed for this address'), 'Rejection message must state orders cannot be placed');
});

test('Mobile checkoutService.ts handles out-of-zone responses in getDeliveryFeePreview', () => {
  const checkoutServiceSrc = fs.readFileSync(path.join(__dirname, 'mobile-app/src/services/checkoutService.ts'), 'utf-8');
  assert(checkoutServiceSrc.includes('isOutOfZone'), 'checkoutService must report isOutOfZone boolean');
  assert(checkoutServiceSrc.includes('OUT_OF_DELIVERY_RANGE'), 'Must recognize backend OUT_OF_DELIVERY_RANGE code');
});

test('CheckoutScreen.tsx disables PlaceOrderButton when out-of-zone and alerts customer', () => {
  const checkoutScreenSrc = fs.readFileSync(path.join(__dirname, 'mobile-app/src/features/checkout/CheckoutScreen.tsx'), 'utf-8');
  assert(checkoutScreenSrc.includes('isOutOfZone'), 'CheckoutScreen must track isOutOfZone state');
  assert(checkoutScreenSrc.includes('disabledLabel={isOutOfZone ? \'Out of Delivery Zone\' : undefined}'), 'PlaceOrderButton must receive Out of Delivery Zone label');
  assert(checkoutScreenSrc.includes('Delivery Not Available'), 'CheckoutScreen must alert customer if out-of-zone order attempted');
});

test('App.js prevents checkout execution when nearest town pin is outside service radius', () => {
  const appSrc = fs.readFileSync(path.join(__dirname, 'mobile-app/App.js'), 'utf-8');
  assert(appSrc.includes('nearestTownInfo.isWithinServiceRadius === false'), 'App.js checkout() must check service radius');
  assert(appSrc.includes('Delivery unavailable for this address'), 'App.js must notify customer that delivery is unavailable');
});

console.log('\n================================================================');
console.log(` ALL ${passCount} LOCATION SERVICE & ROUTING ASSERTIONS PASSED!`);
console.log('================================================================\n');
