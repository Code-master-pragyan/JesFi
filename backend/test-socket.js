require('dotenv').config();
const http = require('http');
const express = require('express');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { io: ClientIO } = require('socket.io-client');

const Town = require('./src/models/Town');
const Shop = require('./src/models/Shop');
const Product = require('./src/models/Product');
const User = require('./src/models/User');
const Order = require('./src/models/Order');

const socketServer = require('./src/socket');
const ordersRouter = require('./src/routes/orders');
const { updateRiderLocation } = require('./src/services/location');

console.log('=== STARTING JESFI v2.0 SOCKET.IO REAL-TIME & TRACKING TEST SUITE ===\n');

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

function waitForEvent(socket, eventName, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timeout waiting for event '${eventName}' after ${timeoutMs}ms`));
    }, timeoutMs);
    socket.once(eventName, (data) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}

function emitWithAck(socket, eventName, data, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timeout waiting for ack on '${eventName}' after ${timeoutMs}ms`));
    }, timeoutMs);
    socket.emit(eventName, data, (res) => {
      clearTimeout(timer);
      resolve(res);
    });
  });
}

async function runSocketTests() {
  let server = null;
  const activeClients = [];

  const createClient = (token, port) => {
    const client = ClientIO(`http://127.0.0.1:${port}`, {
      auth: { token },
      transports: ['websocket'],
      forceNew: true,
      reconnection: false
    });
    activeClients.push(client);
    return client;
  };

  try {
    const JWT_SECRET = process.env.JWT_SECRET || 'test_secret_for_socket_testing_32chars';
    process.env.JWT_SECRET = JWT_SECRET;

    if (!process.env.MONGODB_URI) {
      throw new Error('MONGODB_URI is required for Socket.IO tests.');
    }

    if (mongoose.connection.readyState !== 1) {
      await mongoose.connect(process.env.MONGODB_URI);
    }

    // 1. SETUP TEST FIXTURES
    console.log('1. Setting up test fixtures in MongoDB...');

    // Clean up stale test data
    await Order.deleteMany({ customerName: { $regex: /^SocketTest/ } });
    await Product.deleteMany({ name: { $regex: /^SocketTest/ } });
    await Shop.deleteMany({ name: { $regex: /^SocketTest/ } });
    await Town.deleteMany({ name: { $regex: /^SocketTest/ } });
    await User.deleteMany({ email: { $regex: /@sockettest\.test$/ } });

    // Town
    const townAlpha = await Town.create({
      name: 'SocketTest Town Alpha',
      district: 'Kozhikode',
      location: { type: 'Point', coordinates: [75.7804, 11.2588] },
      serviceRadiusKm: 10,
      isActive: true
    });

    const townBeta = await Town.create({
      name: 'SocketTest Town Beta',
      district: 'Kozhikode',
      location: { type: 'Point', coordinates: [75.8900, 11.2800] },
      serviceRadiusKm: 12,
      isActive: true
    });

    // Users
    const customer1 = await User.create({
      name: 'SocketTest Customer One',
      email: 'customer1@sockettest.test',
      phone: '+919876540001',
      passwordHash: 'hash',
      role: 'customer',
      isActive: true
    });

    const customer2 = await User.create({
      name: 'SocketTest Customer Two',
      email: 'customer2@sockettest.test',
      phone: '+919876540002',
      passwordHash: 'hash',
      role: 'customer',
      isActive: true
    });

    const managerAlpha = await User.create({
      name: 'SocketTest Manager Alpha',
      email: 'manager.alpha@sockettest.test',
      passwordHash: 'hash',
      role: 'shop_manager',
      isActive: true
    });

    const managerBeta = await User.create({
      name: 'SocketTest Manager Beta',
      email: 'manager.beta@sockettest.test',
      passwordHash: 'hash',
      role: 'shop_manager',
      isActive: true
    });

    const riderAlpha = await User.create({
      name: 'SocketTest Rider Alpha',
      email: 'rider.alpha@sockettest.test',
      phone: '+919876500001',
      passwordHash: 'hash',
      role: 'rider',
      town: townAlpha._id,
      isActive: true
    });

    const riderBeta = await User.create({
      name: 'SocketTest Rider Beta',
      email: 'rider.beta@sockettest.test',
      phone: '+919876500002',
      passwordHash: 'hash',
      role: 'rider',
      town: townBeta._id,
      isActive: true
    });

    const superAdmin = await User.create({
      name: 'SocketTest Super Admin',
      email: 'admin@sockettest.test',
      passwordHash: 'hash',
      role: 'super_admin',
      isActive: true
    });

    const deactivatedUser = await User.create({
      name: 'SocketTest Deactivated User',
      email: 'deactivated@sockettest.test',
      passwordHash: 'hash',
      role: 'customer',
      isActive: false
    });

    // Shops
    const shopAlpha = await Shop.create({
      name: 'SocketTest Shop Alpha',
      town: townAlpha._id,
      category: 'Grocery',
      address: 'Shop 1, Main Market',
      location: { type: 'Point', coordinates: [75.7810, 11.2590] },
      phone: '+919999111111',
      manager: managerAlpha._id,
      commissionRate: 10,
      isActive: true
    });
    managerAlpha.shop = shopAlpha._id;
    await managerAlpha.save();

    const shopBeta = await Shop.create({
      name: 'SocketTest Shop Beta',
      town: townBeta._id,
      category: 'Grocery',
      address: 'Shop 2, Beta Road',
      location: { type: 'Point', coordinates: [75.8910, 11.2810] },
      phone: '+919999222222',
      manager: managerBeta._id,
      commissionRate: 10,
      isActive: true
    });
    managerBeta.shop = shopBeta._id;
    await managerBeta.save();

    // Products
    const prodAlpha = await Product.create({
      shop: shopAlpha._id,
      town: townAlpha._id,
      name: 'SocketTest Golden Apples',
      category: 'Fruits & Vegetables',
      price: 150,
      costPrice: 110,
      stock: 50,
      isAvailable: true
    });

    // Tokens
    const cust1Token = jwt.sign({ sub: customer1._id, role: 'customer' }, JWT_SECRET);
    const cust2Token = jwt.sign({ sub: customer2._id, role: 'customer' }, JWT_SECRET);
    const mgrAlphaToken = jwt.sign({ sub: managerAlpha._id, role: 'shop_manager', shop: shopAlpha._id }, JWT_SECRET);
    const mgrBetaToken = jwt.sign({ sub: managerBeta._id, role: 'shop_manager', shop: shopBeta._id }, JWT_SECRET);
    const riderAlphaToken = jwt.sign({ sub: riderAlpha._id, role: 'rider', town: townAlpha._id }, JWT_SECRET);
    const riderBetaToken = jwt.sign({ sub: riderBeta._id, role: 'rider', town: townBeta._id }, JWT_SECRET);
    const adminToken = jwt.sign({ sub: superAdmin._id, role: 'super_admin' }, JWT_SECRET);
    const deactToken = jwt.sign({ sub: deactivatedUser._id, role: 'customer' }, JWT_SECRET);

    const expiredToken = jwt.sign({ sub: customer1._id, role: 'customer' }, JWT_SECRET, { expiresIn: '-10s' });
    const invalidSignatureToken = jwt.sign({ sub: customer1._id, role: 'customer' }, 'wrong_secret_12345678901234567890');

    // 2. SETUP TEST HTTP EXPRESS & SOCKET.IO SERVER
    console.log('\n2. Starting Test Express HTTP + Socket.IO Server...');
    const app = express();
    app.use(express.json());
    app.use('/api/orders', ordersRouter);

    server = http.createServer(app);
    socketServer.init(server, '*');

    await new Promise(resolve => server.listen(0, resolve));
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}/api/orders`;
    console.log(`Test API & Socket Server running on port ${port}\n`);

    // =========================================================================
    // 3. SOCKET AUTHENTICATION TESTS
    // =========================================================================
    console.log('--- 3. Socket.IO Authentication Middleware ---');

    // 3a. Valid token connects successfully
    const clientCust1 = createClient(cust1Token, port);
    await new Promise((resolve, reject) => {
      clientCust1.on('connect', resolve);
      clientCust1.on('connect_error', reject);
    });
    assert(clientCust1.connected === true, 'Valid JWT connects successfully to Socket.IO server');

    // 3b. Missing token rejected
    const clientNoToken = createClient('', port);
    const noTokenErr = await new Promise(resolve => clientNoToken.on('connect_error', resolve));
    assert(noTokenErr.message.includes('Authentication failed: Missing token'), 'Connection without token is rejected');

    // 3c. Invalid signature token rejected
    const clientInvalidSig = createClient(invalidSignatureToken, port);
    const invalidSigErr = await new Promise(resolve => clientInvalidSig.on('connect_error', resolve));
    assert(invalidSigErr.message.includes('Authentication failed: Invalid token'), 'Connection with invalid signature is rejected');

    // 3d. Expired token rejected
    const clientExpired = createClient(expiredToken, port);
    const expiredErr = await new Promise(resolve => clientExpired.on('connect_error', resolve));
    assert(expiredErr.message.includes('Authentication failed: Token has expired'), 'Connection with expired token is rejected');

    // 3e. Deactivated user rejected
    const clientDeactivated = createClient(deactToken, port);
    const deactErr = await new Promise(resolve => clientDeactivated.on('connect_error', resolve));
    assert(deactErr.message.includes('Authentication failed: Account is deactivated'), 'Connection from deactivated account is rejected');

    // =========================================================================
    // 4. CANONICAL ROOM MEMBERSHIP & AUTHORIZATION TESTS
    // =========================================================================
    console.log('\n--- 4. Canonical Room Membership & Authorization ---');

    const clientMgrAlpha = createClient(mgrAlphaToken, port);
    const clientMgrBeta = createClient(mgrBetaToken, port);
    const clientRiderAlpha = createClient(riderAlphaToken, port);
    const clientRiderBeta = createClient(riderBetaToken, port);
    const clientCust2 = createClient(cust2Token, port);
    const clientAdmin = createClient(adminToken, port);

    await Promise.all([
      new Promise(r => clientMgrAlpha.on('connect', r)),
      new Promise(r => clientMgrBeta.on('connect', r)),
      new Promise(r => clientRiderAlpha.on('connect', r)),
      new Promise(r => clientRiderBeta.on('connect', r)),
      new Promise(r => clientCust2.on('connect', r)),
      new Promise(r => clientAdmin.on('connect', r))
    ]);

    // Create an order in Shop Alpha owned by Customer 1
    const testOrder = await Order.create({
      customer: customer1._id,
      customerName: 'SocketTest Customer One',
      phone: '+919876540001',
      address: '123 Market Road, Town Alpha',
      deliveryLocation: { lat: 11.2588, lng: 75.7804 },
      shop: shopAlpha._id,
      town: townAlpha._id,
      items: [{
        product: prodAlpha._id,
        name: prodAlpha.name,
        price: prodAlpha.price,
        costPrice: prodAlpha.costPrice,
        quantity: 2
      }],
      subtotal: 300,
      deliveryFee: 35,
      totalAmount: 335,
      status: 'pending',
      statusHistory: [{ status: 'pending', at: new Date() }],
      financials: { platformCommissionRate: 10, platformCommissionAmount: 30, shopPayoutAmount: 270, riderPayoutAmount: 35, platformNetProfit: 30 },
      inventory: { reserved: false },
      payment: { method: 'COD', status: 'pending', depositStatus: 'not_collected' }
    });

    const orderId = testOrder._id.toString();

    // 4a. Customer 1 can join their own order room
    const joinResCust1 = await emitWithAck(clientCust1, 'order:join', { orderId });
    assert(joinResCust1.success === true, 'Customer 1 successfully joins own order room (order:join)');

    // 4b. Customer 2 CANNOT join Customer 1 order room
    const joinResCust2 = await emitWithAck(clientCust2, 'order:join', { orderId });
    assert(joinResCust2.success === false, 'Customer 2 is blocked from joining Customer 1 order room');

    // 4c. Shop Manager Alpha CAN join order room for Shop Alpha
    const joinResMgrAlpha = await emitWithAck(clientMgrAlpha, 'order:join', { orderId });
    assert(joinResMgrAlpha.success === true, 'Shop Manager Alpha joins order room belonging to their shop');

    // 4d. Shop Manager Beta CANNOT join order room for Shop Alpha
    const joinResMgrBeta = await emitWithAck(clientMgrBeta, 'order:join', { orderId });
    assert(joinResMgrBeta.success === false, 'Shop Manager Beta is blocked from joining Shop Alpha order room');

    // 4e. Unassigned Rider Alpha CANNOT join order room prior to assignment
    const joinResRiderUnassigned = await emitWithAck(clientRiderAlpha, 'order:join', { orderId });
    assert(joinResRiderUnassigned.success === false, 'Rider Alpha cannot join order room before being assigned');

    // 4f. Super Admin CAN join any order room
    const joinResAdmin = await emitWithAck(clientAdmin, 'order:join', { orderId });
    assert(joinResAdmin.success === true, 'Super Admin can join any order room for platform auditing');

    // 4g. Shop Manager Beta CANNOT join Shop Alpha room
    const joinShopBetaOnAlpha = await emitWithAck(clientMgrBeta, 'shop:join', { shopId: shopAlpha._id.toString() });
    assert(joinShopBetaOnAlpha.success === false, 'Shop Manager Beta is blocked from joining Shop Alpha room');

    // 4h. Super Admin CAN join town operational room
    const joinTownAdmin = await emitWithAck(clientAdmin, 'town:join', { townId: townAlpha._id.toString() });
    assert(joinTownAdmin.success === true, 'Super Admin can join town operational room (town:join)');

    // 4i. Rider or unassigned role CANNOT join town operational room
    const joinTownRider = await emitWithAck(clientRiderAlpha, 'town:join', { townId: townAlpha._id.toString() });
    assert(joinTownRider.success === false, 'Rider is blocked from joining town operational room');

    // =========================================================================
    // 5. ORDER LIFECYCLE EVENT BROADCASTING TESTS
    // =========================================================================
    console.log('\n--- 5. Order Lifecycle Event Broadcasting ---');

    // 5a. Customer creates a new order -> Notifies Shop Alpha room (order:created & shop:new_order)
    console.log('Testing order creation event emission to shop manager...');
    const orderCreatedPromise = waitForEvent(clientMgrAlpha, 'order:created');
    const shopNewOrderPromise = waitForEvent(clientMgrAlpha, 'shop:new_order');

    const resCreateOrder = await fetch(`${baseUrl}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cust1Token}` },
      body: JSON.stringify({
        shopId: shopAlpha._id,
        items: [{ productId: prodAlpha._id, quantity: 1 }],
        customerName: 'SocketTest Customer One',
        phone: '+919876540001',
        address: '123 Market Road'
      })
    });
    assert(resCreateOrder.status === 201, 'Order created via REST API returns 201 Created');

    const [createdEvent, shopEvent] = await Promise.all([orderCreatedPromise, shopNewOrderPromise]);
    assert(createdEvent.orderId !== undefined && createdEvent.status === 'pending', 'Shop Manager Alpha received order:created event');
    assert(shopEvent.orderId === createdEvent.orderId, 'Shop Manager Alpha received shop:new_order event');
    assert(createdEvent.costPrice === undefined && createdEvent.financials === undefined, 'order:created event payload does not leak costPrice or financials');

    const liveOrderId = createdEvent.orderId;

    // Have Customer 1 join the new live order room
    await emitWithAck(clientCust1, 'order:join', { orderId: liveOrderId });

    // 5b. Shop confirms order -> Emits order:confirmed to customer
    console.log('Testing order confirmation event emission...');
    const confirmedPromise = waitForEvent(clientCust1, 'order:confirmed');

    const resConfirm = await fetch(`${baseUrl}/${liveOrderId}/confirm`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${mgrAlphaToken}` }
    });
    assert(resConfirm.status === 200, 'Order confirmation returns 200 OK');

    const confirmedEvent = await confirmedPromise;
    assert(confirmedEvent.orderId === liveOrderId && confirmedEvent.status === 'confirmed', 'Customer received real-time order:confirmed event');

    // 5c. Shop marks preparing -> Emits order:preparing
    const prepPromise = waitForEvent(clientCust1, 'order:preparing');
    await fetch(`${baseUrl}/${liveOrderId}/preparing`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${mgrAlphaToken}` }
    });
    const prepEvent = await prepPromise;
    assert(prepEvent.status === 'preparing', 'Customer received real-time order:preparing event');

    // 5d. Shop marks ready for pickup -> Emits order:ready_for_pickup with committed minutes
    const readyPromise = waitForEvent(clientCust1, 'order:ready_for_pickup');
    await fetch(`${baseUrl}/${liveOrderId}/ready`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${mgrAlphaToken}` },
      body: JSON.stringify({ estimatedDeliveryMinutes: 25 })
    });
    const readyEvent = await readyPromise;
    assert(readyEvent.status === 'ready_for_pickup' && readyEvent.estimatedDeliveryMinutes === 25, 'Customer received order:ready_for_pickup with committed 25 minutes');

    // 5e. Shop assigns rider -> Notifies assigned rider room (user:riderId)
    const riderAssignPromise = waitForEvent(clientRiderAlpha, 'order:rider_assigned');
    const orderRiderPromise = waitForEvent(clientCust1, 'order:rider_assigned');

    await fetch(`${baseUrl}/${liveOrderId}/assign-rider`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${mgrAlphaToken}` },
      body: JSON.stringify({ riderId: riderAlpha._id })
    });

    const [riderEvent, custRiderEvent] = await Promise.all([riderAssignPromise, orderRiderPromise]);
    assert(riderEvent.orderId === liveOrderId, 'Rider Alpha received order:rider_assigned in their private user room');
    assert(custRiderEvent.rider.name === 'SocketTest Rider Alpha', 'Customer received order:rider_assigned with rider details');

    // Now that Rider Alpha is assigned, Rider Alpha CAN join order room
    const riderJoinRes = await emitWithAck(clientRiderAlpha, 'order:join', { orderId: liveOrderId });
    assert(riderJoinRes.success === true, 'Assigned Rider Alpha can now join order room');

    // 5f. Rider picks up order -> Emits order:out_for_delivery to customer & shop
    const outCustPromise = waitForEvent(clientCust1, 'order:out_for_delivery');
    const outShopPromise = waitForEvent(clientMgrAlpha, 'order:out_for_delivery');

    await fetch(`${baseUrl}/${liveOrderId}/pickup`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${riderAlphaToken}` }
    });

    const [outCust, outShop] = await Promise.all([outCustPromise, outShopPromise]);
    assert(outCust.status === 'out_for_delivery', 'Customer received order:out_for_delivery event');
    assert(outShop.status === 'out_for_delivery', 'Shop Manager received order:out_for_delivery event');

    // =========================================================================
    // 6. LIVE RIDER GPS TRACKING TESTS
    // =========================================================================
    console.log('\n--- 6. Live Rider GPS Tracking via Socket.IO ---');

    // 6a. Assigned rider publishes location update while out_for_delivery
    const locationPromise = waitForEvent(clientCust1, 'rider:location_updated');

    const updateRes = await emitWithAck(clientRiderAlpha, 'rider:location_update', {
      orderId: liveOrderId,
      lat: 11.2600,
      lng: 75.7820
    });
    assert(updateRes.success === true, 'Assigned rider published location update successfully');

    const locEvent = await locationPromise;
    assert(locEvent.orderId === liveOrderId, 'Customer received real-time rider:location_updated event');
    assert(locEvent.location.lat === 11.2600 && locEvent.location.lng === 75.7820, 'Location event payload contains exact coordinates');

    // Verify coordinates persisted in MongoDB
    const persistedOrder = await Order.findById(liveOrderId);
    assert(persistedOrder.riderLocation.lat === 11.2600 && persistedOrder.riderLocation.lng === 75.7820, 'Latest coordinates persisted to Order document in MongoDB');

    // 6b. Customer cannot submit rider coordinates
    const custLocRes = await emitWithAck(clientCust1, 'rider:location_update', {
      orderId: liveOrderId,
      lat: 11.2600,
      lng: 75.7820
    });
    assert(custLocRes.success === false, 'Customer attempting to publish rider location is rejected');

    // 6c. Unassigned rider cannot submit location
    const unassignedLocRes = await emitWithAck(clientRiderBeta, 'rider:location_update', {
      orderId: liveOrderId,
      lat: 11.2600,
      lng: 75.7820
    });
    assert(unassignedLocRes.success === false, 'Unassigned Rider Beta cannot update location for this order');

    // 6d. Invalid coordinates are rejected
    const invalidCoordsRes = await emitWithAck(clientRiderAlpha, 'rider:location_update', {
      orderId: liveOrderId,
      lat: 999.0, // Invalid latitude!
      lng: 75.7820
    });
    assert(invalidCoordsRes.success === false, 'Invalid GPS coordinates (>90 lat) rejected by validation');

    // 6e. Customer 2 (not in room) does NOT receive rider location
    let customer2Received = false;
    clientCust2.on('rider:location_updated', () => { customer2Received = true; });

    await emitWithAck(clientRiderAlpha, 'rider:location_update', {
      orderId: liveOrderId,
      lat: 11.2610,
      lng: 75.7830
    });
    await new Promise(r => setTimeout(r, 200));
    assert(customer2Received === false, 'Unrelated Customer 2 did not receive rider location event');

    // =========================================================================
    // 7. REST & SOCKET LOCATION CONSOLIDATION AUDIT TEST
    // =========================================================================
    console.log('\n--- 7. REST & Socket GPS Harmonization ---');

    // REST PATCH /api/orders/:id/location uses the same authoritative service
    const locRESTPromise = waitForEvent(clientCust1, 'rider:location_updated');
    const resRESTLoc = await fetch(`${baseUrl}/${liveOrderId}/location`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${riderAlphaToken}` },
      body: JSON.stringify({ lat: 11.2625, lng: 75.7845 })
    });
    assert(resRESTLoc.status === 200, 'REST PATCH /location succeeds and uses shared location service');

    const restLocEvent = await locRESTPromise;
    assert(restLocEvent.location.lat === 11.2625, 'REST update triggered rider:location_updated Socket event');

    // Collect COD and mark delivered
    await fetch(`${baseUrl}/${liveOrderId}/collect-cod`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${riderAlphaToken}` }
    });

    const deliveredPromise = waitForEvent(clientCust1, 'order:delivered');
    await fetch(`${baseUrl}/${liveOrderId}/delivered`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${riderAlphaToken}` }
    });
    const deliveredEvent = await deliveredPromise;
    assert(deliveredEvent.status === 'delivered', 'Customer received order:delivered event upon delivery completion');

    // Location updates after delivery must be rejected
    const postDeliveryLoc = await emitWithAck(clientRiderAlpha, 'rider:location_update', {
      orderId: liveOrderId,
      lat: 11.2650,
      lng: 75.7850
    });
    assert(postDeliveryLoc.success === false, 'Location update rejected after order status is delivered');

    // =========================================================================
    // 8. RECONNECTION & STATE RESILIENCE TESTS
    // =========================================================================
    console.log('\n--- 8. Reconnection & Room State Recovery ---');

    // Simulate disconnection of Customer 1
    clientCust1.disconnect();
    assert(clientCust1.connected === false, 'Customer 1 client successfully disconnected');

    // Reconnect Customer 1 client with valid token
    const clientCust1Reconnected = createClient(cust1Token, port);
    await new Promise(r => clientCust1Reconnected.on('connect', r));
    assert(clientCust1Reconnected.connected === true, 'Customer 1 successfully reconnected with valid JWT');

    // Rejoin authorized order room after reconnect
    const rejoinRes = await emitWithAck(clientCust1Reconnected, 'order:join', { orderId: liveOrderId });
    assert(rejoinRes.success === true, 'Reconnected Customer 1 successfully rejoined authorized order room');

    // Verify latest persisted state can be fetched via REST
    const resRestState = await fetch(`${baseUrl}/${liveOrderId}`, {
      headers: { Authorization: `Bearer ${cust1Token}` }
    });
    const restStateData = await resRestState.json();
    assert(restStateData.data.status === 'delivered', 'Reconnected customer can retrieve latest persisted order status');
    assert(restStateData.data.riderLocation.lat === 11.2625, 'Reconnected customer retrieves latest persisted rider location');

    console.log('\n======================================================');
    console.log(`TOTAL TESTS PASSED: ${passCount}`);
    console.log(`TOTAL TESTS FAILED: ${failCount}`);
    if (failCount === 0) {
      console.log('ALL SOCKET.IO REAL-TIME & TRACKING TESTS PASSED!');
    }
    console.log('======================================================\n');
  } catch (err) {
    console.error('Test suite error:', err);
    failCount++;
  } finally {
    console.log('Cleaning up test fixtures and closing sockets...');
    for (const c of activeClients) {
      try { c.disconnect(); } catch {}
    }
    await Order.deleteMany({ customerName: { $regex: /^SocketTest/ } });
    await Product.deleteMany({ name: { $regex: /^SocketTest/ } });
    await Shop.deleteMany({ name: { $regex: /^SocketTest/ } });
    await Town.deleteMany({ name: { $regex: /^SocketTest/ } });
    await User.deleteMany({ email: { $regex: /@sockettest\.test$/ } });

    if (server) {
      server.close();
    }
    if (mongoose.connection.readyState === 1) {
      await mongoose.disconnect();
    }
    process.exit(failCount === 0 ? 0 : 1);
  }
}

runSocketTests();

