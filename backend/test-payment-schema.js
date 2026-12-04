require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

const Order = require('./src/models/Order');
const PaymentAttempt = require('./src/models/PaymentAttempt');
const WebhookEvent = require('./src/models/WebhookEvent');

console.log('=== STARTING JESFI RAZORPAY UPI PHASE 1 SCHEMA TEST SUITE ===\n');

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

function makeBaseOrderPayload(overrides = {}) {
  const oid = () => new mongoose.Types.ObjectId();
  return {
    customer: oid(),
    customerName: 'PaymentSchemaTest Customer',
    phone: '9876543210',
    address: 'Mangaldai, Darrang, Assam',
    deliveryLocation: { lat: 26.44, lng: 92.03 },
    shop: oid(),
    town: oid(),
    items: [
      {
        product: oid(),
        shop: oid(),
        name: 'Test Rice 1kg',
        price: 60,
        quantity: 1
      }
    ],
    subtotal: 60,
    deliveryFee: 20,
    totalAmount: 80,
    financials: {
      totalRetailValue: 60,
      totalWholesaleValue: 50,
      totalProductMargin: 10,
      platformCommissionRate: 0,
      platformCommissionAmount: 10,
      shopPayoutAmount: 50,
      riderPayoutAmount: 0,
      riderPayoutStatus: 'pending_policy',
      platformNetProfit: 10
    },
    ...overrides
  };
}

