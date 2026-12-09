/* eslint-disable no-console */
const path = require('path');
const http = require('http');
const crypto = require('crypto');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

// ── Safety Guard: NEVER run against production or live Razorpay keys ──
if (process.env.NODE_ENV === 'production') {
  console.error('[ABORT] Refusing to run concurrency stress test when NODE_ENV=production.');
  process.exit(1);
}
if ((process.env.RAZORPAY_KEY_ID || '').trim().startsWith('rzp_live_')) {
  console.error('[ABORT] Refusing to run concurrency stress test with a live Razorpay key (rzp_live_*).');
  process.exit(1);
}
if (!process.env.MONGODB_URI || !process.env.JWT_SECRET) {
  console.error('[ABORT] MONGODB_URI and JWT_SECRET must be configured in backend/.env.');
  process.exit(1);
}

// Enable Mappls mock hook in deliveryPricingService without hitting external APIs
process.env.NODE_ENV = 'test';

const express = require('express');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');

const User = require('../src/models/User');
const Town = require('../src/models/Town');
const Shop = require('../src/models/Shop');
const Product = require('../src/models/Product');
const Order = require('../src/models/Order');
const PaymentAttempt = require('../src/models/PaymentAttempt');
const WebhookEvent = require('../src/models/WebhookEvent');

const ordersRouter = require('../src/routes/orders');
const { verifyCheckoutPayment } = require('../src/services/orderPaymentService');
const { processRazorpayWebhook } = require('../src/services/razorpayWebhookProcessor');
const { getRoadDistanceKm } = require('../src/services/deliveryPricingService');

function assert(condition, message) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

