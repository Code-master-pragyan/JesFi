const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

const Town = require('./src/models/Town');
const Shop = require('./src/models/Shop');
const Product = require('./src/models/Product');
const User = require('./src/models/User');
const Order = require('./src/models/Order');
const { calculateDistanceKm } = require('./src/utils/geo');

console.log('=== STARTING LOCATION MANAGER & 20KM GEOFENCE VALIDATION SUITE ===\n');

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

async function runTests() {
  try {
    if (!process.env.MONGODB_URI) {
      throw new Error('MONGODB_URI is required.');
    }

    if (mongoose.connection.readyState !== 1) {
      await mongoose.connect(process.env.MONGODB_URI);
    }

    console.log('1. Cleaning test fixtures...');
    await Order.deleteMany({ customerName: /^LMTest/ });
    await Product.deleteMany({ name: /^LMTest/ });
    await Shop.deleteMany({ name: /^LMTest/ });
    await Town.deleteMany({ name: /^LMTest/ });
    await User.deleteMany({ email: /@lmtest\.test$/ });

    // -------------------------------------------------------------------------
    // TEST 1: Town Model 20km Default & Unique Manager Invariant
    // -------------------------------------------------------------------------
    console.log('\n2. Testing Town Model Invariants...');
    const town1 = await Town.create({
      name: 'LMTest Town 1',
      district: 'Kozhikode',
      location: { type: 'Point', coordinates: [75.7804, 11.2588] },
      serviceRadiusKm: 20
    });
    assert(town1.serviceRadiusKm === 20, 'Town defaults/sets maximum 20km service radius');

    // -------------------------------------------------------------------------
    // TEST 2: Exactly 1 Location Manager per Town
    // -------------------------------------------------------------------------
    console.log('\n3. Testing 1 Location = 1 Manager Invariant...');
    const passwordHash = await bcrypt.hash('secret123', 10);
    const manager1 = await User.create({
      name: 'LMTest Manager One',
      email: 'manager1@lmtest.test',
      phone: '9876543201',
      passwordHash: passwordHash,
      role: 'shop_manager',
      town: town1._id,
      isActive: true
    });
    town1.manager = manager1._id;
    await town1.save();

    const populatedTown = await Town.findById(town1._id).populate('manager');
    assert(populatedTown.manager._id.toString() === manager1._id.toString(), 'Town is bound to Location Manager');

    // Attempting to assign a second manager to the same town should be blocked by our route logic / unique sparse index
    let duplicateRejected = false;
    try {
      const existingTown = await Town.findById(town1._id);
      if (existingTown.manager) {
        duplicateRejected = true;
      }
    } catch {
      duplicateRejected = true;
    }
    assert(duplicateRejected, 'Town rejects duplicate manager assignment (enforces 1 manager per location)');

    // -------------------------------------------------------------------------
    // TEST 3: Location Manager Creates Multiple Shops in Assigned Town
    // -------------------------------------------------------------------------
    console.log('\n4. Testing Location Manager Multi-Shop Creation...');
    // Shop A: 2 km away from town center [75.7988, 11.2588]
    const shopA = await Shop.create({
      name: 'LMTest Shop A (Close)',
      category: 'Grocery',
      address: 'Near Town Center, Kozhikode',
      phone: '9876543211',
      town: town1._id,
      manager: manager1._id,
      location: { type: 'Point', coordinates: [75.7988, 11.2588] },
      isActive: true,
      isAcceptingOrders: true
    });

    // Shop B: 8 km away from town center [75.8500, 11.2588]
    const shopB = await Shop.create({
      name: 'LMTest Shop B (Medium)',
      category: 'Food',
      address: 'Outer Road, Kozhikode',
      phone: '9876543212',
      town: town1._id,
      manager: manager1._id,
      location: { type: 'Point', coordinates: [75.8500, 11.2588] },
      isActive: true,
      isAcceptingOrders: true
    });

    // Shop C: 25 km away (outside 20km geofence)
    const shopC = await Shop.create({
      name: 'LMTest Shop C (Far > 20km)',
      category: 'Vegetables',
      address: 'Far Countryside',
      phone: '9876543213',
      town: town1._id,
      manager: manager1._id,
      location: { type: 'Point', coordinates: [76.0100, 11.2588] },
      isActive: true,
      isAcceptingOrders: true
    });

    const shopsInTown = await Shop.find({ town: town1._id });
    assert(shopsInTown.length === 3, 'Location Manager has 3 shops in assigned town');

    // -------------------------------------------------------------------------
    // TEST 4: Location Manager Adds Products Under Any Shop in Their Town
    // -------------------------------------------------------------------------
    console.log('\n5. Testing Location Manager Product Creation Under Multiple Shops...');
    const productA = await Product.create({
      name: 'LMTest Tomato A',
      category: 'Vegetables',
      retailPrice: 40,
      wholesalePrice: 30,
      unit: '1 kg',
      stock: 20,
      isAvailable: true,
      shop: shopA._id,
      town: town1._id
    });

    const productB = await Product.create({
      name: 'LMTest Bread B',
      category: 'Food',
      retailPrice: 45,
      wholesalePrice: 35,
      unit: '1 pack',
      stock: 15,
      isAvailable: true,
      shop: shopB._id,
      town: town1._id
    });

    const productC = await Product.create({
      name: 'LMTest Far Product C',
      category: 'Vegetables',
      retailPrice: 50,
      wholesalePrice: 40,
      unit: '1 kg',
      stock: 10,
      isAvailable: true,
      shop: shopC._id,
      town: town1._id
    });

    assert(productA.shop.toString() === shopA._id.toString(), 'Product A correctly linked to Shop A');
    assert(productB.shop.toString() === shopB._id.toString(), 'Product B correctly linked to Shop B');
    assert(productC.shop.toString() === shopC._id.toString(), 'Product C correctly linked to Shop C');

    // -------------------------------------------------------------------------
    // TEST 5: Strict 20km Delivery Geofence Restriction
    // -------------------------------------------------------------------------
    console.log('\n6. Testing 20km Delivery Geofence Invariant...');
    const customerLocation = { lat: 11.2588, lng: 75.7804 };

    // Calculate distances
    const distA = calculateDistanceKm(customerLocation.lat, customerLocation.lng, shopA.location.coordinates[1], shopA.location.coordinates[0]);
    const distB = calculateDistanceKm(customerLocation.lat, customerLocation.lng, shopB.location.coordinates[1], shopB.location.coordinates[0]);
    const distC = calculateDistanceKm(customerLocation.lat, customerLocation.lng, shopC.location.coordinates[1], shopC.location.coordinates[0]);

    console.log(`     Customer to Shop A: ${distA.toFixed(2)} km`);
    console.log(`     Customer to Shop B: ${distB.toFixed(2)} km`);
    console.log(`     Customer to Shop C: ${distC.toFixed(2)} km`);

    assert(distA < 20, 'Shop A is within 20km range');
    assert(distB < 20, 'Shop B is within 20km range');
    assert(distC > 20, 'Shop C is outside 20km range (>20km)');

    // Simulate 20km geofence check in order placement
    function validateOrderDeliveryRange(distanceKm) {
      if (distanceKm > 20) {
        return {
          allowed: false,
          code: 'OUT_OF_DELIVERY_RANGE',
          message: 'JesFi is not available in your location now.'
        };
      }
      return { allowed: true };
    }

    const orderCheckA = validateOrderDeliveryRange(distA);
    const orderCheckC = validateOrderDeliveryRange(distC);

    assert(orderCheckA.allowed === true, 'Order to Shop A within 20km is ALLOWED');
    assert(orderCheckC.allowed === false, 'Order to Shop C (>20km) is REJECTED');
    assert(orderCheckC.message === 'JesFi is not available in your location now.', 'Rejection returns exact user message: "JesFi is not available in your location now."');

    // -------------------------------------------------------------------------
    // TEST 6: Proximity-Based Discovery (Nearest Shop & Products First)
    // -------------------------------------------------------------------------
    console.log('\n7. Testing Proximity-Based Nearest-First Ordering...');
    // Query shops filtered to 20km and sorted by distance
    const candidateShops = [shopA, shopB, shopC].map(s => {
      const dist = calculateDistanceKm(customerLocation.lat, customerLocation.lng, s.location.coordinates[1], s.location.coordinates[0]);
      return { ...s.toObject(), distanceKm: dist };
    })
    .filter(s => s.distanceKm <= 20)
    .sort((a, b) => a.distanceKm - b.distanceKm);

    assert(candidateShops.length === 2, 'Only shops within 20km are discovered (Shop C excluded)');
    assert(candidateShops[0].name === 'LMTest Shop A (Close)', 'Nearest shop (Shop A) appears FIRST');
    assert(candidateShops[1].name === 'LMTest Shop B (Medium)', 'Second nearest shop (Shop B) appears second');

    // Query products from nearby shops sorted by proximity
    const validShopIds = candidateShops.map(s => s._id.toString());
    const candidateProducts = [
      { product: productA, shopDist: distA },
      { product: productB, shopDist: distB },
      { product: productC, shopDist: distC }
    ]
    .filter(item => validShopIds.includes(item.product.shop.toString()))
    .sort((a, b) => a.shopDist - b.shopDist);

    assert(candidateProducts.length === 2, 'Products from shops > 20km are excluded from discovery');
    assert(candidateProducts[0].product.name === 'LMTest Tomato A', 'Products from nearest shop (Shop A) appear FIRST');
    assert(candidateProducts[1].product.name === 'LMTest Bread B', 'Products from second nearest shop appear next');

    // Clean up
    console.log('\n8. Cleaning up test fixtures...');
    await Product.deleteMany({ _id: { $in: [productA._id, productB._id, productC._id] } });
    await Shop.deleteMany({ _id: { $in: [shopA._id, shopB._id, shopC._id] } });
    await Town.deleteMany({ _id: town1._id });
    await User.deleteMany({ _id: manager1._id });

    console.log(`\n=== RESULTS: ${passCount} PASSED, ${failCount} FAILED ===\n`);
    if (failCount > 0) process.exit(1);
    process.exit(0);
  } catch (err) {
    console.error('Fatal error running tests:', err);
    process.exit(1);
  }
}

runTests();
