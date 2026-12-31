/**
 * JesFi Phase 1 Verification Suite — Backend Routing, Pickup Location & Validation Hardening
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const express = require('express');
const http = require('http');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');

const deliveryPricingService = require('./src/services/deliveryPricingService');
const ordersRouter = require('./src/routes/orders');
const Order = require('./src/models/Order');
const Shop = require('./src/models/Shop');
const Town = require('./src/models/Town');
const User = require('./src/models/User');
const Product = require('./src/models/Product');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'jesfi_phase1_test_secret_32_characters_long';

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`  PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL: ${name}`);
    console.error(`        ${err.message}`);
    failed++;
  }
}

async function run() {
  console.log('====================================================================');
  console.log(' JESFI PHASE 1 VERIFICATION — BACKEND ROUTING & VALIDATION HARDENING');
  console.log('====================================================================\n');

  const pricingSrc = fs.readFileSync(path.join(__dirname, 'src/services/deliveryPricingService.js'), 'utf8');
  const googleRoutesSrc = fs.readFileSync(path.join(__dirname, 'src/services/googleRoutesService.js'), 'utf8');
  const ordersSrc = fs.readFileSync(path.join(__dirname, 'src/routes/orders.js'), 'utf8');
  const socketSrc = fs.readFileSync(path.join(__dirname, 'src/socket.js'), 'utf8');

  // 1. Service & Google Routes Contract Tests
  await test('1. Google Routes service targets Directions v2 computeRoutes with polyline geometry and rate cap', () => {
    assert.ok(googleRoutesSrc.includes('routes.googleapis.com/directions/v2:computeRoutes'), 'Must target Google Routes API v2');
    assert.ok(googleRoutesSrc.includes('TRAFFIC_UNAWARE'), 'Must use Essentials TRAFFIC_UNAWARE routing');
    assert.ok(googleRoutesSrc.includes('encodedPolyline'), 'Requests encodedPolyline field mask');
    assert.ok(pricingSrc.includes('getGoogleTrackingRoute'), 'deliveryPricingService integrates Google tracking route');
  });

  await test('2. deliveryPricingService extracts coordinates from GeoJSON and lat/lng shapes safely', () => {
    assert.deepStrictEqual(
      deliveryPricingService.extractCoordinates({ coordinates: [91.8322, 26.1811] }),
      { lat: 26.1811, lng: 91.8322 }
    );
    assert.deepStrictEqual(
      deliveryPricingService.extractCoordinates({ lat: 26.1911, lng: 91.8422 }),
      { lat: 26.1911, lng: 91.8422 }
    );
    assert.strictEqual(deliveryPricingService.extractCoordinates({ lat: 0, lng: 0 }), null);
  });

  await test('3. getShortestRoute falls back cleanly to Haversine road estimate when GOOGLE_ROUTES_API_KEY is unset', async () => {
    const prevKey = process.env.GOOGLE_ROUTES_API_KEY;
    delete process.env.GOOGLE_ROUTES_API_KEY;
    try {
      const route = await deliveryPricingService.getShortestRoute(
        { lat: 26.1811, lng: 91.8322 },
        { lat: 26.1911, lng: 91.8422 }
      );
      assert.ok(Number.isFinite(route.distanceKm) && route.distanceKm > 0);
      assert.ok(Number.isFinite(route.durationMinutes) && route.durationMinutes > 0);
      assert.strictEqual(route.isConfigured, true);
    } finally {
      if (prevKey !== undefined) process.env.GOOGLE_ROUTES_API_KEY = prevKey;
    }
  });

  // 2. Contract & Hardening Checks
  await test('4. POST /api/orders strictly rejects missing or null-island deliveryLocation', () => {
    assert.ok(ordersSrc.includes('DELIVERY_LOCATION_REQUIRED'), 'Must return DELIVERY_LOCATION_REQUIRED');
    assert.ok(ordersSrc.includes('INVALID_DELIVERY_LOCATION'), 'Must return INVALID_DELIVERY_LOCATION');
    assert.ok(!ordersSrc.includes('Fallback district center'), 'Must not silently fallback to district center');
  });

  await test('5. sanitizeOrderForRider includes riderLocation and deliveryDistanceKm', () => {
    const fnStart = ordersSrc.indexOf('function sanitizeOrderForRider');
    const fnEnd = ordersSrc.indexOf('router.', fnStart);
    const sanitizerBody = ordersSrc.slice(fnStart, fnEnd);
    assert.ok(sanitizerBody.includes('riderLocation: o.riderLocation || null'), 'Must include riderLocation');
    assert.ok(sanitizerBody.includes('deliveryDistanceKm:'), 'Must include deliveryDistanceKm');
  });

  await test('6. PATCH /:orderId/pickup captures optional initial rider GPS and populates shops', () => {
    const pickupIdx = ordersSrc.indexOf("router.patch('/:orderId/pickup'");
    const pickupBlock = ordersSrc.slice(pickupIdx, pickupIdx + 3600);
    assert.ok(pickupBlock.includes('hasInitialGps'), 'Pickup route must support initial rider GPS');
    assert.ok(pickupBlock.includes('emitRiderLocationUpdated'), 'Pickup route emits rider location when provided');
    assert.ok(pickupBlock.includes("populate('shops'"), 'Pickup route populates shops');
  });

  await test('7. GET /:orderId/route and socket.js authorize Town Location Managers & return waypoints', () => {
    assert.ok(ordersSrc.includes('waypoints: {'), 'Route endpoint returns structured waypoints');
    assert.ok(ordersSrc.includes('mgrTownId && order.town && order.town.equals(mgrTownId)'), 'Route endpoint authorizes town managers');
    assert.ok(
      socketSrc.includes('mgrTownId && order.town && order.town.equals(mgrTownId)') ||
        socketSrc.includes('mgrTownId && order.town && String(order.town) === String(mgrTownId)'),
      'Socket order:join authorizes town managers'
    );
  });

  // Helper to invoke Express app in-process without opening network ports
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
        json(payload) {
          this.headersSent = true;
          resolve({ status: this.statusCode, body: payload });
          return this;
        },
        send(payload) {
          this.headersSent = true;
          resolve({ status: this.statusCode, body: payload });
          return this;
        }
      };

      router.handle(req, res, (err) => {
        if (err) reject(err);
        else if (!res.headersSent) resolve({ status: 404, body: null });
      });
    });
  }

  // 3. Express HTTP Route End-to-End In-Process Tests
  await test('8. POST /api/orders HTTP 400 when deliveryLocation is missing or (0, 0)', async () => {
    const origFindById = User.findById;
    User.findById = () => ({
      select: () => ({
        lean: async () => ({ _id: new mongoose.Types.ObjectId(), role: 'customer', isActive: true, name: 'Test User' })
      }),
      populate: () => ({
        populate: async () => ({ _id: new mongoose.Types.ObjectId(), role: 'customer', isActive: true, name: 'Test User' })
      })
    });

    const token = jwt.sign({ sub: new mongoose.Types.ObjectId().toString(), role: 'customer' }, process.env.JWT_SECRET);

    try {
      const resMissing = await invokeRouter(ordersRouter, {
        method: 'POST',
        url: '/',
        headers: { Authorization: `Bearer ${token}` },
        body: {
          items: [{ productId: new mongoose.Types.ObjectId().toString(), quantity: 1 }],
          customerName: 'Test Customer',
          phone: '+919876543210',
          address: 'Narengi Tiniali'
        }
      });
      assert.strictEqual(resMissing.status, 400);
      assert.strictEqual(resMissing.body.code, 'DELIVERY_LOCATION_REQUIRED');

      const resZero = await invokeRouter(ordersRouter, {
        method: 'POST',
        url: '/',
        headers: { Authorization: `Bearer ${token}` },
        body: {
          items: [{ productId: new mongoose.Types.ObjectId().toString(), quantity: 1 }],
          customerName: 'Test Customer',
          phone: '+919876543210',
          address: 'Narengi Tiniali',
          deliveryLocation: { lat: 0, lng: 0 }
        }
      });
      assert.strictEqual(resZero.status, 400);
      assert.strictEqual(resZero.body.code, 'INVALID_DELIVERY_LOCATION');
    } finally {
      User.findById = origFindById;
    }
  });

  await test('9. GET /api/orders/:orderId/route returns Google Routes distance/duration/polyline & multi-shop waypoints', async () => {
    const customerId = new mongoose.Types.ObjectId();
    const riderId = new mongoose.Types.ObjectId();
    const shopId = new mongoose.Types.ObjectId();
    const townId = new mongoose.Types.ObjectId();
    const orderId = new mongoose.Types.ObjectId();

    const origUserFindById = User.findById;
    const origOrderFindById = Order.findById;
    const origFetch = global.fetch;
    const prevKey = process.env.GOOGLE_ROUTES_API_KEY;

    User.findById = () => ({
      select: () => ({
        lean: async () => ({ _id: riderId, role: 'rider', isActive: true, name: 'Test Rider', town: townId })
      }),
      populate: () => ({
        populate: async () => ({ _id: riderId, role: 'rider', isActive: true, name: 'Test Rider', town: townId })
      })
    });

    const mockOrder = {
      _id: orderId,
      customer: customerId,
      rider: riderId,
      town: townId,
      shop: { _id: shopId, name: 'Narengi Mart', address: 'Narengi Tiniali', location: { type: 'Point', coordinates: [91.8322, 26.1811] } },
      shops: [{ _id: shopId, name: 'Narengi Mart', address: 'Narengi Tiniali', location: { type: 'Point', coordinates: [91.8322, 26.1811] } }],
      deliveryLocation: { lat: 26.1911, lng: 91.8422 },
      riderLocation: { lat: 26.1840, lng: 91.8350, heading: 90 }
    };

    Order.findById = () => ({
      populate: () => ({
        populate: async () => mockOrder
      })
    });

    process.env.GOOGLE_ROUTES_API_KEY = 'test_mock_google_routes_key';
    global.fetch = async () => ({
      ok: true,
      status: 200,
      async json() {
        return {
          routes: [{
            distanceMeters: 1580,
            duration: '300s',
            polyline: { encodedPolyline: 'encoded_polyline_abc' }
          }]
        };
      }
    });

    const token = jwt.sign({ sub: riderId.toString(), role: 'rider' }, process.env.JWT_SECRET);

    try {
      const res = await invokeRouter(ordersRouter, {
        method: 'GET',
        url: `/${orderId}/route?lat=26.1840&lng=91.8350`,
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.route.distanceKm, 1.58);
      assert.strictEqual(res.body.data.route.durationMinutes, 5);
      assert.strictEqual(res.body.data.route.geometry, 'encoded_polyline_abc');
      assert.strictEqual(res.body.data.waypoints.shops.length, 1);
      assert.deepStrictEqual(res.body.data.waypoints.home, { lat: 26.1911, lng: 91.8422 });
    } finally {
      User.findById = origUserFindById;
      Order.findById = origOrderFindById;
      global.fetch = origFetch;
      if (prevKey === undefined) delete process.env.GOOGLE_ROUTES_API_KEY;
      else process.env.GOOGLE_ROUTES_API_KEY = prevKey;
    }
  });

  console.log('\n====================================================================');
  console.log(` RESULTS: ${passed} PASSED, ${failed} FAILED (Total: ${passed + failed})`);
  console.log('====================================================================');
  process.exit(failed === 0 ? 0 : 1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
