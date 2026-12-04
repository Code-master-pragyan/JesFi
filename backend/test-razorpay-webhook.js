const crypto = require('crypto');
const { PassThrough } = require('stream');
const express = require('express');
const mongoose = require('mongoose');

const razorpayService = require('./src/services/razorpayService');
const { createWebhooksRouter } = require('./src/routes/webhooks');
const { processRazorpayWebhook, resolveWebhookEventId } = require('./src/services/razorpayWebhookProcessor');
const ordersRouter = require('./src/routes/orders');

console.log('=== STARTING JESFI RAZORPAY UPI PHASE 2 SERVICE & WEBHOOK TEST SUITE ===\n');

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

function signBody(rawBody, secret) {
  return crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
}

function dispatchExpress(app, method, pathUrl, rawBody, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = new PassThrough();
    const buf = rawBody !== null && rawBody !== undefined
      ? (Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), 'utf8'))
      : Buffer.alloc(0);

    req.method = method;
    req.url = pathUrl;
    req.originalUrl = pathUrl;
    req.headers = Object.fromEntries(
      Object.entries({
        ...headers,
        'content-length': String(buf.length)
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
        try {
          json = JSON.parse(text);
        } catch {
          json = null;
        }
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
      if (buf.length > 0) {
        PassThrough.prototype.push.call(req, buf);
      }
      PassThrough.prototype.push.call(req, null);
    });
  });
}

/**
 * In-memory transactional store simulating Mongoose Models + ClientSession
 * with atomic commit/abort and E11000 unique index enforcement.
 */
function createInMemoryDb() {
  const state = {
    orders: [],
    attempts: [],
    webhooks: []
  };

  let snapshot = null;

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function wrapDoc(collectionKey, doc) {
    return Object.assign(doc, {
      save: async () => {
        const list = state[collectionKey];
        const idx = list.findIndex((d) => String(d._id) === String(doc._id));
        if (idx >= 0) list[idx] = doc;
        else list.push(doc);
        return doc;
      },
      toObject: () => clone(doc)
    });
  }

  function queryResult(found) {
    return {
      session: async () => found
    };
  }

  const OrderModel = {
    findById: (id) => {
      const found = state.orders.find((o) => String(o._id) === String(id)) || null;
      return queryResult(found ? wrapDoc('orders', found) : null);
    }
  };

  const PaymentAttemptModel = {
    findOne: (filter) => {
      const found =
        state.attempts.find((a) => {
          if (filter.razorpayQrCodeId !== undefined) return a.razorpayQrCodeId === filter.razorpayQrCodeId;
          if (filter.razorpayPaymentId !== undefined) return a.razorpayPaymentId === filter.razorpayPaymentId;
          return false;
        }) || null;
      return queryResult(found ? wrapDoc('attempts', found) : null);
    }
  };

  const WebhookEventModel = {
    create: async (docs) => {
      const created = [];
      for (const item of docs) {
        if (state.webhooks.some((w) => w.razorpayEventId === item.razorpayEventId)) {
          const err = new Error('E11000 duplicate key error collection: webhookevents index: razorpayEventId_1');
          err.code = 11000;
          throw err;
        }
        const doc = wrapDoc('webhooks', {
          _id: new mongoose.Types.ObjectId().toString(),
          ...clone(item)
        });
        state.webhooks.push(doc);
        created.push(doc);
      }
      return created;
    }
  };

  const startSession = async () => {
    let active = false;
    return {
      inTransaction: () => active,
      startTransaction: () => {
        snapshot = clone(state);
        active = true;
      },
      commitTransaction: async () => {
        snapshot = null;
        active = false;
      },
      abortTransaction: async () => {
        if (snapshot) {
          state.orders = snapshot.orders;
          state.attempts = snapshot.attempts;
          state.webhooks = snapshot.webhooks;
          snapshot = null;
        }
        active = false;
      },
      endSession: async () => {
        active = false;
      }
    };
  };

  return { state, OrderModel, PaymentAttemptModel, WebhookEventModel, startSession };
}

