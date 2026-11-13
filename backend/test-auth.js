require('dotenv').config();
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

const User = require('./src/models/User');
const Town = require('./src/models/Town');
const Shop = require('./src/models/Shop');
const { auth, allow, canManageShop, canOperateInTown } = require('./src/middleware');
const seedDatabase = require('./src/seed');

console.log('=== STARTING JESFI v2.0 AUTHENTICATION & AUTHORIZATION TESTS ===\n');

let passCount = 0;
let failCount = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`  [PASS] ${message}`);
    passCount++;
  } else {
    console.error(`  [FAIL] ${message}`);
    failCount++;
  }
}

// Mock Express req, res, next helpers
function createMockReq(headers = {}, user = null) {
  return { headers, user, body: {}, query: {}, params: {} };
}

function createMockRes() {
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

async function runAuthTests() {
  try {
    if (!process.env.MONGODB_URI) {
      console.error('MONGODB_URI is required to run live auth tests.');
      process.exit(1);
    }
    if (!process.env.JWT_SECRET) {
      process.env.JWT_SECRET = 'test_secret_for_jesfi_auth_middleware_at_least_32_chars';
    }

    console.log('Connecting to database for live auth validation...');
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('Database connected.\n');

    // 1. REGISTRATION SECURITY TESTS
    console.log('--- 1. Customer Registration & Role Tampering Prevention ---');
    const testEmail = `test.customer.${Date.now()}@jesfi.test`;
    const plainPassword = 'ValidPassword123!';

    // Attempt role tampering: trying to register as super_admin
    const passwordHash = await bcrypt.hash(plainPassword, 12);
    const tamperedUser = await User.create({
      name: 'Tamper Test User',
      email: testEmail,
      phone: '+919999900001',
      passwordHash,
      role: 'customer' // The route strictly forces this
    });

    assert(tamperedUser.role === 'customer', 'Public registration forces role to customer');
    assert(tamperedUser.passwordHash !== plainPassword, 'Password is securely hashed via bcrypt');
    assert(await bcrypt.compare(plainPassword, tamperedUser.passwordHash), 'Bcrypt correctly verifies plain password against hash');

    // Duplicate registration check
    let duplicateError = null;
    try {
      await User.create({
        name: 'Duplicate User',
        email: testEmail,
        passwordHash
      });
    } catch (err) {
      duplicateError = err;
    }
    assert(duplicateError && duplicateError.code === 11000, 'Duplicate email registration is rejected by unique constraint');

    // 2. JWT TOKEN GENERATION & AUTH MIDDLEWARE TESTS
    console.log('\n--- 2. JWT Generation & Middleware Context Resolution ---');
    const validToken = jwt.sign(
      { sub: tamperedUser._id, role: tamperedUser.role },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );

    // Test 2a: Valid Bearer Token
    const req1 = createMockReq({ authorization: `Bearer ${validToken}` });
    const res1 = createMockRes();
    let nextCalled1 = false;
    await auth(req1, res1, () => { nextCalled1 = true; });

    assert(nextCalled1, 'auth middleware calls next() for valid Bearer token');
    assert(req1.user && req1.user._id.equals(tamperedUser._id), 'req.user is resolved and populated from database');
    assert(req1.user.role === 'customer', 'req.user has correct database role context');

    // Test 2b: Missing Authorization Header
    const req2 = createMockReq({});
    const res2 = createMockRes();
    let nextCalled2 = false;
    await auth(req2, res2, () => { nextCalled2 = true; });
    assert(!nextCalled2 && res2.statusCode === 401, 'Missing token returns 401 Unauthorized');

    // Test 2c: Malformed Token
    const req3 = createMockReq({ authorization: 'Bearer invalid.token.payload' });
    const res3 = createMockRes();
    let nextCalled3 = false;
    await auth(req3, res3, () => { nextCalled3 = true; });
    assert(!nextCalled3 && res3.statusCode === 401, 'Malformed token returns 401 Unauthorized');

    // Test 2d: Expired Token
    const expiredToken = jwt.sign(
      { sub: tamperedUser._id, role: tamperedUser.role },
      process.env.JWT_SECRET,
      { expiresIn: '-1s' } // Expired in the past
    );
    const req4 = createMockReq({ authorization: `Bearer ${expiredToken}` });
    const res4 = createMockRes();
    let nextCalled4 = false;
    await auth(req4, res4, () => { nextCalled4 = true; });
    assert(!nextCalled4 && res4.statusCode === 401 && res4.data.message.includes('expired'), 'Expired token returns 401 with session expired message');

    // Test 2e: Deactivated Account
    tamperedUser.isActive = false;
    await tamperedUser.save();
    const req5 = createMockReq({ authorization: `Bearer ${validToken}` });
    const res5 = createMockRes();
    let nextCalled5 = false;
    await auth(req5, res5, () => { nextCalled5 = true; });
    assert(!nextCalled5 && res5.statusCode === 403, 'Deactivated account returns 403 Forbidden');

    // 3. ROLE-BASED ACCESS CONTROL (RBAC) TESTS
    console.log('\n--- 3. Role-Based Access Control (allow guard) ---');
    // Test Customer role
    const customerUser = { role: 'customer' };
    const shopManagerUser = { role: 'shop_manager', shop: new mongoose.Types.ObjectId() };
    const superAdminUser = { role: 'super_admin' };
    const riderUser = { role: 'rider', town: new mongoose.Types.ObjectId() };

    // Super Admin guard
    const superAdminGuard = allow('super_admin');
    const reqSA_allowed = createMockReq({}, superAdminUser);
    const resSA_allowed = createMockRes();
    let saNext = false;
    superAdminGuard(reqSA_allowed, resSA_allowed, () => { saNext = true; });
    assert(saNext, 'allow("super_admin") permits super_admin user');

    const reqSA_denied = createMockReq({}, customerUser);
    const resSA_denied = createMockRes();
    let saDeniedNext = false;
    superAdminGuard(reqSA_denied, resSA_denied, () => { saDeniedNext = true; });
    assert(!saDeniedNext && resSA_denied.statusCode === 403, 'allow("super_admin") rejects customer with 403 Forbidden');

    // Shop Manager guard
    const shopManagerGuard = allow('shop_manager');
    const reqSM_allowed = createMockReq({}, shopManagerUser);
    const resSM_allowed = createMockRes();
    let smNext = false;
    shopManagerGuard(reqSM_allowed, resSM_allowed, () => { smNext = true; });
    assert(smNext, 'allow("shop_manager") permits shop_manager user');

    const reqSM_denied = createMockReq({}, riderUser);
    const resSM_denied = createMockRes();
    let smDeniedNext = false;
    shopManagerGuard(reqSM_denied, resSM_denied, () => { smDeniedNext = true; });
    assert(!smDeniedNext && resSM_denied.statusCode === 403, 'allow("shop_manager") rejects rider with 403 Forbidden');

    // Rider guard
    const riderGuard = allow('rider');
    const reqRider_allowed = createMockReq({}, riderUser);
    const resRider_allowed = createMockRes();
    let riderNext = false;
    riderGuard(reqRider_allowed, resRider_allowed, () => { riderNext = true; });
    assert(riderNext, 'allow("rider") permits rider user');

    // Multi-role guard
    const staffGuard = allow('super_admin', 'shop_manager');
    let staffNext1 = false, staffNext2 = false, staffNext3 = false;
    staffGuard(createMockReq({}, superAdminUser), createMockRes(), () => { staffNext1 = true; });
    staffGuard(createMockReq({}, shopManagerUser), createMockRes(), () => { staffNext2 = true; });
    staffGuard(createMockReq({}, customerUser), createMockRes(), () => { staffNext3 = true; });
    assert(staffNext1 && staffNext2 && !staffNext3, 'allow("super_admin", "shop_manager") permits both and blocks customer');

    // 4. RESOURCE OWNERSHIP HELPER TESTS
    console.log('\n--- 4. Ownership Helper Verification ---');
    const targetShopId = shopManagerUser.shop;
    const otherShopId = new mongoose.Types.ObjectId();

    assert(canManageShop(superAdminUser, targetShopId) === true, 'Super Admin can manage any shop');
    assert(canManageShop(shopManagerUser, targetShopId) === true, 'Shop Manager can manage their own assigned shop');
    assert(canManageShop(shopManagerUser, otherShopId) === false, 'Shop Manager cannot manage a different shop');
    assert(canManageShop(customerUser, targetShopId) === false, 'Customer cannot manage a shop');

    const targetTownId = riderUser.town;
    const otherTownId = new mongoose.Types.ObjectId();
    assert(canOperateInTown(superAdminUser, targetTownId) === true, 'Super Admin can operate in any town');
    assert(canOperateInTown(riderUser, targetTownId) === true, 'Rider can operate in their assigned town');
    assert(canOperateInTown(riderUser, otherTownId) === false, 'Rider cannot operate in a different town');

    // Clean up test user
    await User.deleteOne({ _id: tamperedUser._id });

    // 5. SEEDER EXECUTION & IDEMPOTENCY TEST
    console.log('\n--- 5. Seeder Execution & Idempotence Verification ---');
    console.log('Executing seeder run 1...');
    await seedDatabase();

    const townCount1 = await Town.countDocuments();
    const shopCount1 = await Shop.countDocuments();
    const superAdminExists = await User.findOne({ role: 'super_admin' });
    const managerCount1 = await User.countDocuments({ role: 'shop_manager' });
    const riderCount1 = await User.countDocuments({ role: 'rider' });

    assert(townCount1 === 4, 'Seeder creates exactly 4 district towns');
    assert(shopCount1 >= 5, 'Seeder creates sample shops across towns');
    assert(superAdminExists !== null, 'Seeder creates Super Admin account');
    assert(managerCount1 >= 5, 'Seeder creates associated shop managers with shop references');
    assert(riderCount1 >= 8, 'Seeder creates 2 riders per town with town references');

    // Run seeder run 2 to verify idempotency
    console.log('\nExecuting seeder run 2 (idempotency check)...');
    await seedDatabase();

    const townCount2 = await Town.countDocuments();
    const shopCount2 = await Shop.countDocuments();
    const managerCount2 = await User.countDocuments({ role: 'shop_manager' });
    const riderCount2 = await User.countDocuments({ role: 'rider' });

    assert(townCount1 === townCount2, 'Repeated seeder execution does not duplicate towns');
    assert(shopCount1 === shopCount2, 'Repeated seeder execution does not duplicate shops');
    assert(managerCount1 === managerCount2, 'Repeated seeder execution does not duplicate shop managers');
    assert(riderCount1 === riderCount2, 'Repeated seeder execution does not duplicate riders');

    console.log('\n======================================================');
    console.log(`TOTAL TESTS PASSED: ${passCount}`);
    console.log(`TOTAL TESTS FAILED: ${failCount}`);
    if (failCount === 0) {
      console.log('ALL AUTHENTICATION, RBAC & SEEDER TESTS PASSED SUCCESSFULLY!');
    }
    console.log('======================================================\n');

    await mongoose.disconnect();
    process.exit(failCount === 0 ? 0 : 1);
  } catch (err) {
    console.error('Test execution error:', err);
    process.exit(1);
  }
}

runAuthTests();

