const { PassThrough } = require('stream');
const crypto = require('crypto');
const express = require('express');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');

const Order = require('./src/models/Order');
const User = require('./src/models/User');
const Product = require('./src/models/Product');
const Shop = require('./src/models/Shop');
const Town = require('./src/models/Town');
const deliveryPricingService = require('./src/services/deliveryPricingService');
const ordersRouter = require('./src/routes/orders');
const { createWebhooksRouter } = require('./src/routes/webhooks');
const razorpayService = require('./src/services/razorpayService');
const { RazorpayError } = razorpayService;
const {
  createCheckoutRazorpayOrder,
  verifyCheckoutPayment,
  generateCodQrFallback,
  getOrderPaymentStatus
} = require('./src/services/orderPaymentService');
const { processRazorpayWebhook } = require('./src/services/razorpayWebhookProcessor');

console.log('=== STARTING JESFI PHASE 3 PAYMENT LIFECYCLE TEST SUITE ===\n');

let passCount = 0;
let failCount = 0;

function assert(condition, message, extra = '') {
  if (condition) {
    console.log(`  [PASS] ${message}`);
    passCount++;
  } else {
    console.error(`  [FAIL] ${message}${extra ? ` -> ${extra}` : ''}`);
    failCount++;
  }
}

function dispatchExpress(app, method, pathUrl, rawOrObj = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = new PassThrough();
    const buf =
      rawOrObj === null || rawOrObj === undefined
        ? Buffer.alloc(0)
        : Buffer.isBuffer(rawOrObj)
        ? rawOrObj
        : Buffer.from(typeof rawOrObj === 'string' ? rawOrObj : JSON.stringify(rawOrObj), 'utf8');

    req.method = method;
    req.url = pathUrl;
    req.originalUrl = pathUrl;
    req.headers = Object.fromEntries(
      Object.entries({
        ...(rawOrObj !== null ? { 'content-type': 'application/json' } : {}),
        'content-length': String(buf.length),
        ...headers
      }).map(([k, v]) => [k.toLowerCase(), v])
    );
    req.connection = { remoteAddress: '127.0.0.1' };
    req.socket = req.connection;

    const chunks = [];
    const resHeaders = {};
    const res = {
      statusCode: 200,
      locals: {},
      headersSent: false,
      setHeader: (k, v) => { resHeaders[k.toLowerCase()] = v; },
      getHeader: (k) => resHeaders[k.toLowerCase()],
      removeHeader: (k) => { delete resHeaders[k.toLowerCase()]; },
      status: function(code) { this.statusCode = code; return this; },
      set: function(k, v) { this.setHeader(k, v); return this; },
      json: function(obj) {
        this.setHeader('content-type', 'application/json');
        this.end(JSON.stringify(obj));
        return this;
      },
      send: function(val) {
        this.end(typeof val === 'string' || Buffer.isBuffer(val) ? val : JSON.stringify(val));
        return this;
      },
      sendStatus: function(code) {
        this.statusCode = code;
        this.end(String(code));
        return this;
      },
      write: (chunk) => {
        if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      },
      end: function(chunk) {
        if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        this.headersSent = true;
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch { json = null; }
        resolve({ status: this.statusCode, body: json, text });
      }
    };

    app.handle(req, res, (err) => {
      if (err) return reject(err);
      if (!res.headersSent) {
        res.statusCode = 404;
        res.end('Not Found');
      }
    });

    process.nextTick(() => {
      if (buf.length > 0) PassThrough.prototype.push.call(req, buf);
      PassThrough.prototype.push.call(req, null);
    });
  });
}

function makeCheckoutSignature(orderId, paymentId, secret) {
  return crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
}

function makeWebhookSignature(rawBuf, secret) {
  return crypto.createHmac('sha256', secret).update(rawBuf).digest('hex');
}

