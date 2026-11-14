require('dotenv').config();
const http = require('http');
const express = require('express');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

const Town = require('./src/models/Town');
const Shop = require('./src/models/Shop');
const Product = require('./src/models/Product');
const User = require('./src/models/User');
const Order = require('./src/models/Order');

const adminRouter = require('./src/routes/admin');
const seedDatabase = require('./src/seed');

console.log('=== STARTING JESFI v2.0 SUPER ADMIN & FINANCIAL ANALYTICS TEST SUITE ===\n');

let passCount = 0;
let failCount = 0;

function assert(condition, message, extra = '') {
  if (condition) {
    console.log(`  [PASS] ${message}`);
    passCount++;
  } else {
    console.error(`  [FAIL] ${message}${extra ? ` -> Details: ${extra}` : ''}`);
    failCount++;
  }
}

async function runAdminTests() {
  let server = null;

  try {
    const JWT_SECRET = process.env.JWT_SECRET || 'test_secret_for_admin_testing_32chars';
    process.env.JWT_SECRET = JWT_SECRET;

    if (!process.env.MONGODB_URI) {
      throw new Error('MONGODB_URI is required for admin API tests.');
    }

    if (mongoose.connection.readyState !== 1) {
      await mongoose.connect(process.env.MONGODB_URI);
    }

    // 1. SETUP TEST FIXTURES
    console.log('1. Setting up test fixtures in MongoDB...');

    // Clean up stale test fixtures
    await Order.deleteMany({ customerName: { $regex: /^AdminTest/ } });
    await Product.deleteMany({ name: { $regex: /^AdminTest/ } });
    await Shop.deleteMany({ name: { $regex: /^AdminTest/ } });
    await Town.deleteMany({ name: { $regex: /^AdminTest/ } });
    await User.deleteMany({ email: { $regex: /@admintest\.test$/ } });

    // Create Towns
    const townAlpha = await Town.create({
      name: 'AdminTest Town Alpha',
      district: 'Kozhikode',
      location: { type: 'Point', coordinates: [75.7804, 11.2588] },
      serviceRadiusKm: 10,
      isActive: true
    });

    const townBeta = await Town.create({
      name: 'AdminTest Town Beta',
      district: 'Kozhikode',
      location: { type: 'Point', coordinates: [75.8900, 11.2800] },
      serviceRadiusKm: 12,
      isActive: true
    });

    const townGammaEmpty = await Town.create({
      name: 'AdminTest Town Gamma Empty',
      district: 'Kozhikode',
      location: { type: 'Point', coordinates: [75.7500, 11.3500] },
      serviceRadiusKm: 8,
      isActive: true
    });

    // Create Users
    const passwordHash = await bcrypt.hash('AdminTest_Pass123!', 10);

    const superAdmin = await User.create({
      name: 'AdminTest Super Admin',
      email: 'superadmin@admintest.test',
      passwordHash,
      role: 'super_admin',
      isActive: true
    });

    const customerUser = await User.create({
      name: 'AdminTest Customer One',
      email: 'customer@admintest.test',
      passwordHash,
      role: 'customer',
      isActive: true
    });

    const managerAlpha = await User.create({
      name: 'AdminTest Manager Alpha',
      email: 'manager.alpha@admintest.test',
      passwordHash,
      role: 'shop_manager',
      isActive: true
    });

    const managerBeta = await User.create({
      name: 'AdminTest Manager Beta',
      email: 'manager.beta@admintest.test',
      passwordHash,
      role: 'shop_manager',
      isActive: true
    });

    const managerUnassigned = await User.create({
      name: 'AdminTest Manager Free',
      email: 'manager.free@admintest.test',
      passwordHash,
      role: 'shop_manager',
      isActive: true
    });

    const riderAlpha1 = await User.create({
      name: 'AdminTest Rider Active',
      email: 'rider.active@admintest.test',
      phone: '+919876540011',
      passwordHash,
      role: 'rider',
      town: townAlpha._id,
      isActive: true
    });

    const riderAlpha2 = await User.create({
      name: 'AdminTest Rider Free',
      email: 'rider.free@admintest.test',
      phone: '+919876540012',
      passwordHash,
      role: 'rider',
      town: townAlpha._id,
      isActive: true
    });

    // Create Shops
    const shopAlpha = await Shop.create({
      name: 'AdminTest Alpha Supermarket',
      town: townAlpha._id,
      category: 'Grocery',
      address: 'Shop 1, Market Complex, Town Alpha',
      location: { type: 'Point', coordinates: [75.7810, 11.2590] },
      phone: '+919876540101',
      manager: managerAlpha._id,
      commissionRate: 10,
      isActive: true,
      operatingHours: { opensAt: '08:00', closesAt: '21:00' }
    });
    managerAlpha.shop = shopAlpha._id;
    managerAlpha.town = townAlpha._id;
    await managerAlpha.save();

    const shopBeta = await Shop.create({
      name: 'AdminTest Beta Bakery',
      town: townBeta._id,
      category: 'Bakery',
      address: 'Shop 2, High Street, Town Beta',
      location: { type: 'Point', coordinates: [75.8910, 11.2810] },
      phone: '+919876540102',
      manager: managerBeta._id,
      commissionRate: 12,
      isActive: true,
      operatingHours: { opensAt: '08:00', closesAt: '20:00' }
    });
    managerBeta.shop = shopBeta._id;
    managerBeta.town = townBeta._id;
    await managerBeta.save();

    // Create Products
    const prodA1 = await Product.create({
      shop: shopAlpha._id,
      town: townAlpha._id,
      name: 'AdminTest Fresh Apples',
      category: 'Fruits & Vegetables',
      unit: '1 kg',
      price: 100,
      costPrice: 70,
      originalPrice: 120,
      stock: 50,
      isAvailable: true
    });

    const prodA2 = await Product.create({
      shop: shopAlpha._id,
      town: townAlpha._id,
      name: 'AdminTest Dairy Milk',
      category: 'Dairy',
      unit: '500 ml',
      price: 50,
      costPrice: 35,
      originalPrice: 55,
      stock: 40,
      isAvailable: true
    });

    // Create Orders in distinct lifecycle and COD states
    // Order 1: Delivered (COD collected, settled)
    const order1Delivered = await Order.create({
      customer: customerUser._id,
      customerName: 'AdminTest Customer One',
      phone: '+919999900001',
      address: 'Flat 101, Alpha Residency',
      deliveryLocation: { lat: 11.2590, lng: 75.7810 },
      shop: shopAlpha._id,
      town: townAlpha._id,
      items: [
        { product: prodA1._id, name: prodA1.name, price: 100, costPrice: 70, quantity: 2 }
      ],
      subtotal: 200,
      deliveryFee: 35,
      totalAmount: 235,
      status: 'delivered',
      statusHistory: [
        { status: 'pending', at: new Date(Date.now() - 3600000) },
        { status: 'delivered', at: new Date() }
      ],
      financials: {
        platformCommissionRate: 10,
        platformCommissionAmount: 20,
        shopPayoutAmount: 180,
        riderPayoutAmount: 35,
        platformNetProfit: 20
      },
      payment: {
        method: 'COD',
        status: 'collected',
        collectedAt: new Date(),
        depositStatus: 'settled',
        depositedAt: new Date()
      },
      rider: riderAlpha1._id
    });

    // Order 2: Delivered (COD collected, held_by_rider)
    const order2DeliveredHeld = await Order.create({
      customer: customerUser._id,
      customerName: 'AdminTest Customer One',
      phone: '+919999900001',
      address: 'Flat 101, Alpha Residency',
      deliveryLocation: { lat: 11.2590, lng: 75.7810 },
      shop: shopAlpha._id,
      town: townAlpha._id,
      items: [
        { product: prodA2._id, name: prodA2.name, price: 50, costPrice: 35, quantity: 2 }
      ],
      subtotal: 100,
      deliveryFee: 35,
      totalAmount: 135,
      status: 'delivered',
      statusHistory: [
        { status: 'pending', at: new Date(Date.now() - 7200000) },
        { status: 'delivered', at: new Date() }
      ],
      financials: {
        platformCommissionRate: 10,
        platformCommissionAmount: 10,
        shopPayoutAmount: 90,
        riderPayoutAmount: 35,
        platformNetProfit: 10
      },
      payment: {
        method: 'COD',
        status: 'collected',
        collectedAt: new Date(),
        depositStatus: 'held_by_rider'
      },
      rider: riderAlpha1._id
    });

    // Order 3: Out for delivery (COD pending, not_collected) -> Assigns riderAlpha1 actively!
    const order3Active = await Order.create({
      customer: customerUser._id,
      customerName: 'AdminTest Customer One',
      phone: '+919999900001',
      address: 'Flat 101, Alpha Residency',
      deliveryLocation: { lat: 11.2590, lng: 75.7810 },
      shop: shopAlpha._id,
      town: townAlpha._id,
      items: [
        { product: prodA1._id, name: prodA1.name, price: 100, costPrice: 70, quantity: 3 }
      ],
      subtotal: 300,
      deliveryFee: 35,
      totalAmount: 335,
      status: 'out_for_delivery',
      statusHistory: [
        { status: 'pending', at: new Date(Date.now() - 1800000) },
        { status: 'out_for_delivery', at: new Date() }
      ],
      financials: {
        platformCommissionRate: 10,
        platformCommissionAmount: 30,
        shopPayoutAmount: 270,
        riderPayoutAmount: 35,
        platformNetProfit: 30
      },
      payment: {
        method: 'COD',
        status: 'pending',
        depositStatus: 'not_collected'
      },
      rider: riderAlpha1._id
    });

    // Order 4: Cancelled (Exempt from realized revenue)
    const order4Cancelled = await Order.create({
      customer: customerUser._id,
      customerName: 'AdminTest Customer One',
      phone: '+919999900001',
      address: 'Flat 101, Alpha Residency',
      deliveryLocation: { lat: 11.2590, lng: 75.7810 },
      shop: shopAlpha._id,
      town: townAlpha._id,
      items: [
        { product: prodA1._id, name: prodA1.name, price: 100, costPrice: 70, quantity: 1 }
      ],
      subtotal: 100,
      deliveryFee: 35,
      totalAmount: 135,
      status: 'cancelled',
      cancellationReason: 'Customer request',
      financials: {
        platformCommissionRate: 10,
        platformCommissionAmount: 10,
        shopPayoutAmount: 90,
        riderPayoutAmount: 35,
        platformNetProfit: 10
      },
      payment: {
        method: 'COD',
        status: 'pending',
        depositStatus: 'not_collected'
      }
    });

    // Generate JWT tokens
    const superAdminToken = jwt.sign({ sub: superAdmin._id, role: 'super_admin' }, JWT_SECRET);
    const customerToken = jwt.sign({ sub: customerUser._id, role: 'customer' }, JWT_SECRET);
    const riderToken = jwt.sign({ sub: riderAlpha1._id, role: 'rider' }, JWT_SECRET);
    const managerToken = jwt.sign({ sub: managerAlpha._id, role: 'shop_manager', shop: shopAlpha._id }, JWT_SECRET);

    // 2. SETUP TEST HTTP SERVER
    console.log('\n2. Starting Test HTTP Express Server...');
    const app = express();
    app.use(express.json());
    app.use('/api/admin', adminRouter);

    server = http.createServer(app);
    await new Promise(resolve => server.listen(0, resolve));
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}/api/admin`;
    console.log(`Test API running at ${baseUrl}\n`);

    // Helper fetch wrapper
    async function api(path, options = {}, token = superAdminToken) {
      const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${baseUrl}${path}`, { ...options, headers });
      const data = await res.json().catch(() => ({}));
      return { status: res.status, data };
    }

    // =========================================================================
    // 3. SUPER ADMIN AUTHORIZATION & ACCESS CONTROL
    // =========================================================================
    console.log('--- 3. Super Admin Role Authorization ---');

    // 3a. Unauthenticated request returns 401
    const resNoAuth = await api('/dashboard', {}, null);
    assert(resNoAuth.status === 401, 'Unauthenticated request to /dashboard returns 401 Unauthorized');

    // 3b. Customer token returns 403
    const resCust = await api('/dashboard', {}, customerToken);
    assert(resCust.status === 403, 'Customer role blocked with 403 Forbidden');

    // 3c. Rider token returns 403
    const resRider = await api('/dashboard', {}, riderToken);
    assert(resRider.status === 403, 'Rider role blocked with 403 Forbidden');

    // 3d. Shop Manager token returns 403
    const resMgr = await api('/dashboard', {}, managerToken);
    assert(resMgr.status === 403, 'Shop Manager role blocked with 403 Forbidden');

    // 3e. Super Admin token returns 200
    const resAdmin = await api('/dashboard', {}, superAdminToken);
    assert(resAdmin.status === 200, 'Super Admin role accesses /dashboard with 200 OK');
    assert(resAdmin.data.success === true, 'Response contains success: true');

    // =========================================================================
    // 4. TOWN MANAGEMENT APIS
    // =========================================================================
    console.log('\n--- 4. Town Management APIs ---');

    // 4a. POST /towns: Valid town creation
    const newTownPayload = {
      name: 'AdminTest Town Delta Created',
      district: 'Kozhikode',
      location: { type: 'Point', coordinates: [75.8000, 11.2000] },
      serviceRadiusKm: 15,
      isActive: true
    };
    const resCreateTown = await api('/towns', { method: 'POST', body: JSON.stringify(newTownPayload) });
    assert(resCreateTown.status === 201, 'POST /towns returns 201 Created');
    assert(resCreateTown.data.data.name === 'AdminTest Town Delta Created', 'Created town name matches');
    assert(resCreateTown.data.data.serviceRadiusKm === 15, 'Service radius stored as 15 km');
    const createdTownId = resCreateTown.data.data._id;

    // 4b. POST /towns: Duplicate name rejected with 409
    const resDupTown = await api('/towns', { method: 'POST', body: JSON.stringify(newTownPayload) });
    assert(resDupTown.status === 409, 'Duplicate town name rejected with 409 Conflict');

    // 4c. POST /towns: Invalid coordinates rejected with 400
    const resInvalidCoords = await api('/towns', {
      method: 'POST',
      body: JSON.stringify({ ...newTownPayload, name: 'AdminTest Invalid', location: { coordinates: [999, 999] } })
    });
    assert(resInvalidCoords.status === 400, 'Invalid GeoJSON coordinates rejected with 400 Bad Request');

    // 4d. GET /towns: Lists all towns with pagination
    const resListTowns = await api('/towns?search=AdminTest');
    assert(resListTowns.status === 200, 'GET /towns returns 200 OK');
    assert(resListTowns.data.total >= 4, 'Town list total reflects created test towns');
    assert(Array.isArray(resListTowns.data.data), 'Towns returned in data array');

    // 4e. GET /towns/:townId: Returns town and operational statistics
    const resTownStats = await api(`/towns/${townAlpha._id}`);
    assert(resTownStats.status === 200, 'GET /towns/:townId returns 200 OK');
    assert(resTownStats.data.data.stats !== undefined, 'Operational statistics block returned');
    assert(resTownStats.data.data.stats.activeShopsCount === 1, 'Active shops count correctly calculated as 1');
    assert(resTownStats.data.data.stats.activeRidersCount >= 2, 'Active riders count calculated correctly');
    assert(resTownStats.data.data.stats.totalOrdersCount >= 3, 'Total orders count in town calculated correctly');

    // 4f. PATCH /towns/:townId: Update metadata
    const resUpdateTown = await api(`/towns/${createdTownId}`, {
      method: 'PATCH',
      body: JSON.stringify({ serviceRadiusKm: 20 })
    });
    assert(resUpdateTown.status === 200, 'PATCH /towns/:townId returns 200 OK');
    assert(resUpdateTown.data.data.serviceRadiusKm === 20, 'Service radius updated to 20');

    // 4g. PATCH /towns/:townId/status: Deactivation safeguard with active orders
    const resDeactTownAlpha = await api(`/towns/${townAlpha._id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: false })
    });
    assert(resDeactTownAlpha.status === 400, 'Deactivating town with active orders is blocked with 400 Bad Request');
    assert(resDeactTownAlpha.data.message.includes('ongoing order'), 'Rejection message cites ongoing orders');

    // 4h. PATCH /towns/:townId/status: Deactivation succeeds for empty town
    const resDeactEmptyTown = await api(`/towns/${townGammaEmpty._id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: false })
    });
    assert(resDeactEmptyTown.status === 200, 'Deactivating empty town returns 200 OK');
    assert(resDeactEmptyTown.data.data.isActive === false, 'Empty town isActive toggled to false');

    // =========================================================================
    // 5. SHOP MANAGEMENT APIS
    // =========================================================================
    console.log('\n--- 5. Shop Management APIs ---');

    // 5a. POST /shops: Valid shop onboarding
    const newShopPayload = {
      name: 'AdminTest Gamma Essentials',
      town: townBeta._id,
      category: 'Daily Essentials',
      address: 'Plot 4, Market Junction, Town Beta',
      location: { type: 'Point', coordinates: [75.8920, 11.2820] },
      phone: '+919876540301',
      manager: managerUnassigned._id,
      commissionRate: 11,
      isActive: true
    };
    const resCreateShop = await api('/shops', { method: 'POST', body: JSON.stringify(newShopPayload) });
    assert(resCreateShop.status === 201, 'POST /shops returns 201 Created');
    assert(resCreateShop.data.data.name === 'AdminTest Gamma Essentials', 'Shop name matches');
    assert(resCreateShop.data.data.manager.name === 'AdminTest Manager Free', 'Shop manager populated correctly');
    const createdShopId = resCreateShop.data.data._id;

    // Verify manager's shop link was updated in DB
    const updatedMgr = await User.findById(managerUnassigned._id);
    assert(updatedMgr.shop.toString() === createdShopId.toString(), 'Manager user record linked to new shop ID');

    // 5b. POST /shops: Reject if manager is already assigned
    const resDupManager = await api('/shops', {
      method: 'POST',
      body: JSON.stringify({ ...newShopPayload, name: 'AdminTest Another Shop' })
    });
    assert(resDupManager.status === 400, 'Assigning already-assigned manager is rejected with 400 Bad Request');

    // 5c. POST /shops: Invalid town rejected
    const resBadTown = await api('/shops', {
      method: 'POST',
      body: JSON.stringify({ ...newShopPayload, town: new mongoose.Types.ObjectId() })
    });
    assert(resBadTown.status === 400, 'Non-existent town reference rejected with 400 Bad Request');

    // 5d. GET /shops: Lists shops with filters
    const resListShops = await api('/shops?search=AdminTest&category=Daily Essentials');
    assert(resListShops.status === 200, 'GET /shops returns 200 OK');
    assert(resListShops.data.total >= 1, 'Filter by category and search returns matching shop');

    // 5e. GET /shops/:shopId: Returns shop metadata and operational performance
    const resShopStats = await api(`/shops/${shopAlpha._id}`);
    assert(resShopStats.status === 200, 'GET /shops/:shopId returns 200 OK');
    assert(resShopStats.data.data.stats !== undefined, 'Shop operational stats block returned');
    assert(resShopStats.data.data.stats.productsCount === 2, 'Products count equals 2');
    assert(resShopStats.data.data.stats.deliveredOrdersCount === 2, 'Delivered orders count equals 2');
    assert(resShopStats.data.data.stats.grossRevenue === 300, 'Gross revenue matches delivered subtotal (200 + 100 = 300)');
    assert(resShopStats.data.data.stats.commissionGenerated === 30, 'Commission generated matches delivered platform cuts (20 + 10 = 30)');

    // 5f. PATCH /shops/:shopId: Update permitted fields
    const resUpdateShop = await api(`/shops/${createdShopId}`, {
      method: 'PATCH',
      body: JSON.stringify({ commissionRate: 14 })
    });
    assert(resUpdateShop.status === 200, 'PATCH /shops/:shopId returns 200 OK');
    assert(resUpdateShop.data.data.commissionRate === 14, 'Commission rate updated to 14%');

    // 5g. PATCH /shops/:shopId/manager: Dedicated manager reassignment
    // Create new manager user
    const newReplacementManager = await User.create({
      name: 'AdminTest Manager Replacement',
      email: 'manager.replacement@admintest.test',
      passwordHash,
      role: 'shop_manager',
      isActive: true
    });
    const resReassignMgr = await api(`/shops/${createdShopId}/manager`, {
      method: 'PATCH',
      body: JSON.stringify({ managerId: newReplacementManager._id })
    });
    assert(resReassignMgr.status === 200, 'PATCH /shops/:shopId/manager returns 200 OK');
    assert(resReassignMgr.data.data.manager.name === 'AdminTest Manager Replacement', 'Shop manager updated to replacement');

    // 5h. PATCH /shops/:shopId/status: Deactivation safeguard with active orders
    const resDeactShopAlpha = await api(`/shops/${shopAlpha._id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: false })
    });
    assert(resDeactShopAlpha.status === 400, 'Deactivating shop with active orders rejected with 400 Bad Request');

    // 5i. PATCH /shops/:shopId/status: Deactivation succeeds for shop with 0 active orders
    const resDeactEmptyShop = await api(`/shops/${createdShopId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: false })
    });
    assert(resDeactEmptyShop.status === 200, 'Deactivating shop with 0 active orders returns 200 OK');
    assert(resDeactEmptyShop.data.data.isActive === false, 'Shop isActive toggled to false');

    // =========================================================================
    // 6. USER & RIDER ADMINISTRATION
    // =========================================================================
    console.log('\n--- 6. User & Rider Administration ---');

    // 6a. GET /users: Lists users across roles with search
    const resUsers = await api('/users?search=admintest.test');
    assert(resUsers.status === 200, 'GET /users returns 200 OK');
    assert(resUsers.data.total >= 5, 'User list reflects created users');
    assert(resUsers.data.data[0].passwordHash === undefined, 'Password hash is strictly excluded from user list');

    // 6b. GET /riders: Lists riders with active delivery counts
    const resRiders = await api('/riders');
    assert(resRiders.status === 200, 'GET /riders returns 200 OK');
    const riderActiveItem = resRiders.data.data.find(r => r.name === 'AdminTest Rider Active');
    assert(riderActiveItem !== undefined, 'Active rider found in list');
    assert(riderActiveItem.activeDeliveries === 1, 'Active rider activeDeliveries count accurately reports 1');

    // 6c. POST /riders: Create a new delivery rider
    const newRiderPayload = {
      name: 'AdminTest Rider Created',
      email: 'rider.created@admintest.test',
      phone: '+919876540099',
      password: 'RiderPass_123!',
      town: townBeta._id
    };
    const resCreateRider = await api('/riders', { method: 'POST', body: JSON.stringify(newRiderPayload) });
    assert(resCreateRider.status === 201, 'POST /riders returns 201 Created');
    assert(resCreateRider.data.data.name === 'AdminTest Rider Created', 'Created rider name matches');
    assert(resCreateRider.data.data.passwordHash === undefined, 'Password hash omitted from response');
    const createdRiderId = resCreateRider.data.data._id;

    // 6d. PATCH /riders/:riderId: Transfer safeguard
    const resTransferBlocked = await api(`/riders/${riderAlpha1._id}`, {
      method: 'PATCH',
      body: JSON.stringify({ town: townBeta._id })
    });
    assert(resTransferBlocked.status === 400, 'Transferring rider with active assigned deliveries blocked with 400 Bad Request');

    // 6e. PATCH /riders/:riderId/status: Deactivation safeguard
    const resDeactRiderBlocked = await api(`/riders/${riderAlpha1._id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: false })
    });
    assert(resDeactRiderBlocked.status === 400, 'Deactivating rider with active deliveries blocked with 400 Bad Request');

    // 6f. PATCH /riders/:riderId/status: Deactivation succeeds for free rider
    const resDeactFreeRider = await api(`/riders/${createdRiderId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: false })
    });
    assert(resDeactFreeRider.status === 200, 'Deactivating rider without active deliveries returns 200 OK');
    assert(resDeactFreeRider.data.data.isActive === false, 'Rider isActive toggled to false');

    // =========================================================================
    // 7. PLATFORM-WIDE ORDER ADMINISTRATION
    // =========================================================================
    console.log('\n--- 7. Platform-Wide Order Administration ---');

    // 7a. GET /orders: Super admin cross-town order inspection
    const resOrders = await api('/orders');
    assert(resOrders.status === 200, 'GET /orders returns 200 OK');
    assert(resOrders.data.total >= 4, 'Orders list returns all platform orders');
    assert(resOrders.data.data[0].customer !== undefined, 'Customer populated in order records');
    assert(resOrders.data.data[0].shop !== undefined, 'Shop populated in order records');
    assert(resOrders.data.data[0].town !== undefined, 'Town populated in order records');

    // 7b. GET /orders with status and town filters
    const resFilteredOrders = await api(`/orders?town=${townAlpha._id}&status=delivered`);
    assert(resFilteredOrders.status === 200, 'GET /orders with town & status filter returns 200 OK');
    assert(resFilteredOrders.data.total === 2, 'Delivered orders in Town Alpha equals 2');

    // 7c. GET /orders/:orderId: Full administrative details
    const resOrderDetails = await api(`/orders/${order1Delivered._id}`);
    assert(resOrderDetails.status === 200, 'GET /orders/:orderId returns 200 OK');
    const ord = resOrderDetails.data.data;
    assert(ord.items.length === 1, 'Items array populated');
    assert(ord.items[0].costPrice === 70, 'Cost price snapshot accessible to super admin');
    assert(ord.financials.platformCommissionAmount === 20, 'Financials platformCommissionAmount intact');
    assert(ord.payment.depositStatus === 'settled', 'Deposit status returned as settled');

    // =========================================================================
    // 8. COD DEPOSIT RECONCILIATION MONITORING
    // =========================================================================
    console.log('\n--- 8. COD Reconciliation Monitoring ---');

    const resCod = await api('/cod-reconciliation');
    assert(resCod.status === 200, 'GET /cod-reconciliation returns 200 OK');
    const { summary } = resCod.data;
    assert(summary !== undefined, 'Summary aggregation block returned');
    assert(summary.totalCodOrders >= 4, 'Total COD orders counted');
    assert(summary.collectedAmount === (235 + 135), 'Collected COD matches Order 1 + Order 2 (370)');
    assert(summary.heldByRiderAmount === 135, 'Held by rider matches Order 2 (135)');
    assert(summary.settledAmount === 235, 'Settled COD matches Order 1 (235)');
    assert(summary.pendingCollectionAmount === (335 + 135), 'Pending collection matches Order 3 + Order 4 (470)');

    // Filter by deposit status
    const resHeldCod = await api('/cod-reconciliation?depositStatus=held_by_rider');
    assert(resHeldCod.status === 200, 'Filtering COD reconciliation by depositStatus returns 200 OK');
    assert(resHeldCod.data.data.length === 1, 'Exactly one order returned with depositStatus held_by_rider');

    // =========================================================================
    // 9. FINANCIAL ANALYTICS & P&L APIS
    // =========================================================================
    console.log('\n--- 9. Financial Analytics & P&L APIs ---');

    // 9a. GET /analytics/overview
    const resOverview = await api('/analytics/overview');
    assert(resOverview.status === 200, 'GET /analytics/overview returns 200 OK');
    const { financials, platform, cod } = resOverview.data.data;

    assert(platform.deliveredOrders === 2, 'Overview deliveredOrders count equals 2');
    assert(platform.cancelledOrders === 1, 'Overview cancelledOrders count equals 1');
    assert(financials.grossSales === 300, 'Realized gross sales equals delivered subtotal sum (200 + 100 = 300)');
    assert(financials.grossOrderValue === 370, 'Realized gross order value equals delivered totalAmount sum (235 + 135 = 370)');
    assert(financials.realizedCommissionRevenue === 30, 'Realized commission revenue equals delivered commission sum (20 + 10 = 30)');
    assert(financials.deliveryFeeRevenue === 70, 'Delivery fee revenue equals (35 * 2 = 70)');
    assert(financials.riderPayoutTotal === 70, 'Rider payout total equals (35 * 2 = 70)');
    assert(financials.netPlatformRevenue === 30, 'Net platform revenue correctly computed as Commission (30) + Margin (0)');
    assert(cod.totalCollectedCod === 370, 'COD collected equals 370');
    assert(cod.codHeldByRiders === 135, 'COD held by riders equals 135');

    // 9b. GET /analytics/revenue (Time Series)
    const resRev = await api('/analytics/revenue?groupBy=daily');
    assert(resRev.status === 200, 'GET /analytics/revenue returns 200 OK');
    assert(Array.isArray(resRev.data.data), 'Revenue time series returned as array');
    assert(resRev.data.data.length >= 1, 'At least one date bucket returned for delivered orders');
    const firstBucket = resRev.data.data[0];
    assert(firstBucket.commissionRevenue === 30, 'Time series bucket commission revenue equals 30');
    assert(firstBucket.platformContribution === 30, 'Time series platform contribution equals 30');

    // 9c. GET /analytics/towns
    const resTownAnalytics = await api('/analytics/towns');
    assert(resTownAnalytics.status === 200, 'GET /analytics/towns returns 200 OK');
    const townAlphaMetrics = resTownAnalytics.data.data.find(t => t.townName === 'AdminTest Town Alpha');
    assert(townAlphaMetrics !== undefined, 'Town Alpha found in analytics');
    assert(townAlphaMetrics.deliveredOrders === 2, 'Town Alpha delivered orders equals 2');
    assert(townAlphaMetrics.commissionRevenue === 30, 'Town Alpha commission revenue equals 30');

    // 9d. GET /analytics/shops
    const resShopAnalytics = await api('/analytics/shops');
    assert(resShopAnalytics.status === 200, 'GET /analytics/shops returns 200 OK');
    const shopAlphaMetrics = resShopAnalytics.data.data.find(s => s.shopName === 'AdminTest Alpha Supermarket');
    assert(shopAlphaMetrics !== undefined, 'Shop Alpha found in analytics');
    assert(shopAlphaMetrics.grossSales === 300, 'Shop Alpha gross sales equals 300');
    assert(shopAlphaMetrics.unitsSold === 4, 'Shop Alpha units sold equals 4 (2 + 2)');

    // 9e. GET /analytics/riders
    const resRiderAnalytics = await api('/analytics/riders');
    assert(resRiderAnalytics.status === 200, 'GET /analytics/riders returns 200 OK');
    const riderAlphaMetrics = resRiderAnalytics.data.data.find(r => r.riderName === 'AdminTest Rider Active');
    assert(riderAlphaMetrics !== undefined, 'Rider Active found in analytics');
    assert(riderAlphaMetrics.deliveredOrders === 2, 'Rider Active delivered orders equals 2');
    assert(riderAlphaMetrics.pendingDeliveries === 1, 'Rider Active pending deliveries equals 1');
    assert(riderAlphaMetrics.codCollected === 370, 'Rider Active COD collected equals 370');
    assert(riderAlphaMetrics.codHeld === 135, 'Rider Active COD held equals 135');
    assert(riderAlphaMetrics.riderPayoutEarned === 70, 'Rider Active payouts earned equals 70');

    // =========================================================================
    // 10. CONSOLIDATED SUPER ADMIN DASHBOARD
    // =========================================================================
    console.log('\n--- 10. Consolidated Super Admin Dashboard ---');

    const resDash = await api('/dashboard');
    assert(resDash.status === 200, 'GET /dashboard returns 200 OK');
    const dash = resDash.data.data;
    assert(dash.kpis.deliveredOrders === 2, 'Dashboard KPIs report delivered orders');
    assert(dash.kpis.netPlatformRevenue === 30, 'Dashboard KPIs report net platform revenue');
    assert(dash.ordersByStatus.delivered === 2, 'Orders by status reports 2 delivered');
    assert(dash.ordersByStatus.out_for_delivery === 1, 'Orders by status reports 1 out_for_delivery');
    assert(dash.codSummary.totalCollected === 370, 'COD summary reports collected amount');
    assert(Array.isArray(dash.recentOrders), 'Recent orders returned as array');
    assert(dash.recentOrders.length <= 10, 'Recent orders capped at 10');

    // =========================================================================
    // 11. SEEDER IDEMPOTENCY & STABILITY VERIFICATION
    // =========================================================================
    console.log('\n--- 11. Seeder Idempotency Verification ---');

    console.log('Running seeder iteration 1...');
    await seedDatabase();

    const townCountAfterFirst = await Town.countDocuments();
    const shopCountAfterFirst = await Shop.countDocuments();
    const userCountAfterFirst = await User.countDocuments();
    const productCountAfterFirst = await Product.countDocuments();

    console.log('Running seeder iteration 2...');
    await seedDatabase();

    const townCountAfterSecond = await Town.countDocuments();
    const shopCountAfterSecond = await Shop.countDocuments();
    const userCountAfterSecond = await User.countDocuments();
    const productCountAfterSecond = await Product.countDocuments();

    assert(townCountAfterFirst === townCountAfterSecond, 'Seeder is idempotent: town count unchanged');
    assert(shopCountAfterFirst === shopCountAfterSecond, 'Seeder is idempotent: shop count unchanged');
    assert(userCountAfterFirst === userCountAfterSecond, 'Seeder is idempotent: user count unchanged');
    assert(productCountAfterFirst === productCountAfterSecond, 'Seeder is idempotent: product count unchanged');

    // Verify relations in seeded database
    const centralTown = await Town.findOne({ name: 'Central Town' });
    assert(centralTown !== null && centralTown.isActive === true, 'Central Town exists and is active');

    const centralShop = await Shop.findOne({ name: 'Central Supermarket' }).populate('manager').populate('town');
    assert(centralShop !== null, 'Central Supermarket exists');
    assert(centralShop.town && centralShop.town.name === 'Central Town', 'Central Supermarket linked to Central Town');
    assert(centralShop.manager && centralShop.manager.role === 'shop_manager', 'Manager role is shop_manager');

    const superAdminAccount = await User.findOne({ role: 'super_admin' });
    assert(superAdminAccount !== null && superAdminAccount.isActive === true, 'Super Admin account provisioned and active');

  } catch (err) {
    console.error('\n[UNHANDLED TEST EXCEPTION]:', err);
    failCount++;
  } finally {
    // Clean up test fixtures
    try {
      console.log('\nCleaning up test fixtures from database...');
      await Order.deleteMany({ customerName: { $regex: /^AdminTest/ } });
      await Product.deleteMany({ name: { $regex: /^AdminTest/ } });
      await Shop.deleteMany({ name: { $regex: /^AdminTest/ } });
      await Town.deleteMany({ name: { $regex: /^AdminTest/ } });
      await User.deleteMany({ email: { $regex: /@admintest\.test$/ } });
    } catch (e) {
      console.error('Cleanup error:', e.message);
    }

    if (server) {
      await new Promise(resolve => server.close(resolve));
    }
    if (mongoose.connection.readyState === 1) {
      await mongoose.disconnect();
    }
  }

  console.log('\n======================================================');
  console.log(`TOTAL TESTS PASSED: ${passCount}`);
  console.log(`TOTAL TESTS FAILED: ${failCount}`);
  if (failCount === 0) {
    console.log('ALL SUPER ADMIN & FINANCIAL ANALYTICS TESTS PASSED!');
    console.log('======================================================\n');
    process.exit(0);
  } else {
    console.error('SOME TESTS FAILED! CHECK OUTPUT ABOVE.');
    console.log('======================================================\n');
    process.exit(1);
  }
}

runAdminTests();