async function main() {
  const runTag = `conc_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const results = [];

  let server = null;
  let createdIds = {
    userId: null,
    managerId: null,
    townId: null,
    shopId: null,
    productId: null,
    orderIds: [],
    eventIds: []
  };

  // Mock Mappls route calculation for deterministic, offline-safe order placement
  let mapplsCallCount = 0;
  global.__MAPPLS_ROUTE_MOCK__ = async () => {
    mapplsCallCount += 1;
    await new Promise((r) => setTimeout(r, 40));
    return {
      distanceMeters: 2400,
      durationSeconds: 420,
      geometry: 'mock_polyline_abc',
      steps: []
    };
  };

  try {
    await mongoose.connect(process.env.MONGODB_URI, {
      maxPoolSize: 30,
      serverSelectionTimeoutMS: 8000,
      socketTimeoutMS: 45000,
      family: 4
    });

    // Ensure partial unique index on { customer, idempotencyKey } is built
    await Order.createIndexes();

    // Seed isolated synthetic fixtures
    const customer = await User.create({
      name: `Test Customer ${runTag}`,
      email: `${runTag}@jesfi.test`,
      phone: `9${String(Date.now()).slice(-9)}`,
      passwordHash: '$2a$10$dummyhashfortestingonly1234567890123456789012',
      role: 'customer',
      isActive: true,
      coins: 0
    });
    createdIds.userId = customer._id;

    const managerUser = await User.create({
      name: `Test Manager ${runTag}`,
      email: `mgr_${runTag}@jesfi.test`,
      phone: '9999999999',
      passwordHash: '$2a$10$dummyhashfortestingonly1234567890123456789012',
      role: 'shop_manager',
      isActive: true
    });
    createdIds.managerId = managerUser._id;

    const town = await Town.create({
      name: `TestTown_${runTag}`,
      district: 'Darrang',
      location: { type: 'Point', coordinates: [92.03, 26.44] },
      serviceRadiusKm: 20,
      isActive: true
    });
    createdIds.townId = town._id;

    const shop = await Shop.create({
      name: `TestShop_${runTag}`,
      town: town._id,
      category: 'Grocery',
      address: 'Test Market Road',
      location: { type: 'Point', coordinates: [92.03, 26.44] },
      phone: '9999999999',
      manager: managerUser._id,
      commissionRate: 10,
      isActive: true,
      isAcceptingOrders: true
    });
    createdIds.shopId = shop._id;

    const product = await Product.create({
      shop: shop._id,
      town: town._id,
      name: `TestProduct_${runTag}`,
      category: 'Grocery',
      retailPrice: 100,
      wholesalePrice: 80,
      price: 100,
      costPrice: 80,
      stock: 10,
      isAvailable: true
    });
    createdIds.productId = product._id;

    const token = jwt.sign(
      { sub: customer._id.toString(), role: 'customer' },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );

    const app = express();
    app.use(express.json());
    app.use('/api/orders', ordersRouter);

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;

    const placeOrderReq = async (idempotencyKey, qty = 1) => {
      const res = await fetch(`${baseUrl}/api/orders`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'Idempotency-Key': idempotencyKey
        },
        body: JSON.stringify({
          shopId: shop._id.toString(),
          items: [{ productId: product._id.toString(), quantity: qty }],
          customerName: customer.name,
          phone: customer.phone,
          address: 'Test Delivery Address, Darrang',
          deliveryLocation: { lat: 26.45, lng: 92.04 },
          paymentMethod: 'UPI'
        })
      });
      const json = await res.json().catch(() => ({}));
      return { status: res.status, body: json };
    };

    // ─────────────────────────────────────────────────────────────────
    // TEST 1: Double-Tap Idempotency (10 simultaneous identical keys)
    // ─────────────────────────────────────────────────────────────────
    try {
      const idemKey = `idem_${runTag}_doubletap`;
      const responses = await Promise.all(
        Array.from({ length: 10 }, () => placeOrderReq(idemKey, 1))
      );

      const okStatuses = responses.every((r) => r.status === 200 || r.status === 201);
      assert(okStatuses, `Expected all 10 statuses 200/201, got: ${responses.map((r) => r.status).join(',')}`);

      const returnedOrderIds = responses.map((r) => r.body?.data?.id || r.body?.data?._id).filter(Boolean);
      assert(returnedOrderIds.length === 10, `Expected 10 order IDs, got ${returnedOrderIds.length}`);
      const uniqueIds = new Set(returnedOrderIds);
      assert(uniqueIds.size === 1, `Expected 1 unique order ID, got ${uniqueIds.size}`);

      const dbOrders = await Order.find({ customer: customer._id, idempotencyKey: idemKey });
      assert(dbOrders.length === 1, `Expected 1 DB order for idempotencyKey, found ${dbOrders.length}`);
      createdIds.orderIds.push(dbOrders[0]._id);

      const freshProd = await Product.findById(product._id);
      assert(freshProd.stock === 9, `Expected stock=9 after single decrement, got ${freshProd.stock}`);

      results.push({ test: '1. Double-Tap Idempotency (10x)', status: 'PASS', detail: `1 order (${dbOrders[0]._id}), stock 10->9` });
    } catch (e) {
      results.push({ test: '1. Double-Tap Idempotency (10x)', status: 'FAIL', detail: e.message });
    }

    // ─────────────────────────────────────────────────────────────────
    // TEST 2: High-Concurrency Stock Overselling Guard (50 buyers, stock=5)
    // ─────────────────────────────────────────────────────────────────
    try {
      await Product.findByIdAndUpdate(product._id, { $set: { stock: 5, isAvailable: true } });

      const responses = await Promise.all(
        Array.from({ length: 50 }, (_, idx) => placeOrderReq(`idem_${runTag}_burst_${idx}`, 1))
      );

      const succeeded = responses.filter((r) => r.status === 201 || r.status === 200);
      const serverErrors = responses.filter((r) => r.status >= 500);
      const stockRejected = responses.filter((r) => r.status === 400);

      for (const s of succeeded) {
        const oid = s.body?.data?.id || s.body?.data?._id;
        if (oid) createdIds.orderIds.push(oid);
      }

      assert(serverErrors.length === 0, `Expected 0 HTTP 500 errors, got ${serverErrors.length}`);
      assert(succeeded.length === 5, `Expected exactly 5 orders to succeed, got ${succeeded.length}`);
      assert(stockRejected.length === 45, `Expected 45 clean 400 rejections, got ${stockRejected.length}`);

      const freshProd = await Product.findById(product._id);
      assert(freshProd.stock === 0, `Expected final stock === 0, got ${freshProd.stock}`);

      results.push({ test: '2. Stock Oversell Guard (50x / stock=5)', status: 'PASS', detail: '5 succeeded, 45 rejected (400), 0 500s, stock=0' });
    } catch (e) {
      results.push({ test: '2. Stock Oversell Guard (50x / stock=5)', status: 'FAIL', detail: e.message });
    }

    // ─────────────────────────────────────────────────────────────────
    // TEST 3: Simultaneous Webhook + Verify-Payment Race
    // ─────────────────────────────────────────────────────────────────
    try {
      const rzpOrderId = `order_${runTag}`;
      const rzpPaymentId = `pay_${runTag}`;
      const totalAmount = 100;
      const amountPaise = totalAmount * 100;

      const raceOrder = await Order.create({
        customer: customer._id,
        customerName: customer.name,
        phone: customer.phone,
        address: 'Race Test Address',
        deliveryLocation: { lat: 26.45, lng: 92.04 },
        shop: shop._id,
        shops: [shop._id],
        town: town._id,
        items: [{
          product: product._id,
          shop: shop._id,
          name: product.name,
          price: 100,
          retailPrice: 100,
          wholesalePrice: 80,
          quantity: 1
        }],
        subtotal: 100,
        deliveryFee: 0,
        totalAmount,
        status: 'awaiting_payment',
        paymentExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
        payment: {
          method: 'UPI',
          status: 'pending',
          depositStatus: 'not_applicable',
          razorpay: {
            razorpayOrderId: rzpOrderId,
            receipt: `rcpt_${runTag}`,
            amountPaise
          }
        }
      });
      createdIds.orderIds.push(raceOrder._id);

      await PaymentAttempt.create({
        order: raceOrder._id,
        customer: customer._id,
        flowType: 'CHECKOUT_ORDER',
        razorpayOrderId: rzpOrderId,
        receipt: `rcpt_${runTag}`,
        amountPaise,
        currency: 'INR',
        status: 'created',
        requiresRefund: false
      });

      const evt1 = `evt_${runTag}_1`;
      const evt2 = `evt_${runTag}_2`;
      const evt3 = `evt_${runTag}_3`;
      createdIds.eventIds.push(evt1, evt2, evt3);

      const mockRzpService = {
        verifyCheckoutSignature: () => true,
        fetchPayment: async () => ({
          id: rzpPaymentId,
          order_id: rzpOrderId,
          amount: amountPaise,
          currency: 'INR',
          status: 'captured',
          captured: true,
          created_at: Math.floor(Date.now() / 1000)
        })
      };

      const makeWebhookPayload = (eventType) => ({
        event: eventType,
        payload: {
          payment: {
            entity: {
              id: rzpPaymentId,
              order_id: rzpOrderId,
              amount: amountPaise,
              currency: 'INR',
              status: 'captured',
              captured: true,
              created_at: Math.floor(Date.now() / 1000)
            }
          },
          order: { entity: { id: rzpOrderId } }
        }
      });

      const noopEmit = () => {};
      const raceCalls = [
        processRazorpayWebhook({ eventId: evt1, payload: makeWebhookPayload('payment.captured') }, { emitOrderCreated: noopEmit, emitOrderPayment: noopEmit }),
        processRazorpayWebhook({ eventId: evt2, payload: makeWebhookPayload('order.paid') }, { emitOrderCreated: noopEmit, emitOrderPayment: noopEmit }),
        processRazorpayWebhook({ eventId: evt1, payload: makeWebhookPayload('payment.captured') }, { emitOrderCreated: noopEmit, emitOrderPayment: noopEmit }),
        processRazorpayWebhook({ eventId: evt3, payload: makeWebhookPayload('order.paid') }, { emitOrderCreated: noopEmit, emitOrderPayment: noopEmit }),
        verifyCheckoutPayment(
          {
            orderId: raceOrder._id.toString(),
            customerId: customer._id,
            razorpayOrderId: rzpOrderId,
            razorpayPaymentId: rzpPaymentId,
            razorpaySignature: 'mock_sig'
          },
          { razorpayService: mockRzpService, emitOrderCreated: noopEmit, emitOrderPayment: noopEmit }
        )
      ];

      const raceSettled = await Promise.allSettled(raceCalls);
      const rejected = raceSettled.filter((r) => r.status === 'rejected');
      assert(rejected.length === 0, `Unexpected rejections in race: ${rejected.map((r) => r.reason?.message).join('; ')}`);

      const finalOrder = await Order.findById(raceOrder._id);
      assert(finalOrder.payment.status === 'paid', `Expected payment.status='paid', got '${finalOrder.payment.status}'`);
      assert(finalOrder.status === 'pending', `Expected order.status='pending', got '${finalOrder.status}'`);

      const finalAttempt = await PaymentAttempt.findOne({ razorpayOrderId: rzpOrderId });
      assert(finalAttempt.status === 'paid', `Expected PaymentAttempt.status='paid', got '${finalAttempt.status}'`);

      const webhookCount = await WebhookEvent.countDocuments({ razorpayEventId: { $in: [evt1, evt2, evt3] } });
      assert(webhookCount === 3, `Expected 3 deduplicated WebhookEvent docs, got ${webhookCount}`);

      results.push({ test: '3. Webhook + Verify-Payment Race (5x)', status: 'PASS', detail: '0 WriteConflicts, paid once, 3 WebhookEvents' });
    } catch (e) {
      results.push({ test: '3. Webhook + Verify-Payment Race (5x)', status: 'FAIL', detail: e.message });
    }

    // ─────────────────────────────────────────────────────────────────
    // TEST 4: Mappls Route In-Flight Request Coalescing (20x)
    // ─────────────────────────────────────────────────────────────────
    try {
      mapplsCallCount = 0;
      const origin = { lat: 26.4411, lng: 92.0311 };
      const dest = { lat: 26.4622, lng: 92.0522 };

      const routeResults = await Promise.all(
        Array.from({ length: 20 }, () => getRoadDistanceKm(origin, dest))
      );

      assert(routeResults.length === 20, `Expected 20 route results, got ${routeResults.length}`);
      assert(mapplsCallCount === 1, `Expected Mappls external fetch count === 1, got ${mapplsCallCount}`);

      results.push({ test: '4. Mappls In-Flight Coalescing (20x)', status: 'PASS', detail: `20 callers resolved, external Mappls calls = ${mapplsCallCount}` });
    } catch (e) {
      results.push({ test: '4. Mappls In-Flight Coalescing (20x)', status: 'FAIL', detail: e.message });
    }
  } finally {
    // Cleanup all synthetic test data
    if (mongoose.connection.readyState === 1) {
      await Promise.allSettled([
        createdIds.eventIds.length ? WebhookEvent.deleteMany({ razorpayEventId: { $in: createdIds.eventIds } }) : Promise.resolve(),
        createdIds.orderIds.length ? PaymentAttempt.deleteMany({ order: { $in: createdIds.orderIds } }) : Promise.resolve(),
        createdIds.orderIds.length ? Order.deleteMany({ _id: { $in: createdIds.orderIds } }) : Promise.resolve(),
        createdIds.userId ? Order.deleteMany({ customer: createdIds.userId }) : Promise.resolve(),
        createdIds.productId ? Product.deleteById?.(createdIds.productId) || Product.deleteOne({ _id: createdIds.productId }) : Promise.resolve(),
        createdIds.shopId ? Shop.deleteOne({ _id: createdIds.shopId }) : Promise.resolve(),
        createdIds.townId ? Town.deleteOne({ _id: createdIds.townId }) : Promise.resolve(),
        createdIds.managerId ? User.deleteOne({ _id: createdIds.managerId }) : Promise.resolve(),
        createdIds.userId ? User.deleteOne({ _id: createdIds.userId }) : Promise.resolve()
      ]);
      await mongoose.connection.close().catch(() => {});
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    delete global.__MAPPLS_ROUTE_MOCK__;
  }

  console.log('\n=== JesFi Checkout Concurrency & Idempotency Test Summary ===');
  console.table(results);

  const failed = results.filter((r) => r.status !== 'PASS');
  if (failed.length > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[FATAL]', err);
  process.exit(1);
});