function createInMemoryStore() {
  const state = { orders: [], attempts: [], webhooks: [], users: [] };
  let snapshot = null;

  const clone = (o) => JSON.parse(JSON.stringify(o));

  function makeOid(id) {
    const str = String(id);
    return {
      toString: () => str,
      toJSON: () => str,
      equals: (other) => String(other?._id || other) === str
    };
  }

  function wrapOrder(doc) {
    doc.customer = makeOid(doc.customer);
    doc.rider = doc.rider ? makeOid(doc.rider) : null;
    return Object.assign(doc, {
      save: async () => {
        const idx = state.orders.findIndex((o) => String(o._id) === String(doc._id));
        if (idx >= 0) state.orders[idx] = doc;
        else state.orders.push(doc);
        return doc;
      },
      toObject: () => clone(doc)
    });
  }

  function wrapAttempt(doc) {
    return Object.assign(doc, {
      save: async () => {
        const idx = state.attempts.findIndex((a) => String(a._id) === String(doc._id));
        if (idx >= 0) state.attempts[idx] = doc;
        else state.attempts.push(doc);
        return doc;
      },
      toObject: () => clone(doc)
    });
  }

  const OrderModel = {
    findById: (id) => {
      const found = state.orders.find((o) => String(o._id) === String(id)) || null;
      const wrapped = found ? wrapOrder(found) : null;
      return {
        session: async () => wrapped,
        then: (resolve) => resolve(wrapped)
      };
    },
    findOneAndUpdate: async (filter, update) => {
      const idx = state.orders.findIndex((o) => {
        if (String(o._id) !== String(filter._id)) return false;
        if (filter.customer && String(o.customer) !== String(filter.customer)) return false;
        if (filter.rider && String(o.rider) !== String(filter.rider)) return false;
        if (filter.status && o.status !== filter.status) return false;
        if (filter['payment.method'] && o.payment?.method !== filter['payment.method']) return false;
        if (filter['payment.status']?.$in && !filter['payment.status'].$in.includes(o.payment?.status)) return false;
        if (filter['payment.razorpay.qrLockToken'] && o.payment?.razorpay?.qrLockToken !== filter['payment.razorpay.qrLockToken']) return false;
        if (filter.$and) {
          for (const clause of filter.$and) {
            if (clause.$or?.some((c) => c['payment.razorpay.qrLockExpiresAt'])) {
              const lockExp = o.payment?.razorpay?.qrLockExpiresAt ? new Date(o.payment.razorpay.qrLockExpiresAt) : null;
              if (lockExp && lockExp.getTime() > Date.now()) return false;
            }
            if (clause.$or?.some((c) => c['payment.razorpay.razorpayOrderId'])) {
              if (o.payment?.razorpay?.razorpayOrderId) return false;
            }
          }
        }
        return true;
      });
      if (idx < 0) return null;
      const target = state.orders[idx];
      if (!target.payment) target.payment = {};
      if (!target.payment.razorpay) target.payment.razorpay = {};
      if (update.$set) {
        for (const [k, v] of Object.entries(update.$set)) {
          const parts = k.split('.');
          let ref = target;
          for (let i = 0; i < parts.length - 1; i++) {
            if (!ref[parts[i]]) ref[parts[i]] = {};
            ref = ref[parts[i]];
          }
          ref[parts[parts.length - 1]] = v;
        }
      }
      if (update.$unset) {
        for (const k of Object.keys(update.$unset)) {
          const parts = k.split('.');
          let ref = target;
          for (let i = 0; i < parts.length - 1; i++) {
            if (!ref[parts[i]]) break;
            ref = ref[parts[i]];
          }
          if (ref) delete ref[parts[parts.length - 1]];
        }
      }
      return wrapOrder(target);
    },
    updateOne: async (filter, update) => {
      await OrderModel.findOneAndUpdate(filter, update);
      return { modifiedCount: 1 };
    }
  };

  const UserModel = {
    findByIdAndUpdate: async (id, update) => {
      const u = state.users.find((x) => String(x._id) === String(id));
      if (u && update?.$inc?.coins) u.coins += update.$inc.coins;
      return u;
    }
  };

  const PaymentAttemptModel = {
    create: async (doc) => {
      if (doc.razorpayQrCodeId && state.attempts.some((a) => a.razorpayQrCodeId === doc.razorpayQrCodeId)) {
        const err = new Error('E11000 duplicate qrCodeId');
        err.code = 11000;
        throw err;
      }
      if (doc.razorpayOrderId && state.attempts.some((a) => a.razorpayOrderId === doc.razorpayOrderId)) {
        const err = new Error('E11000 duplicate razorpayOrderId');
        err.code = 11000;
        throw err;
      }
      const created = wrapAttempt({ _id: new mongoose.Types.ObjectId().toString(), ...doc });
      state.attempts.push(created);
      return created;
    },
    findOne: (filter) => {
      const found =
        state.attempts.find((a) => {
          if (filter.razorpayQrCodeId !== undefined) return a.razorpayQrCodeId === filter.razorpayQrCodeId;
          if (filter.razorpayOrderId !== undefined) return a.razorpayOrderId === filter.razorpayOrderId;
          if (filter.razorpayPaymentId !== undefined) return a.razorpayPaymentId === filter.razorpayPaymentId;
          if (filter.order !== undefined) return String(a.order) === String(filter.order);
          return false;
        }) || null;
      const wrapped = found ? wrapAttempt(found) : null;
      return {
        session: async () => wrapped,
        sort: async () => wrapped
      };
    },
    updateMany: async (filter, update) => {
      for (const a of state.attempts) {
        const matchOrder = !filter.order || String(a.order) === String(filter.order);
        const matchQr = !filter.razorpayQrCodeId || a.razorpayQrCodeId === filter.razorpayQrCodeId;
        const matchStatus = !filter.status?.$in || filter.status.$in.includes(a.status);
        if (matchOrder && matchQr && matchStatus && update.$set) {
          Object.assign(a, update.$set);
        }
      }
      return { modifiedCount: 1 };
    },
    updateOne: async (filter, update) => PaymentAttemptModel.updateMany(filter, update)
  };

  const WebhookEventModel = {
    create: async (docs) => {
      const created = [];
      for (const item of docs) {
        if (state.webhooks.some((w) => w.razorpayEventId === item.razorpayEventId)) {
          const err = new Error('E11000 duplicate eventId');
          err.code = 11000;
          throw err;
        }
        const w = { _id: new mongoose.Types.ObjectId().toString(), ...clone(item), save: async () => w };
        state.webhooks.push(w);
        created.push(w);
      }
      return created;
    }
  };

  const startSession = async () => {
    let active = false;
    return {
      inTransaction: () => active,
      startTransaction: () => { snapshot = clone(state); active = true; },
      commitTransaction: async () => { snapshot = null; active = false; },
      abortTransaction: async () => {
        if (snapshot) {
          state.orders = snapshot.orders;
          state.attempts = snapshot.attempts;
          state.webhooks = snapshot.webhooks;
          state.users = snapshot.users;
          snapshot = null;
        }
        active = false;
      },
      endSession: async () => { active = false; }
    };
  };

  return { state, OrderModel, UserModel, PaymentAttemptModel, WebhookEventModel, startSession, makeOid };
}

