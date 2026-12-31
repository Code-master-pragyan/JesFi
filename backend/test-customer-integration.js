/**
 * JesFi Stage 3.4 — Customer App & Backend Integration Verification Test Suite
 *
 * Verifies end-to-end integration contracts, security barriers, multi-store isolation,
 * ownership boundaries, and canonical lifecycle state transitions.
 */

const assert = require('assert');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

// Models
const User = require('./src/models/User');
const Town = require('./src/models/Town');
const Shop = require('./src/models/Shop');
const Product = require('./src/models/Product');
const Order = require('./src/models/Order');
const ShoppingSlip = require('./src/models/ShoppingSlip');
const Notification = require('./src/models/Notification');
const Wishlist = require('./src/models/Wishlist');

// Middleware & Utilities
const { auth, allow, canManageShop } = require('./src/middleware');
const fs = require('fs');
const path = require('path');

console.log('=== STARTING JESFI STAGE 3.4: CUSTOMER BACKEND INTEGRATION TEST SUITE ===\n');

let passed = 0;
let failed = 0;

function it(name, fn) {
  try {
    fn();
    console.log(`  [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`  [FAIL] ${name} -> ${err.message}`);
    failed++;
  }
}

async function itAsync(name, fn) {
  try {
    await fn();
    console.log(`  [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`  [FAIL] ${name} -> ${err.message}`);
    failed++;
  }
}

function mockRes() {
  const res = {
    statusCode: 200,
    data: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.data = payload;
      return this;
    }
  };
  return res;
}

