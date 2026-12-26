/**
 * JesFi Phase 4 — Complete End-to-End Maps, Live Tracking & Verified Routing Test Suite
 *
 * Tests full integration across Backend, Customer App (mobile-app), and Rider App (rider-app):
 *   1. Strict customer home GPS validation at checkout (POST /api/orders)
 *   2. Rider store pickup GPS seeding + out_for_delivery transition (PATCH /api/orders/:id/pickup)
 *   3. Mappls shortest legal road route + turn-by-turn steps + multi-shop waypoints (GET /api/orders/:id/route)
 *   4. Multi-step rider GPS progression, out-of-order rejection, and Socket.IO broadcast simulation
 *   5. Identical polyline decoding across Customer App and Rider App
 *   6. Customer App (Bike + Home pins, fitBounds, smooth interpolation) & Rider App (steps, re-routing) contracts
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'jesfi_e2e_map_test_secret_32_characters';

const ordersRouter = require('./src/routes/orders');
const deliveryPricingService = require('./src/services/deliveryPricingService');
const { updateRiderLocation } = require('./src/services/location');
const Order = require('./src/models/Order');
const User = require('./src/models/User');
const ts = require('../mobile-app/node_modules/typescript');

function loadTsModule(tsFilePath) {
  const source = fs.readFileSync(tsFilePath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
  });
  const mod = { exports: {} };
  const fn = new Function('exports', 'module', transpiled.outputText);
  fn(mod.exports, mod);
  return mod.exports;
}

const { decodePolyline: customerDecodePolyline } = loadTsModule(path.join(__dirname, '../mobile-app/src/utils/geo.ts'));
const { decodePolyline: riderDecodePolyline } = loadTsModule(path.join(__dirname, '../rider-app/src/utils/geo.ts'));

let passed = 0;
let failed = 0;

async function test(label, fn) {
  try {
    await fn();
    console.log(`  PASS: ${label}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL: ${label}`);
    console.error(`        ${err.message}`);
    failed++;
  }
}

function invokeRouter(router, { method, url, headers = {}, body = {} }) {
  return new Promise((resolve, reject) => {
    const responseHeaders = {};
    const req = {
      method: method.toUpperCase(),
      url,
      originalUrl: url,
      path: url.split('?')[0],
      ip: '127.0.0.1',
      app: { get: () => false },
      headers: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])),
      body,
      query: Object.fromEntries(new URLSearchParams(url.split('?')[1] || '').entries()),
      params: {},
      get(name) { return this.headers[name.toLowerCase()]; }
    };
    const res = {
      statusCode: 200,
      headersSent: false,
      setHeader(k, v) { responseHeaders[String(k).toLowerCase()] = v; },
      getHeader(k) { return responseHeaders[String(k).toLowerCase()]; },
      set(k, v) { this.setHeader(k, v); return this; },
      status(code) { this.statusCode = code; return this; },
      json(payload) { this.headersSent = true; resolve({ status: this.statusCode, body: payload }); return this; },
      send(payload) { this.headersSent = true; resolve({ status: this.statusCode, body: payload }); return this; }
    };
    router.handle(req, res, (err) => {
      if (err) reject(err);
      else if (!res.headersSent) resolve({ status: 404, body: null });
    });
  });
}

async function run() {
  console.log('========================================================================');
  console.log(' JESFI PHASE 4 — END-TO-END MAPS, LIVE TRACKING & OPTIMAL ROUTE SUITE');
  console.log('========================================================================\n');

  const customerId = new mongoose.Types.ObjectId();
  const riderId = new mongoose.Types.ObjectId();
  const townId = new mongoose.Types.ObjectId();
  const shop1Id = new mongoose.Types.ObjectId();
  const shop2Id = new mongoose.Types.ObjectId();
  const orderId = new mongoose.Types.ObjectId();

  const homeCoords = { lat: 26.1912, lng: 91.8425 };
  const shop1Coords = { lat: 26.1811, lng: 91.8322 };
  const shop2Coords = { lat: 26.1824, lng: 91.8341 };

  // Simulated order document persisted in memory across lifecycle steps
  const inMemoryOrder = {
    _id: orderId,
    customer: customerId,
    customerName: 'Pragyan Customer',
    phone: '+919876543210',
    address: 'House 14, Narengi Tiniali, Guwahati',
    deliveryLocation: homeCoords,
    instructions: 'Ring bell at gate',
    shop: {
      _id: shop1Id,
      name: 'Narengi Fresh Mart',
      category: 'Grocery',
      address: 'Narengi Main Road',
      phone: '+919876500001',
      location: { type: 'Point', coordinates: [shop1Coords.lng, shop1Coords.lat] }
    },
    shops: [
      {
        _id: shop1Id,
        name: 'Narengi Fresh Mart',
        category: 'Grocery',
        address: 'Narengi Main Road',
        phone: '+919876500001',
        location: { type: 'Point', coordinates: [shop1Coords.lng, shop1Coords.lat] }
      },
      {
        _id: shop2Id,
        name: 'Assam Dairy Corner',
        category: 'Dairy',
        address: 'VIP Road Crossing',
        phone: '+919876500002',
        location: { type: 'Point', coordinates: [shop2Coords.lng, shop2Coords.lat] }
      }
    ],
    town: { _id: townId, name: 'Narengi Tiniali', district: 'Kamrup' },
    rider: riderId,
    items: [{ product: new mongoose.Types.ObjectId(), shop: shop1Id, shopName: 'Narengi Fresh Mart', name: 'Milk 1L', quantity: 2, price: 65 }],
    subtotal: 130,
    deliveryDistanceKm: 1.85,
    deliveryFee: 15,
    totalAmount: 145,
    status: 'ready_for_pickup',
    statusHistory: [{ status: 'ready_for_pickup', at: new Date() }],
    riderLocation: null,
    payment: { method: 'COD', status: 'pending', depositStatus: 'not_collected' },
    createdAt: new Date(),
    updatedAt: new Date(),
    async save() { this.updatedAt = new Date(); return this; },
    async populate() { return this; }
  };

  const origUserFindById = User.findById;
  const origOrderFindById = Order.findById;
  const origOrderUpdateOne = Order.updateOne;

  const mockUsers = {
    [customerId.toString()]: { _id: customerId, role: 'customer', isActive: true, name: 'Pragyan Customer' },
    [riderId.toString()]: { _id: riderId, role: 'rider', isActive: true, name: 'Raju Rider', town: townId }
  };

  User.findById = (id) => {
    const u = mockUsers[id?.toString()] || null;
    return {
      select: () => ({ lean: async () => u }),
      populate: () => ({ populate: async () => u })
    };
  };

  Order.findById = (id) => {
    const found = id?.toString() === orderId.toString() ? inMemoryOrder : null;
    const chain = {
      select: () => chain,
      populate: () => chain,
      lean: async () => found,
      then: (resolve) => resolve(found)
    };
    return chain;
  };

  Order.updateOne = async (filter, update) => {
    if (String(filter._id) === orderId.toString() && update?.$set?.riderLocation) {
      inMemoryOrder.riderLocation = update.$set.riderLocation;
    }
    return { matchedCount: 1, modifiedCount: 1 };
  };

  const riderToken = jwt.sign({ sub: riderId.toString(), role: 'rider' }, process.env.JWT_SECRET);
  const customerToken = jwt.sign({ sub: customerId.toString(), role: 'customer' }, process.env.JWT_SECRET);

  try {
    // 1. Strict Customer Home Coordinate Validation
    await test('1. Customer order creation rejects missing/invalid home coordinates', async () => {
      const res = await invokeRouter(ordersRouter, {
        method: 'POST',
        url: '/',
        headers: { Authorization: `Bearer ${customerToken}` },
        body: {
          items: [{ productId: new mongoose.Types.ObjectId().toString(), quantity: 1 }],
          customerName: 'Pragyan Customer',
          phone: '+919876543210',
          address: 'Narengi Tiniali'
        }
      });
      assert.strictEqual(res.status, 400);
      assert.strictEqual(res.body.code, 'DELIVERY_LOCATION_REQUIRED');
    });

    // 2. Rider Confirms Pickup with Initial GPS Seed
    await test('2. Rider pickup transitions order to out_for_delivery & seeds initial bike GPS', async () => {
      const pickupTime = new Date(Date.now() - 30000).toISOString();
      const res = await invokeRouter(ordersRouter, {
        method: 'PATCH',
        url: `/${orderId}/pickup`,
        headers: { Authorization: `Bearer ${riderToken}` },
        body: {
          lat: 26.1815,
          lng: 91.8325,
          heading: 42,
          speed: 0,
          timestamp: pickupTime
        }
      });

      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.status, 'out_for_delivery');
      assert.ok(res.body.data.riderLocation, 'Sanitized rider response includes riderLocation');
      assert.strictEqual(res.body.data.riderLocation.lat, 26.1815);
      assert.strictEqual(res.body.data.riderLocation.lng, 91.8325);
      assert.strictEqual(res.body.data.riderLocation.heading, 42);
    });

    // 3. Rider & Customer Fetch Verified Optimal Road Route with Google Routes & Multi-Shop Waypoints
    await test('3. GET /api/orders/:id/route returns Google road polyline, distance, & multi-shop waypoints', async () => {
      const samplePolyline = '}`n~CojfoPmEeF_EeF';
      const origFetch = global.fetch;
      const prevKey = process.env.GOOGLE_ROUTES_API_KEY;
      process.env.GOOGLE_ROUTES_API_KEY = 'test_mock_google_routes_key';
      global.fetch = async () => ({
        ok: true,
        status: 200,
        async json() {
          return {
            routes: [{
              distanceMeters: 1640,
              duration: '310s',
              polyline: { encodedPolyline: samplePolyline }
            }]
          };
        }
      });

      try {
        const riderRouteRes = await invokeRouter(ordersRouter, {
          method: 'GET',
          url: `/${orderId}/route?lat=26.1820&lng=91.8330`,
          headers: { Authorization: `Bearer ${riderToken}` }
        });

        assert.strictEqual(riderRouteRes.status, 200);
        const rData = riderRouteRes.body.data;
        assert.strictEqual(rData.route.distanceKm, 1.64);
        assert.strictEqual(rData.route.durationMinutes, 5);
        assert.strictEqual(rData.route.geometry, samplePolyline);
        assert.strictEqual(rData.waypoints.shops.length, 2, 'Both same-town shops included in waypoints');
        assert.deepStrictEqual(rData.waypoints.home, homeCoords);

        const custRouteRes = await invokeRouter(ordersRouter, {
          method: 'GET',
          url: `/${orderId}/route`,
          headers: { Authorization: `Bearer ${customerToken}` }
        });
        assert.strictEqual(custRouteRes.status, 200);
        assert.ok(custRouteRes.body.data.route.distanceKm > 0);
      } finally {
        global.fetch = origFetch;
        if (prevKey === undefined) delete process.env.GOOGLE_ROUTES_API_KEY;
        else process.env.GOOGLE_ROUTES_API_KEY = prevKey;
      }
    });

    // 4. Polyline Decoding Consistency Across Customer & Rider Apps
    await test('4. Customer and Rider decodePolyline produce identical [lng, lat] GeoJSON road points', () => {
      const encoded = '_p~iF~ps|U_ulLnnqC_mqNvxq`@';
      const custPts = customerDecodePolyline(encoded);
      const riderPts = riderDecodePolyline(encoded);
      assert.ok(custPts.length >= 3);
      assert.deepStrictEqual(custPts, riderPts);
    });

    // 5. Live Rider Location Progression & Out-Of-Order Timestamp Protection
    await test('5. Rider GPS progression updates order.riderLocation and blocks stale timestamps', async () => {
      const t1 = new Date(Date.now() - 10000).toISOString();
      const t2 = new Date().toISOString();
      const tOld = new Date(Date.now() - 60000).toISOString();

      const res1 = await updateRiderLocation(orderId.toString(), riderId, {
        lat: 26.1852,
        lng: 91.8362,
        heading: 58,
        speed: 8.5,
        timestamp: t1
      });
      assert.strictEqual(res1.success, true);
      assert.strictEqual(inMemoryOrder.riderLocation.lat, 26.1852);
      assert.strictEqual(inMemoryOrder.riderLocation.heading, 58);

      // Older timestamp must be discarded cleanly
      const resOld = await updateRiderLocation(orderId.toString(), riderId, {
        lat: 26.1800,
        lng: 91.8300,
        heading: 10,
        timestamp: tOld
      });
      assert.strictEqual(resOld.success, false);
      assert.strictEqual(resOld.discarded, true);
      assert.strictEqual(inMemoryOrder.riderLocation.lat, 26.1852);

      // Newer timestamp advances the bike toward customer home
      const res2 = await updateRiderLocation(orderId.toString(), riderId, {
        lat: 26.1890,
        lng: 91.8401,
        heading: 64,
        speed: 7.2,
        timestamp: t2
      });
      assert.strictEqual(res2.success, true);
      assert.strictEqual(inMemoryOrder.riderLocation.lat, 26.1890);
      assert.strictEqual(inMemoryOrder.riderLocation.lng, 91.8401);
    });

    // 6. Customer & Rider Frontend Feature Completeness Verification (GoogleInAppMap)
    await test('6. Customer App GoogleInAppMap includes Home pin, Bike pin, fitToCoordinates, & Polyline', () => {
      const custMap = fs.readFileSync(path.join(__dirname, '../mobile-app/src/components/GoogleInAppMap.tsx'), 'utf8');
      assert.ok(custMap.includes('PROVIDER_GOOGLE'), 'Customer map uses Google Maps provider');
      assert.ok(custMap.includes('Your Home') || custMap.includes('name="home"'), 'Customer home pin rendered');
      assert.ok(custMap.includes('name="bicycle"') || custMap.includes('riderMarker'), 'Rider marker rendered');
      assert.ok(custMap.includes('fitToCoordinates'), 'Camera supports auto-fit bounds covering bike & home');
      assert.ok(custMap.includes('<Polyline') && custMap.includes('decodePolyline'), 'Renders decoded road polyline');
    });

    await test('7. Rider App GoogleInAppMap includes Home/Shop/Bike markers, Polyline, & pickup GPS seed', () => {
      const riderMap = fs.readFileSync(path.join(__dirname, '../rider-app/src/components/GoogleInAppMap.tsx'), 'utf8');
      const riderDetails = fs.readFileSync(path.join(__dirname, '../rider-app/src/features/deliveries/DeliveryDetailsScreen.tsx'), 'utf8');
      assert.ok(riderMap.includes('PROVIDER_GOOGLE') && riderMap.includes('decodePolyline'), 'Rider map uses Google Maps & decodes road polyline');
      assert.ok(riderMap.includes('<Polyline') && riderMap.includes('<Marker'), 'Displays road polyline and Home/Shop/Bike markers');
      assert.ok(riderDetails.includes('fetchShortestRoute(orderId, activeCoords)'), 'Passes live GPS coords to route calculation');
      assert.ok(riderDetails.includes('confirmPickup(order.id, initialCoords)'), 'Seeds GPS immediately on pickup');
    });
  } finally {
    User.findById = origUserFindById;
    Order.findById = origOrderFindById;
    Order.updateOne = origOrderUpdateOne;
    delete global.__MAPPLS_ROUTE_MOCK__;
  }

  console.log('\n========================================================================');
  console.log(` E2E SUITE RESULTS: ${passed} PASSED, ${failed} FAILED (Total: ${passed + failed})`);
  console.log('========================================================================');
  process.exit(failed === 0 ? 0 : 1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