async function runTests() {
  const prevEnv = {
    JWT_SECRET: process.env.JWT_SECRET,
    RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID,
    RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET,
    RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET
  };

  process.env.JWT_SECRET = 'phase3_revised_jwt_secret_32_characters';
  process.env.RAZORPAY_KEY_ID = 'rzp_test_public_key_123';
  process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret_key_456';
  process.env.RAZORPAY_WEBHOOK_SECRET = 'rzp_test_webhook_secret_789';

  const origStartSession = mongoose.startSession;
  const origUserFindById = User.findById;
  const origUserFindByIdAndUpdate = User.findByIdAndUpdate;
  const origUserFindOneAndUpdate = User.findOneAndUpdate;
  const origProductFind = Product.find;
  const origProductFindOneAndUpdate = Product.findOneAndUpdate;
  const origShopFindById = Shop.findById;
  const origShopFind = Shop.find;
  const origTownFindById = Town.findById;
  const origOrderCreate = Order.create;
  const origOrderFindById = Order.findById;
  const origOrderFindOneAndUpdate = Order.findOneAndUpdate;
  const origCalcFee = deliveryPricingService.calculateDeliveryFee;

  try {
    // -----------------------------------------------------------------------
    // 1. Order Creation Lifecycle (COD vs UPI)
    // -----------------------------------------------------------------------
    console.log('1. Testing Order Creation Lifecycle (COD vs UPI)...');
    const custId = new mongoose.Types.ObjectId();
    const otherCustId = new mongoose.Types.ObjectId();
    const shopId = new mongoose.Types.ObjectId();
    const townId = new mongoose.Types.ObjectId();
    const prodId = new mongoose.Types.ObjectId();
    const riderId = new mongoose.Types.ObjectId();
    const otherRiderId = new mongoose.Types.ObjectId();
    const adminId = new mongoose.Types.ObjectId();

    const usersMap = new Map([
      [custId.toString(), { _id: custId, name: 'Test Cust', phone: '9999911111', role: 'customer', isActive: true, coins: 10 }],
      [otherCustId.toString(), { _id: otherCustId, name: 'Other Cust', phone: '9999922222', role: 'customer', isActive: true, coins: 0 }],
      [riderId.toString(), { _id: riderId, name: 'Test Rider', phone: '9999933333', role: 'rider', isActive: true, town: townId }],
      [otherRiderId.toString(), { _id: otherRiderId, name: 'Other Rider', phone: '9999944444', role: 'rider', isActive: true, town: townId }],
      [adminId.toString(), { _id: adminId, name: 'Super Admin', role: 'super_admin', isActive: true }]
    ]);

    User.findById = (id) => ({
      populate: () => ({ populate: async () => usersMap.get(String(id)) || null }),
      select: () => ({ lean: async () => usersMap.get(String(id)) || null })
    });
    User.findByIdAndUpdate = (id, update) => {
      const u = usersMap.get(String(id));
      if (u && update?.$inc?.coins) u.coins += update.$inc.coins;
      return { select: () => ({ lean: async () => u }), catch: () => Promise.resolve(u) };
    };
    User.findOneAndUpdate = async (filter, update) => {
      const u = usersMap.get(String(filter._id));
      if (!u) return null;
      if (filter.coins?.$gte && u.coins < filter.coins.$gte) return null;
      if (update?.$inc?.coins) u.coins += update.$inc.coins;
      return u;
    };

    const mockTown = { _id: townId, name: 'Mangaldai', district: 'Darrang', isActive: true, location: { coordinates: [92.03, 26.44] }, serviceRadiusKm: 10 };
    const mockShop = { _id: shopId, name: 'Darrang Mart', category: 'Grocery', address: 'Main Rd', phone: '9876543210', isActive: true, isOpen: true, isAcceptingOrders: true, town: mockTown, location: { coordinates: [92.03, 26.44] } };
    const mockProd = { _id: prodId, name: 'Basmati Rice', price: 120, retailPrice: 120, costPrice: 100, wholesalePrice: 100, stock: 20, isAvailable: true, shop: mockShop };

    mongoose.startSession = async () => ({
      inTransaction: () => false,
      startTransaction: () => {},
      commitTransaction: async () => {},
      abortTransaction: async () => {},
      endSession: async () => {}
    });

    Product.find = () => ({ populate: async () => [mockProd] });
    Product.findOneAndUpdate = async () => mockProd;
    Shop.findById = () => ({ populate: () => ({ lean: async () => mockShop }) });
    Shop.find = () => ({ populate: () => ({ lean: async () => [mockShop] }) });
    Town.findById = () => ({ lean: async () => mockTown });
    deliveryPricingService.calculateDeliveryFee = async () => ({ distanceKm: 2, ratePerKm: 8, deliveryFee: 16, provider: 'mock_route' });

    const createdOrders = [];
    Order.create = async (input) => {
      const items = Array.isArray(input) ? input : [input];
      const docs = items.map((data) => {
        const doc = new Order(data);
        const valErr = doc.validateSync();
        if (valErr) throw valErr;
        doc.populate = async () => doc;
        createdOrders.push(doc);
        return doc;
      });
      return Array.isArray(input) ? docs : docs[0];
    };

    const app = express();
    app.use(express.json());
    app.use('/api/orders', ordersRouter);

    const custToken = jwt.sign({ sub: custId.toString() }, process.env.JWT_SECRET);
    const managerToken = jwt.sign({ sub: adminId.toString() }, process.env.JWT_SECRET);

    const baseReq = {
      shopId: shopId.toString(),
      items: [{ productId: prodId.toString(), quantity: 1 }],
      address: 'Mangaldai Ward 2',
      deliveryLocation: { lat: 26.45, lng: 92.04 },
      totalAmount: 1
    };

    const codRes = await dispatchExpress(app, 'POST', '/api/orders', baseReq, { authorization: `Bearer ${custToken}` });
    assert(codRes.status === 201 && codRes.body?.data?.payment?.method === 'COD' && codRes.body?.data?.status === 'pending', 'COD order creates directly in pending status');

    const upiRes = await dispatchExpress(app, 'POST', '/api/orders', { ...baseReq, paymentMethod: 'UPI' }, { authorization: `Bearer ${custToken}` });
    assert(upiRes.status === 201 && upiRes.body?.data?.payment?.method === 'UPI' && upiRes.body?.data?.status === 'awaiting_payment', 'UPI order creates in non-confirmed awaiting_payment status');
    assert(createdOrders[1].coinsCredited === false, 'Earned coins are deferred until UPI payment is verified');

    const upiQrMethodRes = await dispatchExpress(app, 'POST', '/api/orders', { ...baseReq, paymentMethod: 'UPI_QR' }, { authorization: `Bearer ${custToken}` });
    assert(upiQrMethodRes.status === 400, 'Rejects UPI_QR as checkout paymentMethod');

    // Unpaid UPI order cannot be confirmed by shop/admin
    Order.findById = async () => createdOrders[1];
    const confirmUnpaidRes = await dispatchExpress(app, 'PATCH', `/api/orders/${createdOrders[1]._id}/confirm`, {}, { authorization: `Bearer ${managerToken}` });
    assert(confirmUnpaidRes.status === 400, 'Unpaid UPI order in awaiting_payment cannot enter shop confirmation');

    // -----------------------------------------------------------------------
    // 2. Razorpay Standard Checkout Initiation (createCheckoutRazorpayOrder)
    // -----------------------------------------------------------------------
    console.log('\n2. Testing Razorpay Standard Checkout Initiation...');
    const store = createInMemoryStore();
    store.state.users.push({ _id: custId.toString(), coins: 10 });

    function seedCheckoutOrder(overrides = {}) {
      const oid = new mongoose.Types.ObjectId().toString();
      store.state.orders.push({
        _id: oid,
        customer: custId.toString(),
        customerName: 'Test Cust',
        phone: '9999911111',
        status: 'awaiting_payment',
        statusHistory: [{ status: 'awaiting_payment', at: new Date() }],
        totalAmount: 136,
        coinsEarned: 4,
        coinsCredited: false,
        payment: { method: 'UPI', status: 'pending', depositStatus: 'not_applicable', razorpay: {} },
        ...overrides
      });
      return oid;
    }

    let rzpOrderCalls = 0;
    const mockRzpCheckout = {
      getPublicKeyId: () => process.env.RAZORPAY_KEY_ID,
      createRazorpayOrder: async ({ amountPaise, currency, receipt }) => {
        rzpOrderCalls++;
        return { razorpayOrderId: `order_rzp_${rzpOrderCalls}`, amountPaise, currency, receipt, status: 'created' };
      },
      verifyCheckoutSignature: razorpayService.verifyCheckoutSignature,
      fetchPayment: async (payId) => ({
        id: payId,
        order_id: 'order_rzp_1',
        amount: 13600,
        currency: 'INR',
        status: 'captured',
        captured: true,
        created_at: 1733250000
      }),
      fetchRazorpayOrderPayments: async () => []
    };

    const checkoutDeps = {
      OrderModel: store.OrderModel,
      UserModel: store.UserModel,
      PaymentAttemptModel: store.PaymentAttemptModel,
      WebhookEventModel: store.WebhookEventModel,
      startSession: store.startSession,
      razorpayService: mockRzpCheckout
    };

    const upiOid1 = seedCheckoutOrder();
    const custOid = store.makeOid(custId);
    const otherCustOid = store.makeOid(otherCustId);

    const init1 = await createCheckoutRazorpayOrder({ orderId: upiOid1, customerId: custOid }, checkoutDeps);
    assert(init1.isExisting === false && init1.data.razorpayOrderId === 'order_rzp_1' && init1.data.amountPaise === 13600, 'Creates Razorpay Order with exact integer paise (13600)');
    assert(init1.data.keyId === 'rzp_test_public_key_123' && !JSON.stringify(init1.data).includes('rzp_test_secret_key_456'), 'Returns public Key ID only and never exposes Key Secret');

    // Duplicate initiation returns existing Razorpay Order idempotently
    const init2 = await createCheckoutRazorpayOrder({ orderId: upiOid1, customerId: custOid }, checkoutDeps);
    assert(init2.isExisting === true && rzpOrderCalls === 1, 'Duplicate checkout initiation is idempotent');

    // Customer ownership check
    let ownErr = null;
    try { await createCheckoutRazorpayOrder({ orderId: upiOid1, customerId: otherCustOid }, checkoutDeps); } catch (e) { ownErr = e; }
    assert(ownErr?.statusCode === 403, 'Rejects another customer initiating payment (403)');

    // Missing Razorpay config
    const savedKeySecret = process.env.RAZORPAY_KEY_SECRET;
    delete process.env.RAZORPAY_KEY_SECRET;
    let cfgErr = null;
    try {
      await createCheckoutRazorpayOrder(
        { orderId: seedCheckoutOrder(), customerId: custOid },
        { ...checkoutDeps, razorpayService }
      );
    } catch (e) { cfgErr = e; }
    process.env.RAZORPAY_KEY_SECRET = savedKeySecret;
    assert(cfgErr?.statusCode === 503, 'Fails safely (503) when Razorpay credentials are missing');

    // Razorpay API failure
    let rzpFailErr = null;
    try {
      await createCheckoutRazorpayOrder(
        { orderId: seedCheckoutOrder(), customerId: custOid },
        { ...checkoutDeps, razorpayService: { ...mockRzpCheckout, createRazorpayOrder: async () => { throw new RazorpayError('RZP down', { statusCode: 502 }); } } }
      );
    } catch (e) { rzpFailErr = e; }
    assert(rzpFailErr?.statusCode === 502, 'Handles Razorpay Orders API failure cleanly (502)');

    // -----------------------------------------------------------------------
    // 3. Checkout Signature & Verification (verifyCheckoutPayment)
    // -----------------------------------------------------------------------
    console.log('\n3. Testing Checkout Signature & Payment Verification...');
    const emittedCreated = [];
    const emittedPayments = [];
    const verifyDeps = {
      ...checkoutDeps,
      emitOrderCreated: (o) => emittedCreated.push(o._id.toString()),
      emitOrderPayment: (o) => emittedPayments.push({ id: o._id.toString(), status: o.payment.status })
    };

    const validSig = makeCheckoutSignature('order_rzp_1', 'pay_chk_1', process.env.RAZORPAY_KEY_SECRET);

    // 3a. Other customer rejected
    let otherVerErr = null;
    try {
      await verifyCheckoutPayment({ orderId: upiOid1, customerId: otherCustOid, razorpayOrderId: 'order_rzp_1', razorpayPaymentId: 'pay_chk_1', razorpaySignature: validSig }, verifyDeps);
    } catch (e) { otherVerErr = e; }
    assert(otherVerErr?.statusCode === 403, 'Rejects another customer verifying payment (403)');

    // 3b. Invalid signature rejected
    let badSigErr = null;
    try {
      await verifyCheckoutPayment({ orderId: upiOid1, customerId: custOid, razorpayOrderId: 'order_rzp_1', razorpayPaymentId: 'pay_chk_1', razorpaySignature: 'f'.repeat(64) }, verifyDeps);
    } catch (e) { badSigErr = e; }
    assert(badSigErr?.statusCode === 400 && badSigErr?.code === 'INVALID_PAYMENT_SIGNATURE', 'Rejects invalid checkout signature (400)');

    // 3c. Wrong Razorpay Order ID rejected
    let wrongRzpOidErr = null;
    try {
      await verifyCheckoutPayment({ orderId: upiOid1, customerId: custOid, razorpayOrderId: 'order_wrong', razorpayPaymentId: 'pay_chk_1', razorpaySignature: validSig }, verifyDeps);
    } catch (e) { wrongRzpOidErr = e; }
    assert(wrongRzpOidErr?.statusCode === 400 && wrongRzpOidErr?.code === 'RAZORPAY_ORDER_MISMATCH', 'Rejects wrong Razorpay Order ID (400)');

    // 3d. Wrong amount, wrong currency, not captured
    let wrongAmtErr = null;
    try {
      await verifyCheckoutPayment(
        { orderId: upiOid1, customerId: custOid, razorpayOrderId: 'order_rzp_1', razorpayPaymentId: 'pay_chk_1', razorpaySignature: validSig },
        { ...verifyDeps, razorpayService: { ...mockRzpCheckout, fetchPayment: async (id) => ({ id, order_id: 'order_rzp_1', amount: 1000, currency: 'INR', status: 'captured' }) } }
      );
    } catch (e) { wrongAmtErr = e; }
    assert(wrongAmtErr?.code === 'AMOUNT_MISMATCH', 'Rejects wrong payment amount');

    let wrongCurrErr = null;
    try {
      await verifyCheckoutPayment(
        { orderId: upiOid1, customerId: custOid, razorpayOrderId: 'order_rzp_1', razorpayPaymentId: 'pay_chk_1', razorpaySignature: validSig },
        { ...verifyDeps, razorpayService: { ...mockRzpCheckout, fetchPayment: async (id) => ({ id, order_id: 'order_rzp_1', amount: 13600, currency: 'USD', status: 'captured' }) } }
      );
    } catch (e) { wrongCurrErr = e; }
    assert(wrongCurrErr?.code === 'CURRENCY_MISMATCH', 'Rejects wrong payment currency');

    let notCapturedErr = null;
    try {
      await verifyCheckoutPayment(
        { orderId: upiOid1, customerId: custOid, razorpayOrderId: 'order_rzp_1', razorpayPaymentId: 'pay_chk_1', razorpaySignature: validSig },
        { ...verifyDeps, razorpayService: { ...mockRzpCheckout, fetchPayment: async (id) => ({ id, order_id: 'order_rzp_1', amount: 13600, currency: 'INR', status: 'authorized' }) } }
      );
    } catch (e) { notCapturedErr = e; }
    assert(notCapturedErr?.code === 'PAYMENT_NOT_CAPTURED', 'Rejects authorized-only (non-captured) payment');

    // 3e. Valid signature + captured payment -> confirms order & credits coins
    const verOk = await verifyCheckoutPayment(
      { orderId: upiOid1, customerId: custOid, razorpayOrderId: 'order_rzp_1', razorpayPaymentId: 'pay_chk_1', razorpaySignature: validSig },
      verifyDeps
    );
    const verifiedOrder = store.state.orders.find((o) => o._id === upiOid1);
    assert(verOk.data.status === 'paid' && verifiedOrder.status === 'pending' && verifiedOrder.coinsCredited === true, 'Verified checkout payment transitions awaiting_payment -> pending and credits earned coins');
    assert(emittedCreated.includes(upiOid1) && emittedPayments.some((e) => e.id === upiOid1 && e.status === 'paid'), 'Emits order:created and order:payment after commit');

    // 3f. Duplicate verification
    const verDup = await verifyCheckoutPayment(
      { orderId: upiOid1, customerId: custOid, razorpayOrderId: 'order_rzp_1', razorpayPaymentId: 'pay_chk_1', razorpaySignature: validSig },
      verifyDeps
    );
    assert(verDup.alreadyVerified === true, 'Duplicate verify-payment returns alreadyVerified idempotently');

    // -----------------------------------------------------------------------
    // 4. Webhooks: payment.captured, order.paid, races, cancellation, mismatch
    // -----------------------------------------------------------------------
    console.log('\n4. Testing Standard Checkout Webhooks (payment.captured, order.paid, Races)...');
    const webhookApp = express();
    webhookApp.use(
      '/api/webhooks',
      createWebhooksRouter({
        processRazorpayWebhook: (args) =>
          processRazorpayWebhook(args, {
            OrderModel: store.OrderModel,
            UserModel: store.UserModel,
            PaymentAttemptModel: store.PaymentAttemptModel,
            WebhookEventModel: store.WebhookEventModel,
            startSession: store.startSession,
            emitOrderCreated: (o) => emittedCreated.push(o._id.toString()),
            emitOrderPayment: (o) => emittedPayments.push({ id: o._id.toString(), status: o.payment.status })
          })
      })
    );

    // 4a. Webhook arrives AFTER client verification (duplicate paymentId)
    const afterVerPayload = Buffer.from(
      JSON.stringify({
        event: 'payment.captured',
        created_at: 1733250000,
        payload: {
          payment: { entity: { id: 'pay_chk_1', order_id: 'order_rzp_1', amount: 13600, currency: 'INR', status: 'captured', captured: true } }
        }
      })
    );
    const afterVerRes = await dispatchExpress(webhookApp, 'POST', '/api/webhooks/razorpay', afterVerPayload, {
      'x-razorpay-signature': makeWebhookSignature(afterVerPayload, process.env.RAZORPAY_WEBHOOK_SECRET),
      'x-razorpay-event-id': 'evt_after_client_verify'
    });
    assert(afterVerRes.status === 200 && afterVerRes.body?.duplicate === true, 'Webhook arriving after client verification is handled idempotently');

    // 4b. Invalid webhook signature
    const badWhRes = await dispatchExpress(webhookApp, 'POST', '/api/webhooks/razorpay', afterVerPayload, {
      'x-razorpay-signature': '0'.repeat(64)
    });
    assert(badWhRes.status === 400, 'Rejects invalid webhook signature (400)');

    // 4c. Webhook arrives BEFORE client verification (order.paid)
    const upiOid2 = seedCheckoutOrder();
    await createCheckoutRazorpayOrder({ orderId: upiOid2, customerId: custOid }, checkoutDeps);
    const orderPaidPayload = Buffer.from(
      JSON.stringify({
        event: 'order.paid',
        created_at: 1733250000,
        payload: {
          payment: { entity: { id: 'pay_wh_first_2', order_id: 'order_rzp_2', amount: 13600, currency: 'INR', status: 'captured', captured: true } },
          order: { entity: { id: 'order_rzp_2', amount: 13600, amount_paid: 13600, currency: 'INR', status: 'paid' } }
        }
      })
    );
    const whFirstSig = makeWebhookSignature(orderPaidPayload, process.env.RAZORPAY_WEBHOOK_SECRET);
    const whFirstRes = await dispatchExpress(webhookApp, 'POST', '/api/webhooks/razorpay', orderPaidPayload, {
      'x-razorpay-signature': whFirstSig,
      'x-razorpay-event-id': 'evt_order_paid_2'
    });
    const order2 = store.state.orders.find((o) => o._id === upiOid2);
    assert(whFirstRes.status === 200 && whFirstRes.body?.outcome === 'payment_verified_paid' && order2.status === 'pending' && order2.payment.status === 'paid', 'order.paid webhook before client verification marks paid and enters pending fulfillment');

    // Duplicate webhook delivery
    const whDupRes = await dispatchExpress(webhookApp, 'POST', '/api/webhooks/razorpay', orderPaidPayload, {
      'x-razorpay-signature': whFirstSig,
      'x-razorpay-event-id': 'evt_order_paid_2'
    });
    assert(whDupRes.status === 200 && whDupRes.body?.duplicate === true, 'Duplicate webhook delivery is idempotent');

    // Client verification arriving AFTER webhook succeeds idempotently
    const sig2 = makeCheckoutSignature('order_rzp_2', 'pay_wh_first_2', process.env.RAZORPAY_KEY_SECRET);
    const clientAfterWh = await verifyCheckoutPayment(
      { orderId: upiOid2, customerId: custOid, razorpayOrderId: 'order_rzp_2', razorpayPaymentId: 'pay_wh_first_2', razorpaySignature: sig2 },
      verifyDeps
    );
    assert(clientAfterWh.alreadyVerified === true && clientAfterWh.data.status === 'paid', 'Client verify-payment after webhook succeeds idempotently');

    // 4d. Late payment after cancellation (does not reactivate, flags requiresRefund)
    const cancelledUpiOid = seedCheckoutOrder();
    await createCheckoutRazorpayOrder({ orderId: cancelledUpiOid, customerId: custOid }, checkoutDeps);
    store.state.orders.find((o) => o._id === cancelledUpiOid).status = 'cancelled';
    const cancelWhRes = await processRazorpayWebhook(
      {
        eventId: 'evt_cancel_late',
        payload: {
          event: 'payment.captured',
          payload: { payment: { entity: { id: 'pay_cancel_3', order_id: 'order_rzp_3', amount: 13600, currency: 'INR', status: 'captured', captured: true } } }
        }
      },
      { OrderModel: store.OrderModel, UserModel: store.UserModel, PaymentAttemptModel: store.PaymentAttemptModel, WebhookEventModel: store.WebhookEventModel, startSession: store.startSession }
    );
    const cancelledOrder = store.state.orders.find((o) => o._id === cancelledUpiOid);
    const cancelledAttempt = store.state.attempts.find((a) => a.razorpayOrderId === 'order_rzp_3');
    assert(cancelWhRes.outcome === 'cancelled_order_requires_refund' && cancelledOrder.status === 'cancelled' && cancelledAttempt.requiresRefund === true, 'Late webhook on cancelled order does not reactivate and flags requiresRefund');

    // 4e. Mismatched amount webhook
    const mismatchOid = seedCheckoutOrder();
    await createCheckoutRazorpayOrder({ orderId: mismatchOid, customerId: custOid }, checkoutDeps);
    const mismatchWhRes = await processRazorpayWebhook(
      {
        eventId: 'evt_mismatch_4',
        payload: {
          event: 'payment.captured',
          payload: { payment: { entity: { id: 'pay_mismatch_4', order_id: 'order_rzp_4', amount: 5000, currency: 'INR', status: 'captured', captured: true } } }
        }
      },
      { OrderModel: store.OrderModel, UserModel: store.UserModel, PaymentAttemptModel: store.PaymentAttemptModel, WebhookEventModel: store.WebhookEventModel, startSession: store.startSession }
    );
    const mismatchOrder = store.state.orders.find((o) => o._id === mismatchOid);
    const mismatchAttempt = store.state.attempts.find((a) => a.razorpayOrderId === 'order_rzp_4');
    assert(mismatchWhRes.outcome === 'amount_mismatch' && mismatchOrder.status === 'awaiting_payment' && mismatchAttempt.requiresRefund === true, 'Mismatched webhook amount does not confirm order and flags requiresRefund');

    // -----------------------------------------------------------------------
    // 5. COD Delivery QR Fallback & COD Safeguards
    // -----------------------------------------------------------------------
    console.log('\n5. Testing COD Delivery QR Fallback & Mutual Exclusion...');
    let qrCreatedCount = 0;
    const mockQrRzp = {
      ...mockRzpCheckout,
      createUpiQrCode: async ({ amountPaise }) => {
        qrCreatedCount++;
        return {
          qrCodeId: `qr_cod_${qrCreatedCount}`,
          qrImageUrl: `https://rzp.io/i/cod_qr_${qrCreatedCount}`,
          qrShortUrl: '',
          qrStatus: 'active',
          amountPaise,
          expiresAt: new Date(Date.now() + 600000)
        };
      },
      fetchQrCode: async (id) => ({ id, status: 'active' }),
      fetchQrPayments: async () => [],
      closeQrCode: async () => ({ status: 'closed' })
    };
    const qrDeps = { ...checkoutDeps, razorpayService: mockQrRzp };

    const codOid = new mongoose.Types.ObjectId().toString();
    store.state.orders.push({
      _id: codOid,
      customer: custId.toString(),
      rider: riderId.toString(),
      status: 'out_for_delivery',
      totalAmount: 250,
      payment: { method: 'COD', status: 'pending', depositStatus: 'not_collected', razorpay: {} }
    });

    const riderOid = store.makeOid(riderId);
    const otherRiderOid = store.makeOid(otherRiderId);

    // Unassigned rider rejected
    let unauthRiderErr = null;
    try { await generateCodQrFallback({ orderId: codOid, riderId: otherRiderOid }, qrDeps); } catch (e) { unauthRiderErr = e; }
    assert(unauthRiderErr?.statusCode === 403, 'Rejects unassigned rider generating COD QR fallback (403)');

    // Non-COD (UPI) order rejected for QR fallback
    const upiOutOid = seedCheckoutOrder({ status: 'out_for_delivery', rider: riderId.toString() });
    let nonCodQrErr = null;
    try { await generateCodQrFallback({ orderId: upiOutOid, riderId: riderOid }, qrDeps); } catch (e) { nonCodQrErr = e; }
    assert(nonCodQrErr?.code === 'NON_COD_ORDER_REJECTED', 'Rejects QR fallback for non-COD (UPI) orders');

    // Wrong order state rejected
    const codPendingOid = seedCheckoutOrder({ status: 'pending', rider: riderId.toString(), payment: { method: 'COD', status: 'pending', depositStatus: 'not_collected', razorpay: {} } });
    let wrongStateErr = null;
    try { await generateCodQrFallback({ orderId: codPendingOid, riderId: riderOid }, qrDeps); } catch (e) { wrongStateErr = e; }
    assert(wrongStateErr?.code === 'INVALID_ORDER_STATUS', 'Rejects QR fallback when order is not out_for_delivery');

    // Eligible COD order generates exact amount QR + duplicate prevented
    const qrGen1 = await generateCodQrFallback({ orderId: codOid, riderId: riderOid }, qrDeps);
    const qrGen2 = await generateCodQrFallback({ orderId: codOid, riderId: riderOid }, qrDeps);
    assert(qrGen1.isExisting === false && qrGen1.data.amount === 250 && qrGen2.isExisting === true && qrCreatedCount === 1, 'Generates COD QR fallback with exact amount and prevents duplicate active QRs');

    // Paid COD QR blocks collect-cod and allows delivered via Express routes
    await processRazorpayWebhook(
      {
        eventId: 'evt_cod_qr_paid',
        payload: {
          event: 'qr_code.credited',
          payload: {
            payment: { entity: { id: 'pay_cod_qr_1', amount: 25000, currency: 'INR', status: 'captured', captured: true } },
            qr_code: { entity: { id: 'qr_cod_1', status: 'closed', close_reason: 'payment_completed' } }
          }
        }
      },
      { OrderModel: store.OrderModel, UserModel: store.UserModel, PaymentAttemptModel: store.PaymentAttemptModel, WebhookEventModel: store.WebhookEventModel, startSession: store.startSession }
    );

    const paidCodOrder = store.state.orders.find((o) => o._id === codOid);
    assert(paidCodOrder.payment.method === 'COD' && paidCodOrder.payment.status === 'paid' && paidCodOrder.payment.depositStatus === 'not_applicable', 'QR webhook marks COD order paid with depositStatus=not_applicable');

    const riderToken = jwt.sign({ sub: riderId.toString() }, process.env.JWT_SECRET);
    Order.findById = async (id) => {
      const found = store.state.orders.find((o) => String(o._id) === String(id));
      if (!found) return null;
      return Object.assign(found, {
        rider: store.makeOid(found.rider),
        customer: store.makeOid(found.customer),
        statusHistory: found.statusHistory || [],
        save: async () => found,
        toObject: () => ({ ...found, rider: riderId.toString(), customer: custId.toString() })
      });
    };

    Order.findOneAndUpdate = async (filter, update) => {
      const found = store.state.orders.find((o) => {
        if (filter._id && String(o._id) !== String(filter._id)) return false;
        if (filter.rider && String(o.rider) !== String(filter.rider)) return false;
        if (filter.status && o.status !== filter.status) return false;
        if (filter['payment.method'] && o.payment?.method !== filter['payment.method']) return false;
        if (filter['payment.status']?.$in && !filter['payment.status'].$in.includes(o.payment?.status)) return false;
        return true;
      });
      if (!found) return null;
      if (update?.$set) {
        for (const [k, v] of Object.entries(update.$set)) {
          const parts = k.split('.');
          let ref = found;
          for (let i = 0; i < parts.length - 1; i++) {
            if (!ref[parts[i]]) ref[parts[i]] = {};
            ref = ref[parts[i]];
          }
          ref[parts[parts.length - 1]] = v;
        }
      }
      return Object.assign(found, {
        rider: store.makeOid(found.rider),
        customer: store.makeOid(found.customer),
        statusHistory: found.statusHistory || [],
        save: async () => found,
        toObject: () => ({ ...found, rider: riderId.toString(), customer: custId.toString() })
      });
    };

    const collectAfterQrRes = await dispatchExpress(app, 'PATCH', `/api/orders/${codOid}/collect-cod`, {}, { authorization: `Bearer ${riderToken}` });
    assert(collectAfterQrRes.status === 400, 'Blocks PATCH /collect-cod after COD QR payment is confirmed');

    const deliverAfterQrRes = await dispatchExpress(app, 'PATCH', `/api/orders/${codOid}/delivered`, {}, { authorization: `Bearer ${riderToken}` });
    assert(deliverAfterQrRes.status === 200 && paidCodOrder.status === 'delivered', 'Allows PATCH /delivered for QR-paid COD order');

    // Payment status endpoint check
    const statusForRider = await getOrderPaymentStatus({ orderId: codOid, requester: { _id: riderOid, role: 'rider' } }, qrDeps);
    assert(statusForRider.status === 'paid' && statusForRider.canUseQrFallback === false && statusForRider.isEligibleForFulfillment === true, 'getOrderPaymentStatus returns accurate flags and status');
  } catch (err) {
    console.error('Fatal test error:', err);
    failCount++;
  } finally {
    mongoose.startSession = origStartSession;
    User.findById = origUserFindById;
    User.findByIdAndUpdate = origUserFindByIdAndUpdate;
    User.findOneAndUpdate = origUserFindOneAndUpdate;
    Product.find = origProductFind;
    Product.findOneAndUpdate = origProductFindOneAndUpdate;
    Shop.findById = origShopFindById;
    Shop.find = origShopFind;
    Town.findById = origTownFindById;
    Order.create = origOrderCreate;
    Order.findById = origOrderFindById;
    Order.findOneAndUpdate = origOrderFindOneAndUpdate;
    deliveryPricingService.calculateDeliveryFee = origCalcFee;
    process.env.JWT_SECRET = prevEnv.JWT_SECRET;
    process.env.RAZORPAY_KEY_ID = prevEnv.RAZORPAY_KEY_ID;
    process.env.RAZORPAY_KEY_SECRET = prevEnv.RAZORPAY_KEY_SECRET;
    process.env.RAZORPAY_WEBHOOK_SECRET = prevEnv.RAZORPAY_WEBHOOK_SECRET;

    console.log('\n====================================================');
    console.log(`PHASE 3 PAYMENT LIFECYCLE TESTS: ${passCount} passed, ${failCount} failed`);
    console.log('====================================================');
    process.exit(failCount > 0 ? 1 : 0);
  }
}

runTests();
