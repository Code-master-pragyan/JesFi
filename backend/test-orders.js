require('dotenv').config();
const http = require('http');
const express = require('express');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');

const Town = require('./src/models/Town');
const Shop = require('./src/models/Shop');
const Product = require('./src/models/Product');
const User = require('./src/models/User');
const Order = require('./src/models/Order');
const ordersRouter = require('./src/routes/orders');

console.log('=== STARTING JESFI v2.0 ORDERS, INVENTORY & COD TEST SUITE ===\n');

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

async function runOrderTests() {
  let server = null;
  try {
    const JWT_SECRET = process.env.JWT_SECRET || 'test_secret_for_orders_testing_32chars';
    process.env.JWT_SECRET = JWT_SECRET;

    if (!process.env.MONGODB_URI) {
      throw new Error('MONGODB_URI is required for order lifecycle tests.');
    }

    if (mongoose.connection.readyState !== 1) {
      await mongoose.connect(process.env.MONGODB_URI);
    }

    // 1. SETUP TEST FIXTURES
    console.log('1. Setting up test fixtures in MongoDB...');

    // Clean up stale test data
    await Order.deleteMany({ customerName: { $regex: /^OrderTest/ } });
    await Product.deleteMany({ name: { $regex: /^OrderTest/ } });
    await Shop.deleteMany({ name: { $regex: /^OrderTest/ } });
    await Town.deleteMany({ name: { $regex: /^OrderTest/ } });
    await User.deleteMany({ email: { $regex: /@ordertest\.test$/ } });

    // Towns
    const townAlpha = await Town.create({
      name: 'OrderTest Town Alpha',
      district: 'Kozhikode',
      location: { type: 'Point', coordinates: [75.7804, 11.2588] },
      serviceRadiusKm: 10,
      isActive: true
    });

    const townBeta = await Town.create({
      name: 'OrderTest Town Beta',
      district: 'Kozhikode',
      location: { type: 'Point', coordinates: [75.8900, 11.2800] },
      serviceRadiusKm: 12,
      isActive: true
    });

    // Users
    const customer1 = await User.create({
      name: 'OrderTest Customer One',
      email: 'customer1@ordertest.test',
      phone: '+919876543210',
      passwordHash: 'hash',
      role: 'customer',
      isActive: true
    });

    const customer2 = await User.create({
      name: 'OrderTest Customer Two',
      email: 'customer2@ordertest.test',
      phone: '+919876543211',
      passwordHash: 'hash',
      role: 'customer',
      isActive: true
    });

    const managerAlpha = await User.create({
      name: 'OrderTest Manager Alpha',
      email: 'manager.alpha@ordertest.test',
      passwordHash: 'hash',
      role: 'shop_manager',
      isActive: true
    });

    const managerBeta = await User.create({
      name: 'OrderTest Manager Beta',
      email: 'manager.beta@ordertest.test',
      passwordHash: 'hash',
      role: 'shop_manager',
      isActive: true
    });

    const riderAlpha1 = await User.create({
      name: 'OrderTest Rider Alpha 1',
      email: 'rider.alpha1@ordertest.test',
      phone: '+919876500001',
      passwordHash: 'hash',
      role: 'rider',
      town: townAlpha._id,
      isActive: true
    });

    const riderAlpha2 = await User.create({
      name: 'OrderTest Rider Alpha 2',
      email: 'rider.alpha2@ordertest.test',
      phone: '+919876500002',
      passwordHash: 'hash',
      role: 'rider',
      town: townAlpha._id,
      isActive: true
    });

    const riderBeta = await User.create({
      name: 'OrderTest Rider Beta',
      email: 'rider.beta@ordertest.test',
      phone: '+919876500003',
      passwordHash: 'hash',
      role: 'rider',
      town: townBeta._id,
      isActive: true
    });

    const superAdmin = await User.create({
      name: 'OrderTest Super Admin',
      email: 'superadmin@ordertest.test',
      passwordHash: 'hash',
      role: 'super_admin',
      isActive: true
    });

    // Shops
    const shopAlpha = await Shop.create({
      name: 'OrderTest Shop Alpha',
      town: townAlpha._id,
      category: 'Grocery',
      address: 'Shop 1, Main Market, Town Alpha',
      location: { type: 'Point', coordinates: [75.7810, 11.2590] },
      phone: '+919999111111',
      manager: managerAlpha._id,
      commissionRate: 10,
      isActive: true
    });
    managerAlpha.shop = shopAlpha._id;
    await managerAlpha.save();

    const shopBeta = await Shop.create({
      name: 'OrderTest Shop Beta',
      town: townBeta._id,
      category: 'Grocery',
      address: 'Shop 2, Beta Road, Town Beta',
      location: { type: 'Point', coordinates: [75.8910, 11.2810] },
      phone: '+919999222222',
      manager: managerBeta._id,
      commissionRate: 10,
      isActive: true
    });
    managerBeta.shop = shopBeta._id;
    await managerBeta.save();

    const shopInactive = await Shop.create({
      name: 'OrderTest Shop Inactive',
      town: townAlpha._id,
      category: 'Grocery',
      address: 'Shop 3, Closed Lane',
      location: { type: 'Point', coordinates: [75.7820, 11.2595] },
      phone: '+919999333333',
      manager: managerAlpha._id,
      commissionRate: 10,
      isActive: false
    });

    // Products
    const prodA1 = await Product.create({
      shop: shopAlpha._id,
      town: townAlpha._id,
      name: 'OrderTest Basmati Rice 5kg',
      category: 'Grocery',
      price: 350,
      costPrice: 280,
      stock: 20,
      isAvailable: true
    });

    const prodA2 = await Product.create({
      shop: shopAlpha._id,
      town: townAlpha._id,
      name: 'OrderTest Sunflower Oil 1L',
      category: 'Grocery',
      price: 140,
      costPrice: 110,
      stock: 10,
      isAvailable: true
    });

    // Scarce product for concurrency test (Stock: 1)
    const prodScarce = await Product.create({
      shop: shopAlpha._id,
      town: townAlpha._id,
      name: 'OrderTest Limited Edition Saffron',
      category: 'Grocery',
      price: 500,
      costPrice: 400,
      stock: 1,
      isAvailable: true
    });

    // Low stock product for multi-item rollback test
    const prodLowStock = await Product.create({
      shop: shopAlpha._id,
      town: townAlpha._id,
      name: 'OrderTest Organic Almonds',
      category: 'Grocery',
      price: 250,
      costPrice: 200,
      stock: 2,
      isAvailable: true
    });

    // Product belonging to Shop Beta
    const prodBeta1 = await Product.create({
      shop: shopBeta._id,
      town: townBeta._id,
      name: 'OrderTest Beta Tea Powder',
      category: 'Grocery',
      price: 90,
      costPrice: 65,
      stock: 50,
      isAvailable: true
    });

    // Inactive product
    const prodInactive = await Product.create({
      shop: shopAlpha._id,
      town: townAlpha._id,
      name: 'OrderTest Unavailable Cookies',
      category: 'Bakery',
      price: 40,
      stock: 15,
      isAvailable: false
    });

    // JWT Tokens
    const cust1Token = jwt.sign({ sub: customer1._id, role: 'customer' }, JWT_SECRET);
    const cust2Token = jwt.sign({ sub: customer2._id, role: 'customer' }, JWT_SECRET);
    const mgrAlphaToken = jwt.sign({ sub: managerAlpha._id, role: 'shop_manager', shop: shopAlpha._id }, JWT_SECRET);
    const mgrBetaToken = jwt.sign({ sub: managerBeta._id, role: 'shop_manager', shop: shopBeta._id }, JWT_SECRET);
    const riderA1Token = jwt.sign({ sub: riderAlpha1._id, role: 'rider', town: townAlpha._id }, JWT_SECRET);
    const riderA2Token = jwt.sign({ sub: riderAlpha2._id, role: 'rider', town: townAlpha._id }, JWT_SECRET);
    const riderBetaToken = jwt.sign({ sub: riderBeta._id, role: 'rider', town: townBeta._id }, JWT_SECRET);
    const adminToken = jwt.sign({ sub: superAdmin._id, role: 'super_admin' }, JWT_SECRET);

    // 2. SETUP TEST HTTP EXPRESS SERVER
    console.log('\n2. Starting Test HTTP Express Server...');
    const app = express();
    app.use(express.json());
    app.use('/api/orders', ordersRouter);

    server = http.createServer(app);
    await new Promise(resolve => server.listen(0, resolve));
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}/api/orders`;
    console.log(`Test server active on ${baseUrl}\n`);

    // =========================================================================
    // 3. CUSTOMER ORDER APIS TESTS
    // =========================================================================
    console.log('--- 3. Customer Order Creation & Validation ---');

    // 3a. Valid Order Creation
    const resValidCreate = await fetch(`${baseUrl}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cust1Token}` },
      body: JSON.stringify({
        shopId: shopAlpha._id,
        items: [
          { productId: prodA1._id, quantity: 2 }, // 2 * 350 = 700
          { productId: prodA2._id, quantity: 1 }  // 1 * 140 = 140 -> subtotal: 840, total: 875
        ],
        customerName: 'OrderTest Customer One',
        phone: '+919876543210',
        address: '123 Green Street, Town Alpha',
        deliveryLocation: { lat: 11.2588, lng: 75.7804 }
      })
    });
    const validOrderData = await resValidCreate.json();
    assert(resValidCreate.status === 201, 'Valid order creation returns 201 Created');
    assert(validOrderData.success === true, 'Response contains success: true');
    assert(validOrderData.data.subtotal === 840, 'Server calculated subtotal correctly (840)');
    assert(validOrderData.data.deliveryFee === 8, 'Authoritative delivery fee based on ₹8/km road route applied (₹8 min)');
    assert(validOrderData.data.totalAmount === 848, 'Total amount correctly computed as ₹848 (840 + 8)');
    assert(validOrderData.data.status === 'pending', 'Order initialized in strictly pending status');
    assert(validOrderData.data.payment.method === 'COD', 'Payment method initialized to COD');
    assert(validOrderData.data.payment.status === 'pending', 'Payment status initialized to pending');
    assert(validOrderData.data.items[0].costPrice === undefined, 'Internal costPrice is not leaked to customer');

    const createdOrderId = validOrderData.data.id;

    // 3b. Verify pending order does NOT deduct stock
    const pA1Check = await Product.findById(prodA1._id);
    assert(pA1Check.stock === 20, 'Pending order creation does NOT deduct product stock (remains 20)');

    // 3c. Mixed-Shop Order Rejection
    const resMixed = await fetch(`${baseUrl}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cust1Token}` },
      body: JSON.stringify({
        shopId: shopAlpha._id,
        items: [
          { productId: prodA1._id, quantity: 1 },
          { productId: prodBeta1._id, quantity: 1 } // Belongs to Shop Beta!
        ],
        customerName: 'OrderTest Customer One',
        phone: '+919876543210',
        address: '123 Green Street'
      })
    });
    assert(resMixed.status === 400, 'Order mixing products from another shop is rejected with 400 Bad Request');

    // 3d. Inactive Shop Rejection
    const resInactiveShop = await fetch(`${baseUrl}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cust1Token}` },
      body: JSON.stringify({
        shopId: shopInactive._id,
        items: [{ productId: prodA1._id, quantity: 1 }],
        customerName: 'OrderTest Customer One',
        phone: '+919876543210',
        address: '123 Green Street'
      })
    });
    assert(resInactiveShop.status === 400, 'Order for inactive shop is rejected with 400 Bad Request');

    // 3e. Unavailable Product Rejection
    const resUnavailable = await fetch(`${baseUrl}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cust1Token}` },
      body: JSON.stringify({
        shopId: shopAlpha._id,
        items: [{ productId: prodInactive._id, quantity: 1 }],
        customerName: 'OrderTest Customer One',
        phone: '+919876543210',
        address: '123 Green Street'
      })
    });
    assert(resUnavailable.status === 400, 'Order with unavailable product is rejected with 400 Bad Request');

    // 3f. Invalid Quantity Rejection (0, negative, non-integer)
    const resBadQty = await fetch(`${baseUrl}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cust1Token}` },
      body: JSON.stringify({
        shopId: shopAlpha._id,
        items: [{ productId: prodA1._id, quantity: 0 }],
        customerName: 'OrderTest Customer One',
        phone: '+919876543210',
        address: '123 Green Street'
      })
    });
    assert(resBadQty.status === 400, 'Zero quantity is rejected with 400 Bad Request');

    // 3g. Customer Order History Isolation
    const resMyOrders = await fetch(`${baseUrl}/my-orders`, {
      headers: { Authorization: `Bearer ${cust1Token}` }
    });
    const myOrdersData = await resMyOrders.json();
    assert(resMyOrders.status === 200, 'GET /api/orders/my-orders returns 200 OK');
    assert(myOrdersData.data.length === 1 && myOrdersData.data[0].id === createdOrderId, 'Customer 1 receives only their own order');

    const resCust2Orders = await fetch(`${baseUrl}/my-orders`, {
      headers: { Authorization: `Bearer ${cust2Token}` }
    });
    const cust2OrdersData = await resCust2Orders.json();
    assert(cust2OrdersData.data.length === 0, 'Customer 2 cannot see Customer 1 orders (0 orders returned)');

    // 3h. Customer Order Detail Ownership
    const resCust2View = await fetch(`${baseUrl}/${createdOrderId}`, {
      headers: { Authorization: `Bearer ${cust2Token}` }
    });
    assert(resCust2View.status === 403, 'Customer 2 viewing Customer 1 order is blocked with 403 Forbidden');

    // 3i. Customer Pending Cancellation
    // Create an order specifically to test pending cancellation
    const resCancelOrderCreate = await fetch(`${baseUrl}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cust1Token}` },
      body: JSON.stringify({
        shopId: shopAlpha._id,
        items: [{ productId: prodA1._id, quantity: 1 }],
        customerName: 'OrderTest Customer One',
        phone: '+919876543210',
        address: '123 Green Street'
      })
    });
    const toCancelData = await resCancelOrderCreate.json();
    const toCancelId = toCancelData.data.id;

    const resCancel = await fetch(`${baseUrl}/${toCancelId}/cancel`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cust1Token}` },
      body: JSON.stringify({ reason: 'Changed my mind' })
    });
    const cancelResData = await resCancel.json();
    assert(resCancel.status === 200, 'Customer can cancel order in pending status');
    assert(cancelResData.data.status === 'cancelled', 'Order status transitioned to cancelled');
    assert(cancelResData.data.cancellationReason === 'Changed my mind', 'Cancellation reason recorded');

    // =========================================================================
    // 4. SHOP MANAGER ORDER WORKFLOW & ATOMIC INVENTORY DEDUCTION
    // =========================================================================
    console.log('\n--- 4. Shop Manager Queue & Transactional Confirmation ---');

    // 4a. Shop Queue Isolation
    const resShopQueue = await fetch(`${baseUrl}/shop`, {
      headers: { Authorization: `Bearer ${mgrAlphaToken}` }
    });
    const shopQueueData = await resShopQueue.json();
    assert(resShopQueue.status === 200, 'GET /api/orders/shop returns 200 OK');
    assert(shopQueueData.data.some(o => o._id === createdOrderId), 'Shop Manager Alpha sees order placed for Shop Alpha');

    const resBetaQueue = await fetch(`${baseUrl}/shop`, {
      headers: { Authorization: `Bearer ${mgrBetaToken}` }
    });
    const betaQueueData = await resBetaQueue.json();
    assert(!betaQueueData.data.some(o => o._id === createdOrderId), 'Shop Manager Beta does NOT see Shop Alpha order');

    // 4b. Manager Beta cannot confirm Shop Alpha order
    const resForeignConfirm = await fetch(`${baseUrl}/${createdOrderId}/confirm`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${mgrBetaToken}` }
    });
    assert(resForeignConfirm.status === 403, 'Foreign Shop Manager confirming order is blocked with 403 Forbidden');

    // 4c. Successful Order Confirmation & Atomic Inventory Deduction
    // createdOrderId had 2 of prodA1 (stock 20) and 1 of prodA2 (stock 10)
    const resConfirm = await fetch(`${baseUrl}/${createdOrderId}/confirm`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${mgrAlphaToken}` }
    });
    const confirmData = await resConfirm.json();
    assert(resConfirm.status === 200, 'Shop Manager confirms pending order with 200 OK');
    assert(confirmData.data.status === 'confirmed', 'Order status transitioned to confirmed');
    assert(confirmData.data.inventory.reserved === true, 'Inventory reserved flag set to true');

    // Verify exact stock deductions
    const pA1After = await Product.findById(prodA1._id);
    const pA2After = await Product.findById(prodA2._id);
    assert(pA1After.stock === 18, 'Product A1 stock deducted exactly by 2 (20 -> 18)');
    assert(pA2After.stock === 9, 'Product A2 stock deducted exactly by 1 (10 -> 9)');

    // 4d. Duplicate confirmation does NOT deduct stock twice
    const resDupConfirm = await fetch(`${baseUrl}/${createdOrderId}/confirm`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${mgrAlphaToken}` }
    });
    assert(resDupConfirm.status === 400, 'Duplicate confirmation is rejected with 400 Bad Request');
    const pA1DupCheck = await Product.findById(prodA1._id);
    assert(pA1DupCheck.stock === 18, 'Duplicate confirmation did not alter stock (remains 18)');

    // 4e. Customer cancellation rejected after confirmation
    const resCustCancelAfterConfirm = await fetch(`${baseUrl}/${createdOrderId}/cancel`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${cust1Token}` }
    });
    assert(resCustCancelAfterConfirm.status === 400, 'Customer cannot cancel order once confirmed (400 Bad Request)');

    // 4f. Insufficient Stock Prevents Confirmation & Multi-Item Rollback
    // Create an order where prodLowStock has stock 2, but order requests 3
    const resFailOrderCreate = await fetch(`${baseUrl}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cust1Token}` },
      body: JSON.stringify({
        shopId: shopAlpha._id,
        items: [
          { productId: prodA1._id, quantity: 5 },       // Sufficient (stock: 18)
          { productId: prodLowStock._id, quantity: 2 }  // Stock is 2
        ],
        customerName: 'OrderTest Customer One',
        phone: '+919876543210',
        address: '123 Green Street'
      })
    });
    const failOrderData = await resFailOrderCreate.json();
    const failOrderId = failOrderData.data.id;

    // Simulate inventory depletion by another buyer right before confirmation
    await Product.findByIdAndUpdate(prodLowStock._id, { stock: 1 }); // Now stock is 1, but order needs 2!

    const resRollbackConfirm = await fetch(`${baseUrl}/${failOrderId}/confirm`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${mgrAlphaToken}` }
    });
    assert(resRollbackConfirm.status === 409, 'Confirmation with insufficient stock fails with 409 Conflict');

    // Verify transaction rollback: Product A1 MUST NOT be deducted!
    const pA1RollbackCheck = await Product.findById(prodA1._id);
    const pLowRollbackCheck = await Product.findById(prodLowStock._id);
    assert(pA1RollbackCheck.stock === 18, 'Multi-product rollback: Product A1 stock remained unchanged at 18');
    assert(pLowRollbackCheck.stock === 1, 'Product Low Stock remained unchanged at 1');

    const failOrderCheck = await Order.findById(failOrderId);
    assert(failOrderCheck.status === 'pending', 'Failed confirmation leaves order in pending status');

    // Clean up fail order
    await Order.findByIdAndDelete(failOrderId);

    // 4g. Mark Preparing (confirmed -> preparing)
    const resPreparing = await fetch(`${baseUrl}/${createdOrderId}/preparing`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${mgrAlphaToken}` }
    });
    const prepData = await resPreparing.json();
    assert(resPreparing.status === 200, 'PATCH /api/orders/:id/preparing returns 200 OK');
    assert(prepData.data.status === 'preparing', 'Order status transitioned to preparing');

    // 4h. Mark Ready for Pickup & Commit Delivery Time
    const resReady = await fetch(`${baseUrl}/${createdOrderId}/ready`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${mgrAlphaToken}` },
      body: JSON.stringify({ estimatedDeliveryMinutes: 30 })
    });
    const readyData = await resReady.json();
    assert(resReady.status === 200, 'PATCH /api/orders/:id/ready returns 200 OK');
    assert(readyData.data.status === 'ready_for_pickup', 'Order status transitioned to ready_for_pickup');
    assert(readyData.data.estimatedDeliveryMinutes === 30, 'estimatedDeliveryMinutes stored as 30');
    assert(readyData.data.estimatedDeliveryAt !== null, 'estimatedDeliveryAt timestamp computed');

    // 4i. Assign Rider: Cross-Town Rider Rejection
    const resCrossTownRider = await fetch(`${baseUrl}/${createdOrderId}/assign-rider`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${mgrAlphaToken}` },
      body: JSON.stringify({ riderId: riderBeta._id }) // Stationed in Town Beta!
    });
    assert(resCrossTownRider.status === 400, 'Assigning rider from another town is rejected with 400 Bad Request');

    // 4j. Assign Rider: Valid Assignment from Same Town
    const resAssignRider = await fetch(`${baseUrl}/${createdOrderId}/assign-rider`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${mgrAlphaToken}` },
      body: JSON.stringify({ riderId: riderAlpha1._id })
    });
    const assignedData = await resAssignRider.json();
    assert(resAssignRider.status === 200, 'Rider from same town assigned successfully (200 OK)');
    assert(assignedData.data.rider.toString() === riderAlpha1._id.toString(), 'Order has rider assigned to riderAlpha1');

    // =========================================================================
    // 5. RIDER DISPATCH, COD COLLECTION & DELIVERY APIS
    // =========================================================================
    console.log('\n--- 5. Rider Dispatch, COD Collection & Delivery ---');

    // 5a. Rider Task Board Isolation
    const resRider1Tasks = await fetch(`${baseUrl}/rider/tasks`, {
      headers: { Authorization: `Bearer ${riderA1Token}` }
    });
    const rider1TasksData = await resRider1Tasks.json();
    assert(resRider1Tasks.status === 200, 'GET /api/orders/rider/tasks returns 200 OK');
    assert(rider1TasksData.data.some(o => o.id === createdOrderId), 'Rider Alpha 1 sees assigned delivery task');

    const resRider2Tasks = await fetch(`${baseUrl}/rider/tasks`, {
      headers: { Authorization: `Bearer ${riderA2Token}` }
    });
    const rider2TasksData = await resRider2Tasks.json();
    assert(!rider2TasksData.data.some(o => o.id === createdOrderId), 'Unassigned Rider Alpha 2 does NOT see the order');

    // 5b. Unassigned Rider Cannot Pickup
    const resUnassignedPickup = await fetch(`${baseUrl}/${createdOrderId}/pickup`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${riderA2Token}` }
    });
    assert(resUnassignedPickup.status === 403, 'Unassigned rider attempting pickup is blocked with 403 Forbidden');

    // 5c. Assigned Rider Confirms Pickup (ready_for_pickup -> out_for_delivery)
    const resPickup = await fetch(`${baseUrl}/${createdOrderId}/pickup`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${riderA1Token}` }
    });
    const pickupData = await resPickup.json();
    assert(resPickup.status === 200, 'Assigned rider pickup returns 200 OK');
    assert(pickupData.data.status === 'out_for_delivery', 'Order transitioned to out_for_delivery');

    // 5d. Premature Delivery Completion Rejected Before COD Collection
    const resPrematureDelivery = await fetch(`${baseUrl}/${createdOrderId}/delivered`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${riderA1Token}` }
    });
    assert(resPrematureDelivery.status === 400, 'Marking delivered before collecting COD is rejected with 400 Bad Request');

    // 5e. Rider Collects Cash on Delivery (COD)
    const resCollectCOD = await fetch(`${baseUrl}/${createdOrderId}/collect-cod`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${riderA1Token}` },
      body: JSON.stringify({ amount: 99999 }) // Tampered amount from client must be ignored!
    });
    const codData = await resCollectCOD.json();
    assert(resCollectCOD.status === 200, 'PATCH /api/orders/:id/collect-cod returns 200 OK');
    assert(codData.data.payment.status === 'collected', 'Payment status updated to collected');
    assert(codData.data.payment.depositStatus === 'held_by_rider', 'Deposit status updated to held_by_rider');

    // Verify order total was not tampered
    const codOrderCheck = await Order.findById(createdOrderId);
    assert(codOrderCheck.totalAmount === 848, 'Client-supplied amount did not alter order total (remains 848)');

    // 5f. Duplicate COD Collection Rejected
    const resDupCOD = await fetch(`${baseUrl}/${createdOrderId}/collect-cod`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${riderA1Token}` }
    });
    assert(resDupCOD.status === 400, 'Duplicate COD collection is rejected with 400 Bad Request');

    // 5g. Successful Delivery After COD Collection
    const resDeliver = await fetch(`${baseUrl}/${createdOrderId}/delivered`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${riderA1Token}` }
    });
    const deliverData = await resDeliver.json();
    assert(resDeliver.status === 200, 'PATCH /api/orders/:id/delivered returns 200 OK');
    assert(deliverData.data.status === 'delivered', 'Order status transitioned to delivered');

    // =========================================================================
    // 6. CONCURRENCY & RACE CONDITION VERIFICATION
    // =========================================================================
    console.log('\n--- 6. Concurrency & Race Condition Verification ---');

    // Product Saffron has stock: 1
    // Create two simultaneous pending orders for Saffron (each requesting quantity: 1)
    const [resRaceOrder1, resRaceOrder2] = await Promise.all([
      fetch(`${baseUrl}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cust1Token}` },
        body: JSON.stringify({
          shopId: shopAlpha._id,
          items: [{ productId: prodScarce._id, quantity: 1 }],
          customerName: 'OrderTest Customer One',
          phone: '+919876543210',
          address: '123 Green Street'
        })
      }),
      fetch(`${baseUrl}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cust2Token}` },
        body: JSON.stringify({
          shopId: shopAlpha._id,
          items: [{ productId: prodScarce._id, quantity: 1 }],
          customerName: 'OrderTest Customer Two',
          phone: '+919876543211',
          address: '456 Red Street'
        })
      })
    ]);

    const raceData1 = await resRaceOrder1.json();
    const raceData2 = await resRaceOrder2.json();
    assert(resRaceOrder1.status === 201 && resRaceOrder2.status === 201, 'Both customers successfully created pending orders for scarce item');

    const raceOrder1Id = raceData1.data.id;
    const raceOrder2Id = raceData2.data.id;

    // Concurrently trigger shop manager confirmation for BOTH orders
    console.log('Triggering concurrent shop manager confirmations for scarce product (stock: 1)...');
    const [confirmRes1, confirmRes2] = await Promise.all([
      fetch(`${baseUrl}/${raceOrder1Id}/confirm`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${mgrAlphaToken}` }
      }),
      fetch(`${baseUrl}/${raceOrder2Id}/confirm`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${mgrAlphaToken}` }
      })
    ]);

    const statuses = [confirmRes1.status, confirmRes2.status];
    assert(statuses.includes(200), 'Exactly one concurrent confirmation succeeded with 200 OK');
    assert(statuses.includes(409), 'The second concurrent confirmation was rejected with 409 Conflict');

    // Inspect final stock of scarce product: MUST BE 0, NEVER NEGATIVE!
    const pScarceFinal = await Product.findById(prodScarce._id);
    assert(pScarceFinal.stock === 0, 'Atomic conditional update prevented overselling: final stock is exactly 0 (not negative)');

    // Verify winning order is confirmed and losing order is still pending
    const winningOrderId = confirmRes1.status === 200 ? raceOrder1Id : raceOrder2Id;
    const losingOrderId = confirmRes1.status === 200 ? raceOrder2Id : raceOrder1Id;

    const winningOrder = await Order.findById(winningOrderId);
    const losingOrder = await Order.findById(losingOrderId);
    assert(winningOrder.status === 'confirmed', 'Winning order is confirmed');
    assert(losingOrder.status === 'pending', 'Losing order remains pending without corrupted inventory state');

    console.log('\n======================================================');
    console.log(`TOTAL TESTS PASSED: ${passCount}`);
    console.log(`TOTAL TESTS FAILED: ${failCount}`);
    if (failCount === 0) {
      console.log('ALL ORDER LIFECYCLE, INVENTORY & COD TESTS PASSED!');
    }
    console.log('======================================================\n');
  } catch (err) {
    console.error('Test suite error:', err);
    failCount++;
  } finally {
    console.log('Cleaning up test fixtures from database...');
    await Order.deleteMany({ customerName: { $regex: /^OrderTest/ } });
    await Product.deleteMany({ name: { $regex: /^OrderTest/ } });
    await Shop.deleteMany({ name: { $regex: /^OrderTest/ } });
    await Town.deleteMany({ name: { $regex: /^OrderTest/ } });
    await User.deleteMany({ email: { $regex: /@ordertest\.test$/ } });

    if (server) {
      server.close();
    }
    if (mongoose.connection.readyState === 1) {
      await mongoose.disconnect();
    }
    process.exit(failCount === 0 ? 0 : 1);
  }
}

runOrderTests();