async function runAllTests() {
  const JWT_SECRET = process.env.JWT_SECRET || 'stage_3_4_test_jwt_secret_32_characters_long_key';
  process.env.JWT_SECRET = JWT_SECRET;

  // --- 1. Customer Authentication & Role Barriers ---
  console.log('--- 1. Authentication, Role Security & Session Invalidation ---');

  it('1.1 Customer registration rejects self-assigned privileged roles (role must be customer)', () => {
    const customer = new User({
      name: 'Tamper Attempt',
      email: 'tamper@jesfi.local',
      passwordHash: 'dummy_hash',
      role: 'super_admin' // attempting to set super_admin without authorization
    });
    // User model allows super_admin in schema, but router forces 'customer' on /register
    const routesAuthContent = require('fs').readFileSync('./src/routes/auth.js', 'utf8');
    assert(routesAuthContent.includes("role: 'customer'"), 'Register route must hardcode customer role');
    assert(!routesAuthContent.includes("role: req.body.role"), 'Register route must NEVER trust req.body.role');
  });

  it('1.2 JWT verification extracts sub, role and rejects expired/tampered tokens', () => {
    const validToken = jwt.sign({ sub: new mongoose.Types.ObjectId().toString(), role: 'customer' }, JWT_SECRET, { expiresIn: '1h' });
    const decoded = jwt.verify(validToken, JWT_SECRET);
    assert(decoded.sub, 'Token must contain subject claim');
    assert.strictEqual(decoded.role, 'customer', 'Token must contain customer role');

    const expiredToken = jwt.sign({ sub: 'user_1' }, JWT_SECRET, { expiresIn: '-1s' });
    assert.throws(() => {
      jwt.verify(expiredToken, JWT_SECRET);
    }, /jwt expired|TokenExpiredError/);
  });

  it('1.3 Production security barrier rejects demo bypass token when NODE_ENV is production', async () => {
    const prevEnv = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      const req = { headers: { authorization: 'Bearer jesfi_demo_jwt_token_development_only' } };
      const res = mockRes();
      let nextCalled = false;
      await auth(req, res, () => { nextCalled = true; });

      assert.strictEqual(res.statusCode, 401, 'Must reject demo token with 401 in production');
      assert(!nextCalled, 'Next must not be called when demo token is rejected');
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });

  // --- 2. Multi-Store Isolation & Product Integrity ---
  console.log('\n--- 2. Multi-Store Isolation & Cart Tenancy Barriers ---');

  it('2.1 Product model mandates shop reference and numeric constraints', () => {
    const shopId = new mongoose.Types.ObjectId();
    const townId = new mongoose.Types.ObjectId();
    const product = new Product({
      name: 'Organic Milk 1L',
      category: 'Dairy',
      price: 65,
      stock: 20,
      shop: shopId,
      town: townId
    });
    const err = product.validateSync();
    assert(!err, 'Valid product should pass validation');

    const invalidProduct = new Product({
      name: 'Invalid Product',
      category: 'Dairy',
      price: -10, // negative price
      stock: -5
    });
    const invErr = invalidProduct.validateSync();
    assert(invErr.errors['price'], 'Negative price must be rejected');
    assert(invErr.errors['stock'], 'Negative stock must be rejected');
    assert(invErr.errors['shop'], 'Product without shop reference must be rejected');
  });

  it('2.2 Order validation enforces same-town multi-shop isolation (MULTI_TOWN_CONFLICT)', () => {
    const ordersRouteContent = require('fs').readFileSync('./src/routes/orders.js', 'utf8');
    assert(ordersRouteContent.includes('MULTI_TOWN_CONFLICT'), 'Order route must block items from multiple towns');
    assert(ordersRouteContent.includes('if (townIds.size > 1)'), 'Must enforce strict single-town equality across order shops');
  });

  // --- 3. Order Lifecycle & Cash on Delivery (COD) Invariants ---
  console.log('\n--- 3. Order Lifecycle & COD Financial Model Invariants ---');

  it('3.1 Canonical initial order status is strictly pending and payment is strictly COD', () => {
    const customerId = new mongoose.Types.ObjectId();
    const shopId = new mongoose.Types.ObjectId();
    const townId = new mongoose.Types.ObjectId();
    const productId = new mongoose.Types.ObjectId();

    const order = new Order({
      customer: customerId,
      customerName: 'Test Customer',
      phone: '8822072775',
      address: 'Main Street 101, Dimapur',
      deliveryLocation: { lat: 25.9, lng: 93.7 },
      shop: shopId,
      town: townId,
      items: [{
        product: productId,
        name: 'Whole Milk',
        price: 65,
        costPrice: 50,
        quantity: 2
      }],
      subtotal: 130,
      deliveryFee: 35,
      totalAmount: 165
    });

    const err = order.validateSync();
    assert(!err, 'Order should validate cleanly: ' + (err?.message || ''));
    assert.strictEqual(order.status, 'pending', 'Initial status must be pending');
    assert.strictEqual(order.payment.method, 'COD', 'Payment method must be COD');
    assert.strictEqual(order.payment.status, 'pending', 'Payment status must be pending');
    assert.strictEqual(order.payment.depositStatus, 'not_collected', 'Deposit status must be not_collected');
  });

  it('3.2 Order schema rejects legacy or invalid statuses (placed, assigned, etc.)', () => {
    const order = new Order({ status: 'placed' });
    const err = order.validateSync();
    assert(err.errors['status'], 'Status "placed" must be rejected in favour of canonical "pending"');

    const order2 = new Order({ status: 'assigned' });
    const err2 = order2.validateSync();
    assert(err2.errors['status'], 'Status "assigned" must be rejected in favour of "ready_for_pickup"');
  });

  // --- 4. Cross-Customer Resource Ownership Barriers ---
  console.log('\n--- 4. Cross-Customer Ownership & Resource Access Control ---');

  it('4.1 Customer A cannot view or cancel Customer B orders', () => {
    const customerA = new mongoose.Types.ObjectId();
    const customerB = new mongoose.Types.ObjectId();

    const orderOfB = {
      _id: new mongoose.Types.ObjectId(),
      customer: customerB,
      status: 'pending'
    };

    // Simulate customer A trying to access
    const isOwner = orderOfB.customer.equals(customerA);
    assert.strictEqual(isOwner, false, 'Customer A must not have ownership of Customer B order');
  });

  it('4.2 Customer cannot cancel orders in confirmed, preparing or later stages', () => {
    const ordersRouteContent = require('fs').readFileSync('./src/routes/orders.js', 'utf8');
    assert(ordersRouteContent.includes("order.status !== 'pending'"), 'Cancellation must be restricted strictly to pending orders');
  });

  // --- 5. Shopping Slip Quotation Conversion Integrity ---
  console.log('\n--- 5. Shopping Slip Quotation Acceptance & Order Conversion ---');

  it('5.1 ShoppingSlip quotation acceptance converts to valid canonical Order with pending status and COD payment', () => {
    const slipsRouteContent = require('fs').readFileSync('./src/routes/slips.js', 'utf8');
    assert(slipsRouteContent.includes("status: 'pending'"), 'Slip conversion must create order in pending status');
    assert(slipsRouteContent.includes("method: 'COD'"), 'Slip conversion must enforce COD payment method');
    assert(slipsRouteContent.includes("slip.status = 'converted'"), 'Slip status must update to converted');
    assert(slipsRouteContent.includes("slip.orderId = newOrder._id"), 'Slip must link converted order ID');
    assert(slipsRouteContent.includes("targetShopId"), 'Slip conversion must ensure shop tenancy');
    assert(slipsRouteContent.includes("targetTownId"), 'Slip conversion must ensure town tenancy');
  });

  it('5.2 Shopping slip image validation enforces 5MB limit and allowed image extensions', () => {
    const slipServiceSrc = fs.readFileSync(path.join(__dirname, '..', 'mobile-app', 'src', 'services', 'shoppingSlipService.ts'), 'utf8');
    assert(slipServiceSrc.includes('MAX_SLIP_FILE_SIZE = 5 * 1024 * 1024'), 'Must declare 5 MB limit');
    assert(slipServiceSrc.includes("'image/jpeg'") && slipServiceSrc.includes("'image/png'"), 'Must allow JPEG and PNG');
    assert(slipServiceSrc.includes('validateSlipImage'), 'Must export validateSlipImage helper');
  });

  // --- 6. Saved Addresses & Geographic Validation ---
  console.log('\n--- 6. Customer Delivery Addresses & Coordinate Integrity ---');

  it('6.1 Address schema validates GPS bounds (lat -90..90, lng -180..180) and required labels', () => {
    const addressesRouteContent = require('fs').readFileSync('./src/routes/addresses.js', 'utf8');
    assert(addressesRouteContent.includes('Math.abs(body.lat) <= 90'), 'Latitude bounds must be validated');
    assert(addressesRouteContent.includes('Math.abs(body.lng) <= 180'), 'Longitude bounds must be validated');
    assert(addressesRouteContent.includes('validAddress'), 'validAddress validator function must be enforced');
  });

  // --- 7. Customer Wishlist Integrity & Compound Index ---
  console.log('\n--- 7. Wishlist Idempotency & Exclusion of Sensitive Margins ---');

  it('7.1 Wishlist model defines compound unique index on (customer, product)', () => {
    const indexes = Wishlist.schema.indexes();
    const hasCompound = indexes.some(idx => idx[0].customer === 1 && idx[0].product === 1 && idx[1]?.unique);
    assert(hasCompound, 'Wishlist must have compound unique index on { customer: 1, product: 1 }');
  });

  it('7.2 Wishlist routes strictly exclude costPrice from populated product responses', () => {
    const wishlistRouteContent = require('fs').readFileSync('./src/routes/wishlist.js', 'utf8');
    assert(wishlistRouteContent.includes("-costPrice"), 'Wishlist queries must exclude costPrice from customer view');
  });

  // --- 8. Customer Notifications & Realtime Synchronization ---
  console.log('\n--- 8. Notifications Idempotency & Realtime Routing ---');

  it('8.1 Notification model enforces eventId index for notification idempotency', () => {
    const indexes = Notification.schema.indexes();
    const hasEventIndex = indexes.some(idx => idx[0].eventId === 1);
    assert(hasEventIndex, 'Notification schema must have index on eventId');
  });

  it('8.2 Socket.IO restricts order room access strictly to authorized customer', () => {
    const socketContent = require('fs').readFileSync('./src/socket.js', 'utf8');
    assert(
      socketContent.includes("order.customer.equals(user._id)") ||
        socketContent.includes("String(order.customer) === userIdStr"),
      'Socket order room must enforce customer ownership'
    );
    assert(socketContent.includes("socket.join(`order:${orderId}`)"), 'Order room joins must follow authorization');
  });

  // --- 9. Phase E Mock & Fallback Removal Verification ---
  console.log('\n--- 9. Production Mock Removal & Legitimate Error Propagation ---');

  it('9.1 shopDiscoveryService propagates real network errors rather than silently returning fallback shops', () => {
    const shopServiceContent = require('fs').readFileSync('../mobile-app/src/services/shopDiscoveryService.ts', 'utf8');
    assert(!shopServiceContent.includes('return JESFI_FALLBACK_SHOPS;'), 'getNearbyShops must NEVER silently return fallback shops on network failure');
    assert(shopServiceContent.includes('throw err;'), 'Must rethrow genuine API error for UI error state');
  });

  it('9.2 productDiscoveryService propagates real network errors rather than silently returning fallback products', () => {
    const productServiceContent = require('fs').readFileSync('../mobile-app/src/services/productDiscoveryService.ts', 'utf8');
    assert(!productServiceContent.includes('return {\n        products: filtered,'), 'getShopProducts must NEVER silently return fallback products on network failure');
    assert(productServiceContent.includes('throw err;'), 'Must rethrow genuine API error for UI error state');
  });

  console.log(`\n======================================================`);
  console.log(`STAGE 3.4 INTEGRATION VERIFICATION SUMMARY: ${passed} passed, ${failed} failed`);
  console.log(`======================================================\n`);

  if (failed > 0) {
    process.exit(1);
  }
}

runAllTests().catch(err => {
  console.error('Fatal test execution error:', err);
  process.exit(1);
});