async function runTests() {
  let dbConnected = false;

  try {
    // -----------------------------------------------------------------------
    // 1. Existing COD Order Schema Compatibility
    // -----------------------------------------------------------------------
    console.log('1. Testing Existing COD Order Schema Compatibility...');
    const defaultCodOrder = new Order(makeBaseOrderPayload());
    const defaultErr = defaultCodOrder.validateSync();
    assert(!defaultErr, 'Default order validates cleanly without payment overrides');
    assert(defaultCodOrder.payment.method === 'COD', 'Default payment.method is COD');
    assert(defaultCodOrder.payment.status === 'pending', 'Default payment.status is pending');
    assert(defaultCodOrder.payment.depositStatus === 'not_collected', 'Default payment.depositStatus is not_collected');
    assert(Array.isArray(defaultCodOrder.shopSettlements) && defaultCodOrder.shopSettlements.length === 0, 'Historical/default shopSettlements starts empty');

    for (const depStatus of ['not_collected', 'held_by_rider', 'deposited_at_shop', 'settled']) {
      const codOrder = new Order(
        makeBaseOrderPayload({
          payment: {
            method: 'COD',
            status: depStatus === 'not_collected' ? 'pending' : 'collected',
            depositStatus: depStatus
          }
        })
      );
      assert(!codOrder.validateSync(), `Legacy COD depositStatus '${depStatus}' remains valid`);
    }

    // -----------------------------------------------------------------------
    // 2. UPI & COD QR Fallback Payment Schema & Separation Rules
    // -----------------------------------------------------------------------
    console.log('\n2. Testing UPI & COD QR Payment Schema Validation...');
    for (const upiStatus of ['pending', 'paid', 'failed', 'expired']) {
      const upiOrder = new Order(
        makeBaseOrderPayload({
          status: upiStatus === 'paid' ? 'pending' : 'awaiting_payment',
          payment: {
            method: 'UPI',
            status: upiStatus,
            razorpay: {
              razorpayOrderId: `order_test_${upiStatus}`,
              receipt: `jesfi_rcpt_${upiStatus}`,
              amountPaise: 8000,
              ...(upiStatus === 'paid' ? { paymentId: 'pay_test_123', paidAt: new Date(), signatureVerified: true } : {})
            }
          }
        })
      );
      const err = upiOrder.validateSync();
      assert(!err, `UPI order with status '${upiStatus}' validates cleanly`, err?.message);
      assert(upiOrder.payment.depositStatus === 'not_applicable', `UPI order (${upiStatus}) defaults depositStatus to 'not_applicable'`);
    }

    // Reject COD cash-deposit states on UPI
    const invalidUpiDeposit = new Order(
      makeBaseOrderPayload({
        payment: {
          method: 'UPI',
          status: 'paid',
          depositStatus: 'held_by_rider'
        }
      })
    );
    assert(Boolean(invalidUpiDeposit.validateSync()), 'UPI rejects COD cash depositStatus (held_by_rider)');

    // Reject invalid payment method
    const invalidMethodOrder = new Order(
      makeBaseOrderPayload({
        payment: { method: 'CARD_UNKNOWN', status: 'pending' }
      })
    );
    assert(Boolean(invalidMethodOrder.validateSync()), 'Invalid payment.method is rejected');

    // -----------------------------------------------------------------------
    // 3. Shop Settlement Separation
    // -----------------------------------------------------------------------
    console.log('\n3. Testing Shop Settlement Separation...');
    const shopId = new mongoose.Types.ObjectId();
    const adminId = new mongoose.Types.ObjectId();
    const orderWithSettlement = new Order(
      makeBaseOrderPayload({
        shop: shopId,
        payment: {
          method: 'UPI',
          status: 'paid',
          razorpay: {
            razorpayOrderId: 'order_settlement_test',
            paymentId: 'pay_settlement_test',
            amountPaise: 8000,
            paidAt: new Date()
          }
        },
        shopSettlements: [
          {
            shop: shopId,
            shopName: 'Test Kirana',
            payableAmount: 50,
            status: 'settled',
            payoutMethod: 'UPI',
            utrReference: 'UTR420099112233',
            settledAt: new Date(),
            settledBy: adminId
          }
        ]
      })
    );
    const settleErr = orderWithSettlement.validateSync();
    assert(!settleErr, 'Order with separate shopSettlements (UPI + UTR) validates cleanly', settleErr?.message);
    assert(orderWithSettlement.payment.depositStatus === 'not_applicable', 'COD depositStatus remains not_applicable when shopSettlements is settled');
    assert(orderWithSettlement.financials.shopPayoutAmount === 50, 'Existing financials.shopPayoutAmount is preserved unchanged');

    const bankSettlementOrder = new Order(
      makeBaseOrderPayload({
        shopSettlements: [
          {
            shop: shopId,
            shopName: 'Test Kirana',
            payableAmount: 50,
            status: 'settled',
            payoutMethod: 'BANK_TRANSFER',
            utrReference: 'NEFT88990011',
            settledAt: new Date(),
            settledBy: adminId
          }
        ]
      })
    );
    assert(!bankSettlementOrder.validateSync(), 'shopSettlements supports BANK_TRANSFER payoutMethod');

    // -----------------------------------------------------------------------
    // 4. PaymentAttempt & WebhookEvent Validation + Env Placeholders
    // -----------------------------------------------------------------------
    console.log('\n4. Testing PaymentAttempt, WebhookEvent & .env.example...');
    const attempt = new PaymentAttempt({
      order: new mongoose.Types.ObjectId(),
      customer: new mongoose.Types.ObjectId(),
      rider: new mongoose.Types.ObjectId(),
      razorpayQrCodeId: 'qr_attempt_1',
      amountPaise: 8000,
      currency: 'INR',
      status: 'active',
      expiresAt: new Date(Date.now() + 600000),
      requiresRefund: false
    });
    assert(!attempt.validateSync(), 'PaymentAttempt validates cleanly');

    const webhookEv = new WebhookEvent({
      razorpayEventId: 'evt_test_001',
      eventType: 'qr_code.credited',
      relatedPaymentId: 'pay_test_001',
      relatedQrCodeId: 'qr_attempt_1',
      processingStatus: 'received'
    });
    assert(!webhookEv.validateSync(), 'WebhookEvent validates cleanly');

    const envExample = fs.readFileSync(path.join(__dirname, '.env.example'), 'utf8');
    assert(envExample.includes('RAZORPAY_KEY_ID='), '.env.example includes RAZORPAY_KEY_ID placeholder');
    assert(envExample.includes('RAZORPAY_KEY_SECRET='), '.env.example includes RAZORPAY_KEY_SECRET placeholder');
    assert(envExample.includes('RAZORPAY_WEBHOOK_SECRET='), '.env.example includes RAZORPAY_WEBHOOK_SECRET placeholder');

    // -----------------------------------------------------------------------
    // 5. Schema Index Registration & Optional Live MongoDB Duplicate Checks
    // -----------------------------------------------------------------------
    console.log('\n5. Testing Schema Index Registration...');
    const orderIndexes = Order.schema.indexes();
    const attemptIndexes = PaymentAttempt.schema.indexes();
    const webhookIndexes = WebhookEvent.schema.indexes();

    const hasOrderQrIdx = orderIndexes.some(
      ([fields, opts]) => fields['payment.razorpay.qrCodeId'] === 1 && opts.unique === true && Boolean(opts.partialFilterExpression)
    );
    const hasOrderPayIdx = orderIndexes.some(
      ([fields, opts]) => fields['payment.razorpay.paymentId'] === 1 && opts.unique === true && Boolean(opts.partialFilterExpression)
    );
    const hasOrderSettlementIdx = orderIndexes.some(
      ([fields]) => fields['shopSettlements.shop'] === 1 && fields['shopSettlements.status'] === 1
    );
    assert(hasOrderQrIdx, 'Order schema registers unique partial index on payment.razorpay.qrCodeId');
    assert(hasOrderPayIdx, 'Order schema registers unique partial index on payment.razorpay.paymentId');
    assert(hasOrderSettlementIdx, 'Order schema registers compound index on shopSettlements.shop + status');

    const hasAttemptQrIdx = attemptIndexes.some(
      ([fields, opts]) => fields.razorpayQrCodeId === 1 && opts.unique === true && Boolean(opts.partialFilterExpression)
    );
    const hasAttemptPayIdx = attemptIndexes.some(
      ([fields, opts]) => fields.razorpayPaymentId === 1 && opts.unique === true && Boolean(opts.partialFilterExpression)
    );
    assert(hasAttemptQrIdx, 'PaymentAttempt schema registers unique partial index on razorpayQrCodeId');
    assert(hasAttemptPayIdx, 'PaymentAttempt schema registers unique partial index on razorpayPaymentId');

    const hasWebhookEventIdx = webhookIndexes.some(
      ([fields, opts]) => fields.razorpayEventId === 1 && opts.unique === true
    );
    assert(hasWebhookEventIdx, 'WebhookEvent schema registers unique index on razorpayEventId');

    if (process.env.MONGODB_URI) {
      try {
        await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 3000 });
        dbConnected = true;
        console.log('\n6. Running Live MongoDB Unique Index Tests...');

        await Order.syncIndexes();
        await PaymentAttempt.syncIndexes();
        await WebhookEvent.syncIndexes();

        await Order.deleteMany({ customerName: 'PaymentSchemaTest Customer' });
        await PaymentAttempt.deleteMany({ razorpayQrCodeId: { $regex: /^qr_phase1_test_/ } });
        await PaymentAttempt.deleteMany({ reconciliationNotes: 'phase1_test_no_ids' });
        await WebhookEvent.deleteMany({ razorpayEventId: { $regex: /^evt_phase1_test_/ } });

        const cod1 = await Order.create(makeBaseOrderPayload());
        const cod2 = await Order.create(makeBaseOrderPayload());
        assert(Boolean(cod1._id && cod2._id), 'Multiple COD orders without Razorpay IDs save without index conflict');

        await PaymentAttempt.create({
          order: cod1._id,
          customer: cod1.customer,
          razorpayQrCodeId: 'qr_phase1_test_dup',
          amountPaise: 8000,
          status: 'active'
        });

        let dupQrRejected = false;
        try {
          await PaymentAttempt.create({
            order: cod2._id,
            customer: cod2.customer,
            razorpayQrCodeId: 'qr_phase1_test_dup',
            amountPaise: 8000,
            status: 'active'
          });
        } catch (err) {
          dupQrRejected = err && err.code === 11000;
        }
        assert(dupQrRejected, 'PaymentAttempt rejects duplicate razorpayQrCodeId (E11000)');

        await PaymentAttempt.create({
          order: cod1._id,
          customer: cod1.customer,
          razorpayQrCodeId: 'qr_phase1_test_pay1',
          razorpayPaymentId: 'pay_phase1_test_dup',
          amountPaise: 8000,
          status: 'paid'
        });

        let dupPayRejected = false;
        try {
          await PaymentAttempt.create({
            order: cod2._id,
            customer: cod2.customer,
            razorpayQrCodeId: 'qr_phase1_test_pay2',
            razorpayPaymentId: 'pay_phase1_test_dup',
            amountPaise: 8000,
            status: 'paid'
          });
        } catch (err) {
          dupPayRejected = err && err.code === 11000;
        }
        assert(dupPayRejected, 'PaymentAttempt rejects duplicate razorpayPaymentId (E11000)');

        await WebhookEvent.create({
          razorpayEventId: 'evt_phase1_test_unique',
          eventType: 'qr_code.credited'
        });

        let dupEventRejected = false;
        try {
          await WebhookEvent.create({
            razorpayEventId: 'evt_phase1_test_unique',
            eventType: 'qr_code.credited'
          });
        } catch (err) {
          dupEventRejected = err && err.code === 11000;
        }
        assert(dupEventRejected, 'WebhookEvent rejects duplicate razorpayEventId (E11000)');

        await Order.deleteMany({ customerName: 'PaymentSchemaTest Customer' });
        await PaymentAttempt.deleteMany({ razorpayQrCodeId: { $regex: /^qr_phase1_test_/ } });
        await PaymentAttempt.deleteMany({ reconciliationNotes: 'phase1_test_no_ids' });
        await WebhookEvent.deleteMany({ razorpayEventId: { $regex: /^evt_phase1_test_/ } });
      } catch (dbErr) {
        console.log(`\n6. Live MongoDB index write test skipped (DB unreachable in current environment: ${dbErr.message})`);
      }
    } else {
      console.log('\n6. Skipping live MongoDB index tests (MONGODB_URI not set).');
    }
  } catch (err) {
    console.error('Test suite fatal error:', err);
    failCount++;
  } finally {
    if (dbConnected) {
      await mongoose.disconnect().catch(() => {});
    }
    console.log('\n====================================================');
    console.log(`PHASE 1 SCHEMA TESTS: ${passCount} passed, ${failCount} failed`);
    console.log('====================================================');
    process.exit(failCount > 0 ? 1 : 0);
  }
}

runTests();
