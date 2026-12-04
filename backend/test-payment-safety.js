const { PassThrough } = require('stream');
const express = require('express');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');

const Order = require('./src/models/Order');
const User = require('./src/models/User');
const Product = require('./src/models/Product');
const Shop = require('./src/models/Shop');
const Town = require('./src/models/Town');
const PaymentAttempt = require('./src/models/PaymentAttempt');
const deliveryPricingService = require('./src/services/deliveryPricingService');
const ordersRouter = require('./src/routes/orders');
const {
  expireSingleAwaitingPaymentOrder,
  sweepExpiredCheckoutOrders
} = require('./src/services/checkoutExpiryService');
const {
  reconcileQrWithRazorpay,
  createCheckoutRazorpayOrder,
  verifyCheckoutPayment
} = require('./src/services/orderPaymentService');
const { processRazorpayWebhook } = require('./src/services/razorpayWebhookProcessor');

console.log('=== STARTING JESFI PHASE 3.2 PAYMENT SAFETY TEST SUITE ===\n');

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

function dispatchExpress(app, method, pathUrl, bodyObj = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = new PassThrough();
    const buf = bodyObj !== null ? Buffer.from(JSON.stringify(bodyObj), 'utf8') : Buffer.alloc(0);

    req.method = method;
    req.url = pathUrl;
    req.originalUrl = pathUrl;
    req.headers = Object.fromEntries(
      Object.entries({
        ...(bodyObj !== null ? { 'content-type': 'application/json' } : {}),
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

async function runTests() {
  const prevJwt = process.env.JWT_SECRET;
  const prevRzpId = process.env.RAZORPAY_KEY_ID;
  const prevRzpSecret = process.env.RAZORPAY_KEY_SECRET;
  process.env.JWT_SECRET = 'phase32_safety_test_jwt_secret_32chars';
  process.env.RAZORPAY_KEY_ID = 'rzp_test_key_id';
  process.env.RAZORPAY_KEY_SECRET = 'rzp_test_key_secret';

  const origStartSession = mongoose.startSession;
  const origUserFindById = User.findById;
  const origUserFindByIdAndUpdate = User.findByIdAndUpdate;
  const origUserFindOneAndUpdate = User.findOneAndUpdate;
  const origProductFind = Product.find;
  const origProductFindByIdAndUpdate = Product.findByIdAndUpdate;
  const origProductFindOneAndUpdate = Product.findOneAndUpdate;
  const origShopFindById = Shop.findById;
  const origShopFind = Shop.find;
  const origTownFindById = Town.findById;
  const origOrderCreate = Order.create;
  const origOrderFindById = Order.findById;
  const origOrderFind = Order.find;
  const origOrderFindOneAndUpdate = Order.findOneAndUpdate;
  const origOrderCountDocs = Order.countDocuments;
  const origOrderAgg = Order.aggregate;
  const origAttemptUpdateMany = PaymentAttempt.updateMany;
  const origAttemptFindOne = PaymentAttempt.findOne;
  const origCalcFee = deliveryPricingService.calculateDeliveryFee;

  try {
    // -----------------------------------------------------------------------
    // Shared In-Memory DB with Transaction Support
    // -----------------------------------------------------------------------
    const townId = new mongoose.Types.ObjectId();
    const shopId = new mongoose.Types.ObjectId();
    const cust1Id = new mongoose.Types.ObjectId();
    const cust2Id = new mongoose.Types.ObjectId();
    const riderId = new mongoose.Types.ObjectId();
    const managerId = new mongoose.Types.ObjectId();
    const adminId = new mongoose.Types.ObjectId();
    const prodAId = new mongoose.Types.ObjectId();
    const prodBId = new mongoose.Types.ObjectId();

    const dbState = {
      users: [
        { _id: cust1Id, name: 'Cust1', phone: '9000000001', role: 'customer', isActive: true, coins: 20 },
        { _id: cust2Id, name: 'Cust2', phone: '9000000002', role: 'customer', isActive: true, coins: 10 },
        { _id: riderId, name: 'Rider1', phone: '9000000003', role: 'rider', isActive: true, town: townId },
        { _id: managerId, name: 'Manager1', phone: '9000000004', role: 'shop_manager', isActive: true, shop: shopId, town: townId },
        { _id: adminId, name: 'Admin1', phone: '9000000005', role: 'super_admin', isActive: true }
      ],
      products: [
        { _id: prodAId, name: 'Last Unit Milk', price: 60, retailPrice: 60, costPrice: 50, wholesalePrice: 50, stock: 1, isAvailable: true },
        { _id: prodBId, name: 'Out Of Stock Bread', price: 40, retailPrice: 40, costPrice: 30, wholesalePrice: 30, stock: 0, isAvailable: true }
      ],
      orders: [],
      attempts: [],
      webhooks: []
    };

    const mockTown = { _id: townId, name: 'Mangaldai', district: 'Darrang', isActive: true, location: { coordinates: [92.03, 26.44] }, serviceRadiusKm: 10 };
    const mockShop = { _id: shopId, name: 'Darrang Fresh', category: 'Grocery', address: 'Main Rd', phone: '9876543210', isActive: true, isOpen: true, isAcceptingOrders: true, town: mockTown, location: { coordinates: [92.03, 26.44] } };
    dbState.products.forEach((p) => { p.shop = mockShop; });

    let txSnapshot = null;
    const cloneSimple = (x) => JSON.parse(JSON.stringify(x));

    mongoose.startSession = async () => {
      let active = false;
      return {
        inTransaction: () => active,
        startTransaction: () => {
          txSnapshot = {
            users: dbState.users.map((u) => ({ ...u })),
            products: dbState.products.map((p) => ({ ...p })),
            orders: cloneSimple(dbState.orders),
            attempts: cloneSimple(dbState.attempts),
            webhooks: cloneSimple(dbState.webhooks)
          };
          active = true;
        },
        withTransaction: async (fn) => {
          txSnapshot = {
            users: dbState.users.map((u) => ({ ...u })),
            products: dbState.products.map((p) => ({ ...p })),
            orders: cloneSimple(dbState.orders),
            attempts: cloneSimple(dbState.attempts),
            webhooks: cloneSimple(dbState.webhooks)
          };
          active = true;
          try {
            await fn();
            txSnapshot = null;
            active = false;
          } catch (e) {
            if (txSnapshot) {
              dbState.users = txSnapshot.users;
              dbState.products = txSnapshot.products;
              dbState.orders = txSnapshot.orders;
              dbState.attempts = txSnapshot.attempts;
              dbState.webhooks = txSnapshot.webhooks;
              txSnapshot = null;
            }
            active = false;
            throw e;
          }
        },
        commitTransaction: async () => { txSnapshot = null; active = false; },
        abortTransaction: async () => {
          if (txSnapshot) {
            dbState.users = txSnapshot.users;
            dbState.products = txSnapshot.products;
            dbState.orders = txSnapshot.orders;
            dbState.attempts = txSnapshot.attempts;
            dbState.webhooks = txSnapshot.webhooks;
            txSnapshot = null;
          }
          active = false;
        },
        endSession: async () => { active = false; }
      };
    };

    function wrapOrderInstance(raw) {
      if (!raw) return null;
      const oidStr = String(raw._id);
      const custStr = String(raw.customer?._id || raw.customer);
      const riderStr = raw.rider ? String(raw.rider?._id || raw.rider) : null;
      const shopStr = String(raw.shop?._id || raw.shop || shopId);
      const townStr = String(raw.town?._id || raw.town || townId);

      const makeRef = (s) => ({ toString: () => s, toJSON: () => s, equals: (o) => String(o?._id || o) === s });

      const wrapped = {
        ...raw,
        _id: makeRef(oidStr),
        customer: makeRef(custStr),
        rider: riderStr ? makeRef(riderStr) : null,
        shop: makeRef(shopStr),
        town: makeRef(townStr),
        statusHistory: raw.statusHistory || [],
        populate: async () => wrapped,
        toObject: () => cloneSimple({ ...wrapped, _id: oidStr, customer: custStr, rider: riderStr, shop: shopStr, town: townStr }),
        save: async () => {
          const plain = wrapped.toObject();
          const idx = dbState.orders.findIndex((o) => String(o._id) === oidStr);
          if (idx >= 0) dbState.orders[idx] = plain;
          else dbState.orders.push(plain);
          return wrapped;
        }
      };
      return wrapped;
    }

    User.findById = (id) => {
      const u = dbState.users.find((x) => String(x._id) === String(id)) || null;
      return {
        populate: () => ({ populate: async () => u }),
        select: () => ({
          lean: async () => u,
          session: async () => u
        })
      };
    };
    User.findByIdAndUpdate = (id, update) => {
      const u = dbState.users.find((x) => String(x._id) === String(id));
      if (u && update?.$inc?.coins) u.coins += update.$inc.coins;
      if (u && update?.$set?.coins !== undefined) u.coins = update.$set.coins;
      return { select: () => ({ lean: async () => u }), catch: () => Promise.resolve(u) };
    };
    User.findOneAndUpdate = async (filter, update) => {
      const u = dbState.users.find((x) => String(x._id) === String(filter._id));
      if (!u) return null;
      if (filter.coins?.$gte !== undefined && u.coins < filter.coins.$gte) return null;
      if (update?.$inc?.coins) u.coins += update.$inc.coins;
      return u;
    };

    Product.find = (filter) => ({
      populate: async () => {
        const ids = (filter?._id?.$in || []).map(String);
        return dbState.products.filter((p) => ids.includes(String(p._id)));
      }
    });
    Product.findOneAndUpdate = async (filter, update) => {
      const p = dbState.products.find((x) => String(x._id) === String(filter._id));
      if (!p) return null;
      if (filter.isAvailable !== undefined && p.isAvailable !== filter.isAvailable) return null;
      if (filter.stock?.$gte !== undefined && p.stock < filter.stock.$gte) return null;
      if (update?.$inc?.stock) p.stock += update.$inc.stock;
      return p;
    };
    Product.findByIdAndUpdate = async (id, update) => {
      const p = dbState.products.find((x) => String(x._id) === String(id));
      if (p && update?.$inc?.stock) p.stock += update.$inc.stock;
      return p;
    };

    Shop.findById = () => ({ populate: () => ({ lean: async () => mockShop }) });
    Shop.find = (q) => ({
      populate: () => ({ lean: async () => [mockShop] }),
      select: () => ({ lean: async () => [mockShop] })
    });
    Town.findById = () => ({ lean: async () => mockTown });
    deliveryPricingService.calculateDeliveryFee = async () => ({ distanceKm: 2, ratePerKm: 8, deliveryFee: 16, provider: 'mock_route' });

    Order.create = async (input) => {
      const arr = Array.isArray(input) ? input : [input];
      const created = arr.map((item) => {
        const doc = new Order(item);
        const err = doc.validateSync();
        if (err) throw err;
        const plain = doc.toObject();
        dbState.orders.push(plain);
        return wrapOrderInstance(plain);
      });
      return Array.isArray(input) ? created : created[0];
    };
    Order.findById = (id) => {
      const found = dbState.orders.find((o) => String(o._id) === String(id)) || null;
      const wrapped = wrapOrderInstance(found);
      return {
        session: async () => wrapped,
        then: (resolve) => resolve(wrapped)
      };
    };
    Order.findOneAndUpdate = async (filter, update) => {
      const idx = dbState.orders.findIndex((o) => {
        if (filter._id && String(o._id) !== String(filter._id)) return false;
        if (filter.rider && String(o.rider) !== String(filter.rider)) return false;
        if (filter.status && o.status !== filter.status) return false;
        if (filter['payment.method'] && o.payment?.method !== filter['payment.method']) return false;
        if (filter['payment.status'] && typeof filter['payment.status'] === 'string' && o.payment?.status !== filter['payment.status']) return false;
        if (filter['payment.status']?.$in && !filter['payment.status'].$in.includes(o.payment?.status)) return false;
        return true;
      });
      if (idx < 0) return null;
      const target = dbState.orders[idx];
      if (update?.$set) {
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
      return wrapOrderInstance(target);
    };
    function matchesFilter(doc, filter = {}) {
      for (const [k, cond] of Object.entries(filter)) {
        if (k === '$and') {
          if (!Array.isArray(cond) || !cond.every((sub) => matchesFilter(doc, sub))) return false;
          continue;
        }
        if (k === '$or') {
          if (!Array.isArray(cond) || !cond.some((sub) => matchesFilter(doc, sub))) return false;
          continue;
        }
        const val = k.split('.').reduce((acc, part) => (acc !== undefined && acc !== null ? acc[part] : undefined), doc);
        if (cond && typeof cond === 'object' && !(cond instanceof mongoose.Types.ObjectId) && !(cond instanceof Date)) {
          if (cond.$ne !== undefined && String(val) === String(cond.$ne)) return false;
          if (cond.$in !== undefined) {
            const list = cond.$in.map(String);
            if (Array.isArray(val)) {
              if (!val.some((v) => list.includes(String(v)))) return false;
            } else if (!list.includes(String(val))) {
              return false;
            }
          }
          if (cond.$lte !== undefined && (!val || new Date(val) > cond.$lte)) return false;
          if (cond.$regex !== undefined) {
            const re = new RegExp(cond.$regex, cond.$options || '');
            if (!re.test(String(val || ''))) return false;
          }
        } else {
          if (Array.isArray(val)) {
            if (!val.some((v) => String(v) === String(cond))) return false;
          } else if (String(val) !== String(cond)) {
            return false;
          }
        }
      }
      return true;
    }

    Order.find = (filter = {}) => {
      const matches = () => dbState.orders.filter((o) => matchesFilter(o, filter));
      const chain = {
        select: () => chain,
        limit: () => chain,
        lean: async () => matches(),
        populate: () => chain,
        sort: () => chain,
        skip: () => chain,
        then: (resolve) => resolve(matches())
      };
      return chain;
    };
    Order.countDocuments = async (filter = {}) => dbState.orders.filter((o) => matchesFilter(o, filter)).length;
    Order.aggregate = async (pipeline) => {
      const hasNeAwaiting = JSON.stringify(pipeline).includes('awaiting_payment');
      const filtered = hasNeAwaiting ? dbState.orders.filter((o) => o.status !== 'awaiting_payment') : dbState.orders;
      const map = {};
      for (const o of filtered) map[o.status] = (map[o.status] || 0) + 1;
      return Object.entries(map).map(([k, count]) => ({ _id: k, count }));
    };

    PaymentAttempt.updateMany = async (filter, update) => {
      for (const a of dbState.attempts) {
        if (filter.order && String(a.order) !== String(filter.order)) continue;
        if (filter.razorpayPaymentId && a.razorpayPaymentId !== filter.razorpayPaymentId) continue;
        if (filter.razorpayQrCodeId && a.razorpayQrCodeId !== filter.razorpayQrCodeId) continue;
        if (filter.flowType && a.flowType !== filter.flowType) continue;
        if (filter.status && typeof filter.status === 'string' && a.status !== filter.status) continue;
        if (filter.status?.$in && !filter.status.$in.includes(a.status)) continue;
        if (update?.$set) Object.assign(a, update.$set);
      }
      return { modifiedCount: 1 };
    };
    PaymentAttempt.findOne = (filter) => {
      const found = dbState.attempts.find((a) => {
        if (filter.razorpayOrderId) return a.razorpayOrderId === filter.razorpayOrderId;
        if (filter.razorpayQrCodeId) return a.razorpayQrCodeId === filter.razorpayQrCodeId;
        if (filter.razorpayPaymentId) return a.razorpayPaymentId === filter.razorpayPaymentId;
        if (filter.order) return String(a.order) === String(filter.order);
        return false;
      }) || null;
      const wrappedAttempt = found
        ? Object.assign(found, {
            save: async () => {
              const idx = dbState.attempts.findIndex((a) => String(a._id) === String(found._id));
              if (idx >= 0) dbState.attempts[idx] = found;
              return found;
            }
          })
        : null;
      return { session: async () => wrappedAttempt, sort: async () => wrappedAttempt };
    };

    const app = express();
    app.use(express.json());
    app.use('/api/orders', ordersRouter);

    const cust1Token = jwt.sign({ sub: cust1Id.toString() }, process.env.JWT_SECRET);
    const cust2Token = jwt.sign({ sub: cust2Id.toString() }, process.env.JWT_SECRET);
    const managerToken = jwt.sign({ sub: managerId.toString() }, process.env.JWT_SECRET);
    const adminToken = jwt.sign({ sub: adminId.toString() }, process.env.JWT_SECRET);
    const riderToken = jwt.sign({ sub: riderId.toString() }, process.env.JWT_SECRET);

    // -----------------------------------------------------------------------
    // 1. P2: Atomic UPI Inventory Reservation & Rollback
    // -----------------------------------------------------------------------
    console.log('1. Testing Atomic UPI Inventory Reservation & Rollback...');

    // 1a. Partial multi-product reservation rollback (Prod A stock=1, Prod B stock=0)
    const partialFailRes = await dispatchExpress(app, 'POST', '/api/orders', {
      shopId: shopId.toString(),
      items: [
        { productId: prodAId.toString(), quantity: 1 },
        { productId: prodBId.toString(), quantity: 1 }
      ],
      address: 'Ward 1',
      deliveryLocation: { lat: 26.45, lng: 92.04 },
      paymentMethod: 'UPI',
      applyCoins: true,
      coinsToRedeem: 5
    }, { authorization: `Bearer ${cust1Token}` });
    assert(partialFailRes.status === 400 && dbState.products[0].stock === 1 && dbState.users[0].coins === 20, 'Partial multi-product UPI reservation rolls back Prod A stock and coins');

    // 1b. Two customers competing for last 1 unit of Prod A
    const [race1, race2] = await Promise.all([
      dispatchExpress(app, 'POST', '/api/orders', {
        shopId: shopId.toString(),
        items: [{ productId: prodAId.toString(), quantity: 1 }],
        address: 'Ward 1',
        deliveryLocation: { lat: 26.45, lng: 92.04 },
        paymentMethod: 'UPI',
        applyCoins: true,
        coinsToRedeem: 5
      }, { authorization: `Bearer ${cust1Token}` }),
      dispatchExpress(app, 'POST', '/api/orders', {
        shopId: shopId.toString(),
        items: [{ productId: prodAId.toString(), quantity: 1 }],
        address: 'Ward 2',
        deliveryLocation: { lat: 26.45, lng: 92.04 },
        paymentMethod: 'UPI'
      }, { authorization: `Bearer ${cust2Token}` })
    ]);
    const winCount = [race1, race2].filter((r) => r.status === 201).length;
    const loseCount = [race1, race2].filter((r) => r.status === 400).length;
    assert(winCount === 1 && loseCount === 1 && dbState.products[0].stock === 0, 'Only 1 customer reserves the last unit for UPI; second fails with 400');

    const winnerOrder = dbState.orders[0];
    assert(winnerOrder.inventory.reserved === true && Boolean(winnerOrder.paymentExpiresAt), 'Winning UPI order sets inventory.reserved=true and 15-min paymentExpiresAt');

    // 1c. Shop confirm does NOT double-decrement pre-reserved UPI stock
    winnerOrder.status = 'pending';
    winnerOrder.payment.status = 'paid';
    const confirmRes = await dispatchExpress(app, 'PATCH', `/api/orders/${winnerOrder._id}/confirm`, {}, { authorization: `Bearer ${managerToken}` });
    assert(confirmRes.status === 200 && dbState.products[0].stock === 0 && dbState.orders[0].status === 'confirmed', 'Shop confirmation skips re-decrementing pre-reserved UPI stock');

    // -----------------------------------------------------------------------
    // 2. P1: Paid Order Cancellation & Refund Tracking (Customer, Shop, Admin, QR-paid COD)
    // -----------------------------------------------------------------------
    console.log('\n2. Testing Paid Order Cancellation & Refund Tracking...');

    // 2a. Shop cancels paid UPI order -> restores stock + flags requiresRefund + refundStatus='pending_manual'
    const shopCancelRes = await dispatchExpress(app, 'PATCH', `/api/orders/${winnerOrder._id}/cancel`, { reason: 'Store closing early' }, { authorization: `Bearer ${managerToken}` });
    assert(shopCancelRes.status === 200 && dbState.products[0].stock === 1 && dbState.orders[0].payment.refundStatus === 'pending_manual', 'Shop cancelling paid UPI order restores stock and flags refundStatus=pending_manual');

    // 2b. Repeated cancellation does not duplicate refund or stock restoration
    const dupCancelRes = await dispatchExpress(app, 'PATCH', `/api/orders/${winnerOrder._id}/cancel`, { reason: 'Duplicate' }, { authorization: `Bearer ${managerToken}` });
    assert(dupCancelRes.status === 400 && dbState.products[0].stock === 1, 'Repeated cancellation is rejected and does not double-restore stock');

    // 2c. Customer cancels paid UPI order in pending status
    const custPaidOid = new mongoose.Types.ObjectId();
    dbState.orders.push({
      _id: custPaidOid,
      customer: cust1Id,
      shop: shopId,
      town: townId,
      status: 'pending',
      totalAmount: 100,
      items: [{ product: prodAId, quantity: 1, name: 'Last Unit Milk', price: 60 }],
      inventory: { reserved: true, restored: false },
      payment: { method: 'UPI', status: 'paid', depositStatus: 'not_applicable', refundStatus: 'none', razorpay: { paymentId: 'pay_cust_cancel', amountPaise: 10000 } }
    });
    dbState.attempts.push({ _id: 'att_cust_cancel', order: custPaidOid, razorpayPaymentId: 'pay_cust_cancel', status: 'paid', requiresRefund: false });
    dbState.products[0].stock = 0;

    const custCancelRes = await dispatchExpress(app, 'PATCH', `/api/orders/${custPaidOid}/cancel`, { reason: 'Changed mind' }, { authorization: `Bearer ${cust1Token}` });
    assert(custCancelRes.status === 200 && dbState.orders.find((o) => String(o._id) === String(custPaidOid)).payment.refundStatus === 'pending_manual', 'Customer cancelling paid pending order flags refundStatus=pending_manual');
    assert(dbState.attempts.find((a) => a._id === 'att_cust_cancel').requiresRefund === true && dbState.products[0].stock === 1, 'Sets PaymentAttempt.requiresRefund=true and restores stock');

    // 2d. Admin cancels QR-paid COD order
    const qrPaidCodOid = new mongoose.Types.ObjectId();
    dbState.orders.push({
      _id: qrPaidCodOid,
      customer: cust1Id,
      shop: shopId,
      town: townId,
      rider: riderId,
      status: 'out_for_delivery',
      totalAmount: 150,
      items: [{ product: prodAId, quantity: 1, name: 'Last Unit Milk', price: 60 }],
      inventory: { reserved: true, restored: false },
      payment: { method: 'COD', status: 'paid', depositStatus: 'not_applicable', refundStatus: 'none', razorpay: { qrCodeId: 'qr_paid_cancel', paymentId: 'pay_qr_cancel', amountPaise: 15000 } }
    });
    dbState.attempts.push({ _id: 'att_qr_cancel', order: qrPaidCodOid, razorpayPaymentId: 'pay_qr_cancel', status: 'paid', requiresRefund: false });

    const adminCancelRes = await dispatchExpress(app, 'PATCH', `/api/orders/${qrPaidCodOid}/cancel`, { reason: 'Customer unreachable' }, { authorization: `Bearer ${adminToken}` });
    assert(adminCancelRes.status === 200 && dbState.orders.find((o) => String(o._id) === String(qrPaidCodOid)).payment.refundStatus === 'pending_manual', 'Admin cancelling QR-paid COD order flags refundStatus=pending_manual');
    assert(dbState.attempts.find((a) => a._id === 'att_qr_cancel').requiresRefund === true, 'QR-paid COD cancellation sets PaymentAttempt.requiresRefund=true');

    // -----------------------------------------------------------------------
    // 3. P3: Abandoned UPI Checkout Expiry & Retry Safety
    // -----------------------------------------------------------------------
    console.log('\n3. Testing Abandoned UPI Checkout Expiry...');
    dbState.users[1].coins = 10; // cust2 has 10 coins
    dbState.products[0].stock = 1;

    const expOid = new mongoose.Types.ObjectId();
    dbState.orders.push({
      _id: expOid,
      customer: cust2Id,
      shop: shopId,
      town: townId,
      status: 'awaiting_payment',
      paymentExpiresAt: new Date(Date.now() - 60000), // expired 1 min ago
      coinsApplied: 5,
      coinsEarned: 2,
      coinsCredited: false,
      coinsReversed: false,
      totalAmount: 71,
      items: [{ product: prodAId, quantity: 1, name: 'Last Unit Milk', price: 60 }],
      inventory: { reserved: true, restored: false },
      payment: { method: 'UPI', status: 'pending', depositStatus: 'not_applicable', refundStatus: 'none', razorpay: { razorpayOrderId: 'order_exp_1' } }
    });
    dbState.products[0].stock = 0; // reserved by expOid
    dbState.users[1].coins = 5; // 5 deducted at order creation
    dbState.attempts.push({ _id: 'att_exp_1', order: expOid, flowType: 'CHECKOUT_ORDER', razorpayOrderId: 'order_exp_1', amountPaise: 7100, status: 'created', requiresRefund: false });

    const sweepRes = await sweepExpiredCheckoutOrders({}, {
      OrderModel: Order,
      ProductModel: Product,
      UserModel: User,
      PaymentAttemptModel: PaymentAttempt,
      startSession: mongoose.startSession
    });
    const expOrderAfter = dbState.orders.find((o) => String(o._id) === String(expOid));
    assert(sweepRes.expiredCount === 1 && expOrderAfter.status === 'cancelled' && expOrderAfter.payment.status === 'expired', 'Expired awaiting_payment order transitions to cancelled + payment.expired');
    assert(dbState.products[0].stock === 1 && dbState.users[1].coins === 10 && expOrderAfter.coinsReversed === true, 'Expiry restores reserved stock and applied coins exactly once');

    // Re-running sweep is idempotent (no double coin/stock restore)
    const sweepRes2 = await sweepExpiredCheckoutOrders({}, {
      OrderModel: Order,
      ProductModel: Product,
      UserModel: User,
      PaymentAttemptModel: PaymentAttempt,
      startSession: mongoose.startSession
    });
    assert(sweepRes2.expiredCount === 0 && dbState.products[0].stock === 1 && dbState.users[1].coins === 10, 'Repeated expiry sweep does not double-restore stock or coins');

    // Retry blocked on expired order
    let retryErr = null;
    try {
      await createCheckoutRazorpayOrder({ orderId: expOid.toString(), customerId: cust2Id }, { OrderModel: Order, PaymentAttemptModel: PaymentAttempt });
    } catch (e) { retryErr = e; }
    assert(retryErr?.statusCode === 400, 'Cannot initiate Razorpay checkout on expired order');

    // Late payment after expiry flags requiresRefund without reopening order
    const latePaidOid = new mongoose.Types.ObjectId();
    dbState.orders.push({
      _id: latePaidOid,
      customer: cust2Id,
      shop: shopId,
      town: townId,
      status: 'awaiting_payment',
      paymentExpiresAt: new Date(Date.now() - 10000),
      totalAmount: 100,
      items: [],
      inventory: { reserved: true, restored: false },
      payment: { method: 'UPI', status: 'pending', depositStatus: 'not_applicable', refundStatus: 'none', razorpay: { razorpayOrderId: 'order_late_exp' } }
    });
    dbState.attempts.push({ _id: 'att_late_exp', order: latePaidOid, flowType: 'CHECKOUT_ORDER', razorpayOrderId: 'order_late_exp', amountPaise: 10000, status: 'created', requiresRefund: false });

    const lateCryptoSig = require('crypto').createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update('order_late_exp|pay_late_exp').digest('hex');
    let lateVerErr = null;
    try {
      await verifyCheckoutPayment(
        { orderId: latePaidOid.toString(), customerId: cust2Id, razorpayOrderId: 'order_late_exp', razorpayPaymentId: 'pay_late_exp', razorpaySignature: lateCryptoSig },
        {
          OrderModel: Order,
          UserModel: User,
          PaymentAttemptModel: PaymentAttempt,
          razorpayService: {
            verifyCheckoutSignature: require('./src/services/razorpayService').verifyCheckoutSignature,
            fetchPayment: async (id) => ({ id, order_id: 'order_late_exp', amount: 10000, currency: 'INR', status: 'captured' })
          }
        }
      );
    } catch (e) { lateVerErr = e; }
    const lateOrderAfter = dbState.orders.find((o) => String(o._id) === String(latePaidOid));
    assert(lateVerErr?.code === 'EXPIRED_ORDER_REQUIRES_REFUND' && lateOrderAfter.status === 'awaiting_payment' && lateOrderAfter.payment.refundStatus === 'pending_manual', 'Late payment after expiry does not confirm order and flags refundStatus=pending_manual');

    // -----------------------------------------------------------------------
    // 4. P4, P5, P6: Atomic QR Expiry, Shop Filter, & Atomic COD Collection
    // -----------------------------------------------------------------------
    console.log('\n4. Testing Atomic QR Expiry, Shop Filter, and COD Collection Concurrency...');

    // 4a. QR expiry cannot overwrite concurrent paid status
    const raceQrOid = new mongoose.Types.ObjectId();
    dbState.orders.push({
      _id: raceQrOid,
      customer: cust1Id,
      rider: riderId,
      status: 'out_for_delivery',
      totalAmount: 100,
      payment: { method: 'COD', status: 'qr_created', depositStatus: 'not_collected', razorpay: { qrCodeId: 'qr_race_1', expiresAt: new Date(Date.now() - 1000) } }
    });
    const staleProcessOrder = wrapOrderInstance(cloneSimple(dbState.orders[dbState.orders.length - 1]));
    const recRace = await reconcileQrWithRazorpay(staleProcessOrder, {
      OrderModel: Order,
      PaymentAttemptModel: PaymentAttempt,
      razorpayService: {
        fetchQrCode: async () => ({ id: 'qr_race_1', status: 'closed' }),
        fetchQrPayments: async () => {
          // Simulate webhook marking order 'paid' concurrently before expiry update runs!
          dbState.orders[dbState.orders.length - 1].payment.status = 'paid';
          return [];
        }
      }
    });
    assert(dbState.orders[dbState.orders.length - 1].payment.status === 'paid' && recRace.outcome === 'paid', 'reconcileQrWithRazorpay never overwrites concurrently confirmed paid status');

    // 4b. Shop queue blocks awaiting_payment even when ?status=awaiting_payment is requested
    const shopBypassRes = await dispatchExpress(app, 'GET', '/api/orders/shop?status=awaiting_payment', null, { authorization: `Bearer ${managerToken}` });
    assert(shopBypassRes.status === 200 && shopBypassRes.body.data.length === 0, 'GET /api/orders/shop blocks ?status=awaiting_payment bypass');

    // 4c. Atomic collect-cod works for unpaid COD and blocks QR-paid COD
    const codCashOid = new mongoose.Types.ObjectId();
    dbState.orders.push({
      _id: codCashOid,
      customer: cust1Id,
      rider: riderId,
      status: 'out_for_delivery',
      totalAmount: 90,
      payment: { method: 'COD', status: 'pending', depositStatus: 'not_collected' }
    });
    const codOkRes = await dispatchExpress(app, 'PATCH', `/api/orders/${codCashOid}/collect-cod`, {}, { authorization: `Bearer ${riderToken}` });
    assert(codOkRes.status === 200 && dbState.orders[dbState.orders.length - 1].payment.depositStatus === 'held_by_rider', 'Atomic collect-cod preserves depositStatus=held_by_rider');

    const codAgainRes = await dispatchExpress(app, 'PATCH', `/api/orders/${codCashOid}/collect-cod`, {}, { authorization: `Bearer ${riderToken}` });
    assert(codAgainRes.status === 400, 'Concurrent/duplicate collect-cod is rejected atomically');

    // -----------------------------------------------------------------------
    // 5. Phase 3.4: GET /api/orders/shop Search Filter & Authorization Regression
    // -----------------------------------------------------------------------
    console.log('\n5. Testing GET /api/orders/shop Search Filter & Authorization...');
    dbState.orders.length = 0;

    const otherShopId = new mongoose.Types.ObjectId();
    const otherTownId = new mongoose.Types.ObjectId();
    const awaitingSearchOid = new mongoose.Types.ObjectId();
    const pendingSearchOid = new mongoose.Types.ObjectId();
    const confirmedSearchOid = new mongoose.Types.ObjectId();
    const otherShopOrderOid = new mongoose.Types.ObjectId();

    dbState.orders.push(
      {
        _id: awaitingSearchOid,
        customer: cust1Id,
        customerName: 'Aarav SearchTarget',
        phone: '9111222333',
        shop: shopId,
        shops: [shopId],
        town: townId,
        status: 'awaiting_payment',
        totalAmount: 100,
        payment: { method: 'UPI', status: 'pending' }
      },
      {
        _id: pendingSearchOid,
        customer: cust1Id,
        customerName: 'Aarav SearchTarget',
        phone: '9111222333',
        shop: shopId,
        shops: [shopId],
        town: townId,
        status: 'pending',
        totalAmount: 120,
        payment: { method: 'COD', status: 'pending' }
      },
      {
        _id: confirmedSearchOid,
        customer: cust1Id,
        customerName: 'Aarav SearchTarget',
        phone: '9111222333',
        shop: shopId,
        shops: [shopId],
        town: townId,
        status: 'confirmed',
        totalAmount: 140,
        payment: { method: 'UPI', status: 'paid' }
      },
      {
        _id: otherShopOrderOid,
        customer: cust2Id,
        customerName: 'Aarav SearchTarget',
        phone: '9111222333',
        shop: otherShopId,
        shops: [otherShopId],
        town: otherTownId,
        status: 'pending',
        totalAmount: 160,
        payment: { method: 'COD', status: 'pending' }
      }
    );

    // 5a. Listing without search excludes awaiting_payment and other shop
    const listNoSearch = await dispatchExpress(app, 'GET', '/api/orders/shop', null, { authorization: `Bearer ${managerToken}` });
    const noSearchIds = (listNoSearch.body?.data || []).map((o) => String(o._id));
    assert(
      listNoSearch.status === 200 &&
      !noSearchIds.includes(String(awaitingSearchOid)) &&
      !noSearchIds.includes(String(otherShopOrderOid)) &&
      noSearchIds.includes(String(pendingSearchOid)) &&
      noSearchIds.includes(String(confirmedSearchOid)),
      'Shop listing without search excludes awaiting_payment and other shop orders'
    );

    // 5b. Search by customer name excludes awaiting_payment and other shop
    const searchByName = await dispatchExpress(app, 'GET', '/api/orders/shop?search=Aarav', null, { authorization: `Bearer ${managerToken}` });
    const nameIds = (searchByName.body?.data || []).map((o) => String(o._id));
    assert(
      searchByName.status === 200 &&
      !nameIds.includes(String(awaitingSearchOid)) &&
      !nameIds.includes(String(otherShopOrderOid)) &&
      nameIds.includes(String(pendingSearchOid)) &&
      nameIds.includes(String(confirmedSearchOid)),
      'Search by customer name excludes awaiting_payment and returns eligible orders'
    );

    // 5c. Search by customer phone excludes awaiting_payment and other shop
    const searchByPhone = await dispatchExpress(app, 'GET', '/api/orders/shop?search=9111222333', null, { authorization: `Bearer ${managerToken}` });
    const phoneIds = (searchByPhone.body?.data || []).map((o) => String(o._id));
    assert(
      searchByPhone.status === 200 &&
      !phoneIds.includes(String(awaitingSearchOid)) &&
      !phoneIds.includes(String(otherShopOrderOid)) &&
      phoneIds.length === 2,
      'Search by customer phone excludes awaiting_payment and other shop orders'
    );

    // 5d. Search by awaiting_payment order ID returns empty
    const searchByAwaitingId = await dispatchExpress(app, 'GET', `/api/orders/shop?search=${awaitingSearchOid}`, null, { authorization: `Bearer ${managerToken}` });
    assert(
      searchByAwaitingId.status === 200 && searchByAwaitingId.body?.data?.length === 0,
      'Search by order ID excludes awaiting_payment order'
    );

    // 5e. Search by eligible order ID returns that order
    const searchByEligibleId = await dispatchExpress(app, 'GET', `/api/orders/shop?search=${pendingSearchOid}`, null, { authorization: `Bearer ${managerToken}` });
    assert(
      searchByEligibleId.status === 200 &&
      searchByEligibleId.body?.data?.length === 1 &&
      String(searchByEligibleId.body.data[0]._id) === String(pendingSearchOid),
      'Search by eligible order ID returns matching order'
    );

    // 5f. Search with explicit permitted status=confirmed filters properly
    const searchConfirmedOnly = await dispatchExpress(app, 'GET', '/api/orders/shop?status=confirmed&search=Aarav', null, { authorization: `Bearer ${managerToken}` });
    assert(
      searchConfirmedOnly.status === 200 &&
      searchConfirmedOnly.body?.data?.length === 1 &&
      String(searchConfirmedOnly.body.data[0]._id) === String(confirmedSearchOid),
      'Search with explicit permitted status=confirmed returns only confirmed orders'
    );

    // 5g. Shop manager cannot retrieve another shop's order by ID via search
    const searchOtherShopId = await dispatchExpress(app, 'GET', `/api/orders/shop?search=${otherShopOrderOid}`, null, { authorization: `Bearer ${managerToken}` });
    assert(
      searchOtherShopId.status === 200 && searchOtherShopId.body?.data?.length === 0,
      'Shop manager cannot retrieve another shop order via search'
    );
  } catch (err) {
    console.error('Fatal test error:', err);
    failCount++;
  } finally {
    mongoose.startSession = origStartSession;
    User.findById = origUserFindById;
    User.findByIdAndUpdate = origUserFindByIdAndUpdate;
    User.findOneAndUpdate = origUserFindOneAndUpdate;
    Product.find = origProductFind;
    Product.findByIdAndUpdate = origProductFindByIdAndUpdate;
    Product.findOneAndUpdate = origProductFindOneAndUpdate;
    Shop.findById = origShopFindById;
    Shop.find = origShopFind;
    Town.findById = origTownFindById;
    Order.create = origOrderCreate;
    Order.findById = origOrderFindById;
    Order.find = origOrderFind;
    Order.findOneAndUpdate = origOrderFindOneAndUpdate;
    Order.countDocuments = origOrderCountDocs;
    Order.aggregate = origOrderAgg;
    PaymentAttempt.updateMany = origAttemptUpdateMany;
    PaymentAttempt.findOne = origAttemptFindOne;
    deliveryPricingService.calculateDeliveryFee = origCalcFee;
    process.env.JWT_SECRET = prevJwt;
    process.env.RAZORPAY_KEY_ID = prevRzpId;
    process.env.RAZORPAY_KEY_SECRET = prevRzpSecret;

    console.log('\n====================================================');
    console.log(`PHASE 3.2 PAYMENT SAFETY TESTS: ${passCount} passed, ${failCount} failed`);
    console.log('====================================================');
    process.exit(failCount > 0 ? 1 : 0);
  }
}

runTests();