function makeQrCreditedPayload({ qrId, paymentId, amountPaise, currency = 'INR', status = 'captured', captured = true }) {
  return {
    entity: 'event',
    account_id: 'acc_test123',
    event: 'qr_code.credited',
    contains: ['payment', 'qr_code'],
    created_at: 1733250000,
    payload: {
      payment: {
        entity: {
          id: paymentId,
          entity: 'payment',
          amount: amountPaise,
          currency,
          status,
          captured,
          method: 'upi',
          vpa: 'customer@upi',
          created_at: 1733250000
        }
      },
      qr_code: {
        entity: {
          id: qrId,
          entity: 'qr_code',
          status: 'closed',
          payment_amount: amountPaise,
          payments_amount_received: amountPaise,
          close_reason: 'payment_completed'
        }
      }
    }
  };
}

async function runTests() {
  const prevEnv = {
    RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID,
    RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET,
    RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET
  };

  let server = null;

  try {
    // -----------------------------------------------------------------------
    // 1. Missing Environment Configuration
    // -----------------------------------------------------------------------
    console.log('1. Testing Missing Environment Configuration...');
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
    delete process.env.RAZORPAY_WEBHOOK_SECRET;

    let missingCredsErr = null;
    try {
      await razorpayService.createUpiQrCode({ amountPaise: 8000, name: 'Order #1' });
    } catch (e) {
      missingCredsErr = e;
    }
    assert(missingCredsErr && missingCredsErr.statusCode === 503 && missingCredsErr.code === 'RAZORPAY_CONFIG_MISSING', 'createUpiQrCode fails safely (503) when credentials are missing');

    let missingWebhookSecretErr = null;
    try {
      razorpayService.verifyWebhookSignature(Buffer.from('{}'), 'a'.repeat(64));
    } catch (e) {
      missingWebhookSecretErr = e;
    }
    assert(missingWebhookSecretErr && missingWebhookSecretErr.statusCode === 503 && missingWebhookSecretErr.code === 'RAZORPAY_WEBHOOK_SECRET_MISSING', 'verifyWebhookSignature fails safely (503) when RAZORPAY_WEBHOOK_SECRET is missing');

    // -----------------------------------------------------------------------
    // 2. Razorpay Service QR Creation, Auth Header Redaction & Error Handling
    // -----------------------------------------------------------------------
    console.log('\n2. Testing Razorpay Service (Mocked HTTP Calls)...');
    process.env.RAZORPAY_KEY_ID = 'rzp_test_dummy_id';
    process.env.RAZORPAY_KEY_SECRET = 'rzp_test_dummy_secret';
    process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec_test_secret_12345';

    let capturedReq = null;
    const mockFetchSuccess = async (url, opts) => {
      capturedReq = { url, opts, body: JSON.parse(opts.body) };
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            id: 'qr_mock_001',
            type: 'upi_qr',
            usage: 'single_use',
            fixed_amount: true,
            payment_amount: 12500,
            status: 'active',
            image_url: 'https://rzp.io/i/mockqr',
            short_url: 'https://rzp.io/i/short',
            close_by: capturedReq.body.close_by
          })
      };
    };

    const qrRes = await razorpayService.createUpiQrCode(
      {
        amountPaise: 12500,
        name: 'JesFi Order #101',
        description: 'Doorstep UPI QR Payment',
        notes: { orderId: 'order_101' },
        closeBySeconds: 600
      },
      { fetchImpl: mockFetchSuccess }
    );

    assert(capturedReq.url === 'https://api.razorpay.com/v1/payments/qr_codes', 'Calls official Razorpay QR Codes endpoint');
    assert(capturedReq.body.type === 'upi_qr' && capturedReq.body.usage === 'single_use' && capturedReq.body.fixed_amount === true, 'Sets type=upi_qr, usage=single_use, fixed_amount=true');
    assert(capturedReq.body.payment_amount === 12500, 'Sends exact integer amount in paise');
    assert(qrRes.qrCodeId === 'qr_mock_001' && qrRes.expiresAt instanceof Date, 'Parses QR ID and computes expiresAt from returned close_by');

    // Clamping close_by window [120, 7200]
    const nowSec = 1733250000;
    assert(razorpayService.computeCloseByUnix(30, nowSec) === nowSec + 120, 'Clamps close_by minimum to 120s (2 minutes)');
    assert(razorpayService.computeCloseByUnix(99999, nowSec) === nowSec + 7200, 'Clamps close_by maximum to 7200s (2 hours)');

    // Razorpay API failure (HTTP 401 / 500 / network error)
    let apiFailErr = null;
    try {
      await razorpayService.createUpiQrCode(
        { amountPaise: 12500, name: 'JesFi Order #102' },
        {
          fetchImpl: async () => ({
            ok: false,
            status: 401,
            text: async () => JSON.stringify({ error: { code: 'BAD_REQUEST_ERROR', description: 'Authentication failed' } })
          })
        }
      );
    } catch (e) {
      apiFailErr = e;
    }
    assert(apiFailErr && apiFailErr.statusCode === 502 && !String(apiFailErr.message).includes('rzp_test_dummy_secret'), 'Handles Razorpay API failure without leaking secret credentials');

    // -----------------------------------------------------------------------
    // 3. Webhook Signature Verification & Raw Request Body Preservation
    // -----------------------------------------------------------------------
    console.log('\n3. Testing Webhook HTTP Route, Signatures & Raw Body Preservation...');
    const db = createInMemoryDb();
    const emittedEvents = [];

    const orderId1 = new mongoose.Types.ObjectId().toString();
    db.state.orders.push({
      _id: orderId1,
      customer: new mongoose.Types.ObjectId().toString(),
      status: 'out_for_delivery',
      totalAmount: 125,
      payment: {
        method: 'COD',
        status: 'qr_created',
        depositStatus: 'not_collected',
        razorpay: { qrCodeId: 'qr_live_1', amountPaise: 12500 }
      }
    });
    db.state.attempts.push({
      _id: new mongoose.Types.ObjectId().toString(),
      order: orderId1,
      customer: db.state.orders[0].customer,
      razorpayQrCodeId: 'qr_live_1',
      amountPaise: 12500,
      currency: 'INR',
      status: 'active'
    });

    const app = express();
    app.use(
      '/api/webhooks',
      createWebhooksRouter({
        processRazorpayWebhook: (args) =>
          processRazorpayWebhook(args, {
            OrderModel: db.OrderModel,
            PaymentAttemptModel: db.PaymentAttemptModel,
            WebhookEventModel: db.WebhookEventModel,
            startSession: db.startSession,
            emitOrderPayment: (ord) => emittedEvents.push({ orderId: ord._id, status: ord.payment.status })
          })
      })
    );
    app.use(express.json({ limit: '1mb' }));
    app.post('/api/test-json', (req, res) => res.json({ ok: true, received: req.body }));
    app.use('/api/orders', ordersRouter);

    // Raw body with custom spacing/indentation (would break HMAC if JSON.stringify re-encoded it)
    const creditedPayload = makeQrCreditedPayload({ qrId: 'qr_live_1', paymentId: 'pay_live_1', amountPaise: 12500 });
    const rawPrettyBody = Buffer.from(JSON.stringify(creditedPayload, null, 4), 'utf8');
    const validSig = signBody(rawPrettyBody, process.env.RAZORPAY_WEBHOOK_SECRET);

    // 3a. Missing signature
    const missingSigRes = await dispatchExpress(app, 'POST', '/api/webhooks/razorpay', rawPrettyBody, {
      'Content-Type': 'application/json'
    });
    assert(missingSigRes.status === 400, 'Rejects missing X-Razorpay-Signature header with HTTP 400');

    // 3b. Invalid signature
    const invalidSigRes = await dispatchExpress(app, 'POST', '/api/webhooks/razorpay', rawPrettyBody, {
      'Content-Type': 'application/json',
      'X-Razorpay-Signature': '0'.repeat(64)
    });
    assert(invalidSigRes.status === 400, 'Rejects invalid X-Razorpay-Signature header with HTTP 400');

    // 3c. Existing JSON route still works after webhook raw-body mount
    const jsonRouteRes = await dispatchExpress(app, 'POST', '/api/test-json', JSON.stringify({ hello: 'world' }), {
      'Content-Type': 'application/json'
    });
    assert(jsonRouteRes.status === 200 && jsonRouteRes.body?.received?.hello === 'world', 'Global express.json() routes continue working normally');

    // 3d. Existing COD route remains mounted & functional (returns 401 auth required instead of 404/500)
    const codRouteRes = await dispatchExpress(app, 'PATCH', `/api/orders/${orderId1}/collect-cod`, '{}', {
      'Content-Type': 'application/json'
    });
    assert(codRouteRes.status === 401, 'Existing COD route /api/orders/:orderId/collect-cod remains intact and guarded');

    // 3e. Valid signature + raw body preservation + QR credited event
    const validRes = await dispatchExpress(app, 'POST', '/api/webhooks/razorpay', rawPrettyBody, {
      'Content-Type': 'application/json',
      'X-Razorpay-Signature': validSig,
      'X-Razorpay-Event-Id': 'evt_valid_001'
    });
    assert(validRes.status === 200 && validRes.body?.outcome === 'payment_verified_paid', 'Processes valid qr_code.credited webhook with raw body HMAC');
    assert(db.state.orders[0].payment.status === 'paid' && db.state.orders[0].payment.razorpay.paymentId === 'pay_live_1', 'Marks order payment as paid and stores Razorpay paymentId');
    assert(db.state.orders[0].payment.depositStatus === 'not_applicable', 'Keeps UPI depositStatus as not_applicable');
    assert(emittedEvents.length === 1 && emittedEvents[0].status === 'paid', 'Emits order:payment Socket.IO event after commit');

    // 3f. Duplicate event ID
    const dupEventRes = await dispatchExpress(app, 'POST', '/api/webhooks/razorpay', rawPrettyBody, {
      'Content-Type': 'application/json',
      'X-Razorpay-Signature': validSig,
      'X-Razorpay-Event-Id': 'evt_valid_001'
    });
    assert(dupEventRes.status === 200 && dupEventRes.body?.duplicate === true && dupEventRes.body?.outcome === 'duplicate_event', 'Rejects duplicate event ID idempotently without re-emitting');
    assert(emittedEvents.length === 1, 'Does not emit duplicate order:payment event on duplicate webhook');

    // -----------------------------------------------------------------------
    // 4. Edge Cases: Duplicate Payment ID, Wrong Amount, Wrong Currency, Unknown QR, Cancelled Order, Unsupported TX
    // -----------------------------------------------------------------------
    console.log('\n4. Testing Edge Cases & Guardrails...');

    // 4a. Duplicate payment ID under a new event ID
    const dupPayRes = await processRazorpayWebhook(
      { eventId: 'evt_dup_pay_002', payload: creditedPayload },
      { OrderModel: db.OrderModel, PaymentAttemptModel: db.PaymentAttemptModel, WebhookEventModel: db.WebhookEventModel, startSession: db.startSession }
    );
    assert(dupPayRes.duplicate === true && dupPayRes.outcome === 'duplicate_payment_id', 'Blocks duplicate Razorpay payment ID across different event IDs');

    // Helper to seed fresh order + attempt
    function seedAttempt(qrId, totalAmount, status = 'out_for_delivery') {
      const oid = new mongoose.Types.ObjectId().toString();
      db.state.orders.push({
        _id: oid,
        customer: new mongoose.Types.ObjectId().toString(),
        status,
        totalAmount,
        payment: {
          method: 'COD',
          status: 'qr_created',
          depositStatus: 'not_collected',
          razorpay: { qrCodeId: qrId, amountPaise: Math.round(totalAmount * 100) }
        }
      });
      db.state.attempts.push({
        _id: new mongoose.Types.ObjectId().toString(),
        order: oid,
        customer: db.state.orders[db.state.orders.length - 1].customer,
        razorpayQrCodeId: qrId,
        amountPaise: Math.round(totalAmount * 100),
        currency: 'INR',
        status: 'active',
        requiresRefund: false
      });
      return oid;
    }

    // 4b. Wrong amount
    const wrongAmtOrderId = seedAttempt('qr_wrong_amt', 100);
    const wrongAmtRes = await processRazorpayWebhook(
      { eventId: 'evt_wrong_amt', payload: makeQrCreditedPayload({ qrId: 'qr_wrong_amt', paymentId: 'pay_wrong_amt', amountPaise: 9900 }) },
      { OrderModel: db.OrderModel, PaymentAttemptModel: db.PaymentAttemptModel, WebhookEventModel: db.WebhookEventModel, startSession: db.startSession }
    );
    const wrongAmtOrder = db.state.orders.find((o) => o._id === wrongAmtOrderId);
    const wrongAmtAttempt = db.state.attempts.find((a) => a.razorpayQrCodeId === 'qr_wrong_amt');
    assert(wrongAmtRes.outcome === 'amount_mismatch' && wrongAmtOrder.payment.status !== 'paid' && wrongAmtAttempt.requiresRefund === true, 'Wrong amount does not mark order paid and flags requiresRefund');

    // 4c. Wrong currency
    const wrongCurrOrderId = seedAttempt('qr_wrong_curr', 100);
    const wrongCurrRes = await processRazorpayWebhook(
      { eventId: 'evt_wrong_curr', payload: makeQrCreditedPayload({ qrId: 'qr_wrong_curr', paymentId: 'pay_wrong_curr', amountPaise: 10000, currency: 'USD' }) },
      { OrderModel: db.OrderModel, PaymentAttemptModel: db.PaymentAttemptModel, WebhookEventModel: db.WebhookEventModel, startSession: db.startSession }
    );
    const wrongCurrOrder = db.state.orders.find((o) => o._id === wrongCurrOrderId);
    const wrongCurrAttempt = db.state.attempts.find((a) => a.razorpayQrCodeId === 'qr_wrong_curr');
    assert(wrongCurrRes.outcome === 'currency_mismatch' && wrongCurrOrder.payment.status !== 'paid' && wrongCurrAttempt.requiresRefund === true, 'Wrong currency does not mark order paid and flags requiresRefund');

    // 4d. Unknown QR ID
    const unknownQrRes = await processRazorpayWebhook(
      { eventId: 'evt_unknown_qr', payload: makeQrCreditedPayload({ qrId: 'qr_does_not_exist', paymentId: 'pay_unknown_qr', amountPaise: 10000 }) },
      { OrderModel: db.OrderModel, PaymentAttemptModel: db.PaymentAttemptModel, WebhookEventModel: db.WebhookEventModel, startSession: db.startSession }
    );
    assert(unknownQrRes.outcome === 'unknown_qr_code', 'Unknown QR ID is safely ignored without marking any order paid');

    // 4e. Cancelled order payment
    const cancelledOrderId = seedAttempt('qr_cancelled', 100, 'cancelled');
    const cancelledRes = await processRazorpayWebhook(
      { eventId: 'evt_cancelled', payload: makeQrCreditedPayload({ qrId: 'qr_cancelled', paymentId: 'pay_cancelled', amountPaise: 10000 }) },
      { OrderModel: db.OrderModel, PaymentAttemptModel: db.PaymentAttemptModel, WebhookEventModel: db.WebhookEventModel, startSession: db.startSession }
    );
    const cancelledOrder = db.state.orders.find((o) => o._id === cancelledOrderId);
    const cancelledAttempt = db.state.attempts.find((a) => a.razorpayQrCodeId === 'qr_cancelled');
    assert(cancelledRes.outcome === 'cancelled_order_requires_refund' && cancelledOrder.status === 'cancelled' && cancelledOrder.payment.status !== 'paid' && cancelledAttempt.requiresRefund === true, 'Cancelled order is not reopened/marked paid and flags requiresRefund');

    // 4f. Standalone MongoDB (transactions unsupported) fails safely with 503
    let txFailErr = null;
    try {
      await processRazorpayWebhook(
        { eventId: 'evt_no_tx', payload: creditedPayload },
        {
          OrderModel: db.OrderModel,
          PaymentAttemptModel: db.PaymentAttemptModel,
          WebhookEventModel: db.WebhookEventModel,
          startSession: async () => ({
            inTransaction: () => false,
            startTransaction: () => {
              const e = new Error('Transaction numbers are only allowed on a replica set member or mongos');
              e.code = 20;
              throw e;
            },
            abortTransaction: async () => {},
            endSession: async () => {}
          })
        }
      );
    } catch (e) {
      txFailErr = e;
    }
    assert(txFailErr && txFailErr.statusCode === 503 && txFailErr.code === 'MONGODB_TRANSACTIONS_REQUIRED', 'Fails safely (503) when MongoDB transactions are unsupported rather than using unsafe fallback');
  } catch (err) {
    console.error('Fatal test error:', err);
    failCount++;
  } finally {
    if (server) {
      await new Promise((r) => server.close(r));
    }
    process.env.RAZORPAY_KEY_ID = prevEnv.RAZORPAY_KEY_ID;
    process.env.RAZORPAY_KEY_SECRET = prevEnv.RAZORPAY_KEY_SECRET;
    process.env.RAZORPAY_WEBHOOK_SECRET = prevEnv.RAZORPAY_WEBHOOK_SECRET;

    console.log('\n====================================================');
    console.log(`PHASE 2 RAZORPAY WEBHOOK TESTS: ${passCount} passed, ${failCount} failed`);
    console.log('====================================================');
    process.exit(failCount > 0 ? 1 : 0);
  }
}

runTests();
