const mongoose = require('mongoose');
const path = require('path');

const modelsDir = path.join(__dirname, '../backend/src/models');

console.log('=== STARTING MONGOOSE MODEL VALIDATION TESTS ===\n');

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

async function runTests() {
  try {
    // TEST 1: Load all models
    console.log('Test 1: Model Loading & Recompilation Guard');
    const Town1 = require(path.join(modelsDir, 'Town'));
    const Shop1 = require(path.join(modelsDir, 'Shop'));
    const User1 = require(path.join(modelsDir, 'User'));
    const Product1 = require(path.join(modelsDir, 'Product'));
    const Order1 = require(path.join(modelsDir, 'Order'));
    const ShoppingSlip1 = require(path.join(modelsDir, 'ShoppingSlip'));

    // Re-requiring to test recompilation guard
    const Town2 = require(path.join(modelsDir, 'Town'));
    const Shop2 = require(path.join(modelsDir, 'Shop'));
    const User2 = require(path.join(modelsDir, 'User'));
    const Product2 = require(path.join(modelsDir, 'Product'));
    const Order2 = require(path.join(modelsDir, 'Order'));
    const ShoppingSlip2 = require(path.join(modelsDir, 'ShoppingSlip'));

    assert(Town1 === Town2, 'Town model imports idempotently without recompilation error');
    assert(Shop1 === Shop2, 'Shop model imports idempotently without recompilation error');
    assert(User1 === User2, 'User model imports idempotently without recompilation error');
    assert(Product1 === Product2, 'Product model imports idempotently without recompilation error');
    assert(Order1 === Order2, 'Order model imports idempotently without recompilation error');
    assert(ShoppingSlip1 === ShoppingSlip2, 'ShoppingSlip model imports idempotently without recompilation error');

    // TEST 2: Town Model Validation
    console.log('\nTest 2: Town Model Field & Coordinate Validation');
    const validTown = new Town1({
      name: 'Central Town',
      district: 'Kozhikode',
      location: { type: 'Point', coordinates: [75.7804, 11.2588] }
    });
    const townValErr = validTown.validateSync();
    assert(!townValErr, 'Valid Town instance passes schema validation');
    assert(validTown.serviceRadiusKm === 20 || validTown.serviceRadiusKm === 10, 'Default service radius is valid');
    assert(validTown.isActive === true, 'Default isActive is true');

    const invalidTownCoords = new Town1({
      name: 'Bad Town',
      location: { type: 'Point', coordinates: [999, -200] }
    });
    const badCoordsErr = invalidTownCoords.validateSync();
    assert(badCoordsErr && badCoordsErr.errors['location.coordinates'], 'Invalid coordinates outside [-180, 180] and [-90, 90] are rejected');

    const emptyTown = new Town1({});
    const emptyTownErr = emptyTown.validateSync();
    assert(emptyTownErr && emptyTownErr.errors['name'], 'Missing town name is rejected');

    // TEST 3: Shop Model Validation
    console.log('\nTest 3: Shop Model Validation & Category Enum');
    const validShop = new Shop1({
      name: 'Central Mart',
      town: new mongoose.Types.ObjectId(),
      category: 'Grocery',
      address: 'Shop 10, Main Street',
      location: { type: 'Point', coordinates: [75.781, 11.259] },
      phone: '9876543210',
      manager: new mongoose.Types.ObjectId()
    });
    const shopValErr = validShop.validateSync();
    assert(!shopValErr, 'Valid Shop instance passes schema validation');
    assert(validShop.commissionRate === 10, 'Default commissionRate is 10%');
    assert(validShop.operatingHours.opensAt === '08:00', 'Default opensAt is 08:00');
    assert(validShop.operatingHours.closesAt === '21:00', 'Default closesAt is 21:00');

    const badCategoryShop = new Shop1({
      name: 'Bad Category Mart',
      town: new mongoose.Types.ObjectId(),
      category: 'NonExistentCategoryXYZ', // Unauthorized category
      address: 'Some address',
      location: { type: 'Point', coordinates: [75.781, 11.259] },
      phone: '9876543210',
      manager: new mongoose.Types.ObjectId()
    });
    const badCatErr = badCategoryShop.validateSync();
    assert(badCatErr && badCatErr.errors['category'], 'Unauthorized category is rejected by enum validation');

    const negativeCommShop = new Shop1({
      name: 'Negative Comm Mart',
      town: new mongoose.Types.ObjectId(),
      category: 'Grocery',
      address: 'Some address',
      location: { type: 'Point', coordinates: [75.781, 11.259] },
      phone: '9876543210',
      manager: new mongoose.Types.ObjectId(),
      commissionRate: -5
    });
    const negCommErr = negativeCommShop.validateSync();
    assert(negCommErr && negCommErr.errors['commissionRate'], 'Negative commissionRate is rejected');

    // TEST 4: User Model Validation & Canonical Roles
    console.log('\nTest 4: User Model & Role Validation');
    const validUser = new User1({
      name: 'Super Admin',
      email: 'admin@jesfi.local',
      passwordHash: '$2a$12$somevalidhashstringforbcrypt',
      role: 'super_admin'
    });
    const userValErr = validUser.validateSync();
    assert(!userValErr, 'Valid super_admin user passes schema validation');

    const legacyUser = new User1({
      name: 'Legacy Admin',
      email: 'legacy@jesfi.local',
      passwordHash: 'hash',
      role: 'admin' // Legacy 3-role enum value rejected!
    });
    const legacyErr = legacyUser.validateSync();
    assert(legacyErr && legacyErr.errors['role'], "Legacy role 'admin' is rejected (canonical: 'super_admin' or 'shop_manager')");

    const validShopManager = new User1({
      name: 'Shop Manager 1',
      email: 'manager@shop.local',
      passwordHash: 'hash',
      role: 'shop_manager',
      shop: new mongoose.Types.ObjectId()
    });
    assert(!validShopManager.validateSync(), "'shop_manager' role is accepted with shop reference");

    const validRider = new User1({
      name: 'Town Rider 1',
      email: 'rider@town.local',
      passwordHash: 'hash',
      role: 'rider',
      town: new mongoose.Types.ObjectId()
    });
    assert(!validRider.validateSync(), "'rider' role is accepted with town reference");

    // TEST 5: Product Model Validation
    console.log('\nTest 5: Product Model Validation & Numeric Constraints');
    const validProduct = new Product1({
      shop: new mongoose.Types.ObjectId(),
      town: new mongoose.Types.ObjectId(),
      name: 'Fresh Tomatoes',
      category: 'Fruits & Vegetables',
      price: 38,
      costPrice: 28,
      stock: 50
    });
    assert(!validProduct.validateSync(), 'Valid Product instance passes schema validation');
    assert(validProduct.unit === '1 unit', "Default unit is '1 unit'");
    assert(validProduct.isAvailable === true, 'Default isAvailable is true');

    const negPriceProduct = new Product1({
      shop: new mongoose.Types.ObjectId(),
      town: new mongoose.Types.ObjectId(),
      name: 'Negative Price',
      category: 'Grocery',
      price: -10,
      stock: 5
    });
    const negPriceErr = negPriceProduct.validateSync();
    assert(negPriceErr && negPriceErr.errors['price'], 'Negative retail price is rejected');

    const negStockProduct = new Product1({
      shop: new mongoose.Types.ObjectId(),
      town: new mongoose.Types.ObjectId(),
      name: 'Negative Stock',
      category: 'Grocery',
      price: 10,
      stock: -5
    });
    const negStockErr = negStockProduct.validateSync();
    assert(negStockErr && negStockErr.errors['stock'], 'Negative stock is rejected');

    const missingShopProduct = new Product1({
      name: 'No Shop',
      category: 'Grocery',
      price: 10
    });
    const missShopErr = missingShopProduct.validateSync();
    assert(missShopErr && missShopErr.errors['shop'], 'Product without shop reference is rejected');

    // TEST 6: Order Model Validation & Canonical Lifecycle
    console.log('\nTest 6: Order Model Lifecycle & Financial Validation');
    const validOrder = new Order1({
      customer: new mongoose.Types.ObjectId(),
      customerName: 'Rahul',
      phone: '9876543210',
      address: '123 Main St',
      deliveryLocation: { lat: 11.2588, lng: 75.7804 },
      shop: new mongoose.Types.ObjectId(),
      town: new mongoose.Types.ObjectId(),
      items: [
        {
          product: new mongoose.Types.ObjectId(),
          name: 'Fresh Tomatoes',
          price: 38,
          costPrice: 28,
          quantity: 2
        }
      ],
      subtotal: 76,
      deliveryFee: 35,
      totalAmount: 111,
      financials: {
        platformCommissionRate: 10,
        platformCommissionAmount: 7.6,
        shopPayoutAmount: 68.4,
        riderPayoutAmount: 25,
        platformNetProfit: 17.6
      }
    });
    assert(!validOrder.validateSync(), 'Valid Order passes schema validation');
    assert(validOrder.status === 'pending', "Default order status is strictly 'pending'");
    assert(validOrder.payment.method === 'COD', "Default and immutable payment method is 'COD'");
    assert(validOrder.payment.status === 'pending', "Default COD payment status is 'pending'");
    assert(validOrder.payment.depositStatus === 'not_collected', "Default COD deposit status is 'not_collected'");

    // Test Same-Town Multi-Shop Order with individual item shop snapshots
    const shopAId = new mongoose.Types.ObjectId();
    const shopBId = new mongoose.Types.ObjectId();
    const multiShopOrder = new Order1({
      customer: new mongoose.Types.ObjectId(),
      customerName: 'Amina',
      phone: '9876543211',
      address: '456 Town Centre',
      deliveryLocation: { lat: 11.2588, lng: 75.7804 },
      shop: shopAId,
      shops: [shopAId, shopBId],
      town: new mongoose.Types.ObjectId(),
      items: [
        {
          product: new mongoose.Types.ObjectId(),
          name: 'Bread',
          price: 40,
          quantity: 1,
          shop: shopAId,
          shopName: 'Bakery Mart'
        },
        {
          product: new mongoose.Types.ObjectId(),
          name: 'Apples',
          price: 80,
          quantity: 1,
          shop: shopBId,
          shopName: 'Fruit Corner'
        }
      ],
      subtotal: 120,
      deliveryFee: 35,
      totalAmount: 155
    });
    assert(!multiShopOrder.validateSync(), 'Same-Town Multi-Shop Order passes schema validation');
    assert(multiShopOrder.shops.length === 2, 'Order holds multiple fulfilling shops array');
    assert(multiShopOrder.items[0].shopName === 'Bakery Mart' && multiShopOrder.items[1].shopName === 'Fruit Corner', 'Order items snapshot individual shop and shopName');

    // Test rejection of legacy statuses
    const legacyStatusOrder = new Order1({
      customer: new mongoose.Types.ObjectId(),
      customerName: 'Rahul',
      phone: '9876543210',
      address: '123 Main St',
      deliveryLocation: { lat: 11.2588, lng: 75.7804 },
      shop: new mongoose.Types.ObjectId(),
      town: new mongoose.Types.ObjectId(),
      items: [{ product: new mongoose.Types.ObjectId(), name: 'Item', price: 10, quantity: 1 }],
      subtotal: 10,
      totalAmount: 45,
      status: 'placed' // Legacy status 'placed' must be rejected
    });
    const legStatErr = legacyStatusOrder.validateSync();
    assert(legStatErr && legStatErr.errors['status'], "Legacy status 'placed' is rejected (canonical: 'pending')");

    const assignedStatusOrder = new Order1({
      customer: new mongoose.Types.ObjectId(),
      customerName: 'Rahul',
      phone: '9876543210',
      address: '123 Main St',
      deliveryLocation: { lat: 11.2588, lng: 75.7804 },
      shop: new mongoose.Types.ObjectId(),
      town: new mongoose.Types.ObjectId(),
      items: [{ product: new mongoose.Types.ObjectId(), name: 'Item', price: 10, quantity: 1 }],
      subtotal: 10,
      totalAmount: 45,
      status: 'assigned' // Legacy status 'assigned' must be rejected
    });
    const assStatErr = assignedStatusOrder.validateSync();
    assert(assStatErr && assStatErr.errors['status'], "Legacy status 'assigned' is rejected (canonical: 'ready_for_pickup')");

    // TEST 7: ShoppingSlip Model Validation
    console.log('\nTest 7: ShoppingSlip Model Validation');
    const validSlip = new ShoppingSlip1({
      customer: new mongoose.Types.ObjectId(),
      customerName: 'Amina',
      phone: '9876543211',
      shop: new mongoose.Types.ObjectId(),
      town: new mongoose.Types.ObjectId(),
      imageUrl: 'https://res.cloudinary.com/jesfi/image/upload/v1/slips/slip1.webp',
      deliveryAddress: {
        label: 'Home',
        address: '45 Beach Rd',
        lat: 11.26,
        lng: 75.78
      }
    });
    assert(!validSlip.validateSync(), 'Valid ShoppingSlip passes schema validation');
    assert(validSlip.status === 'submitted', "Default ShoppingSlip status is 'submitted'");

    // TEST 8: Index Registration Verification
    console.log('\nTest 8: Schema Index Registration');
    const townIndexes = Town1.schema.indexes();
    const hasTown2d = townIndexes.some(([idx]) => idx.location === '2dsphere');
    assert(hasTown2d, 'Town schema has 2dsphere spatial index on location');

    const shopIndexes = Shop1.schema.indexes();
    const hasShop2d = shopIndexes.some(([idx]) => idx.location === '2dsphere');
    const hasShopCompound = shopIndexes.some(([idx]) => idx.town === 1 && idx.category === 1 && idx.isActive === 1);
    assert(hasShop2d, 'Shop schema has 2dsphere spatial index on location');
    assert(hasShopCompound, 'Shop schema has compound index { town: 1, category: 1, isActive: 1 }');

    const productIndexes = Product1.schema.indexes();
    const hasProdText = productIndexes.some(([idx]) => idx.name === 'text' && idx.description === 'text');
    const hasProdShop = productIndexes.some(([idx]) => idx.shop === 1 && idx.isAvailable === 1 && idx.stock === 1);
    assert(hasProdText, 'Product schema has text search index on name & description');
    assert(hasProdShop, 'Product schema has compound index { shop: 1, isAvailable: 1, stock: 1 }');

    const orderIndexes = Order1.schema.indexes();
    const hasOrderCust = orderIndexes.some(([idx]) => idx.customer === 1 && idx.createdAt === -1);
    const hasOrderShop = orderIndexes.some(([idx]) => idx.shop === 1 && idx.status === 1);
    const hasOrderShops = orderIndexes.some(([idx]) => idx.shops === 1 && idx.status === 1);
    const hasOrderTown = orderIndexes.some(([idx]) => idx.town === 1 && idx.status === 1);
    assert(hasOrderCust, 'Order schema has compound index { customer: 1, createdAt: -1 }');
    assert(hasOrderShop, 'Order schema has compound index { shop: 1, status: 1 }');
    assert(hasOrderShops, 'Order schema has compound index { shops: 1, status: 1 }');
    assert(hasOrderTown, 'Order schema has compound index { town: 1, status: 1 }');

    console.log(`\n=== VALIDATION SUMMARY ===`);
    console.log(`Total Passed: ${passCount}`);
    console.log(`Total Failed: ${failCount}`);

    if (failCount > 0) {
      process.exit(1);
    } else {
      console.log('ALL SCHEMA VALIDATIONS COMPLETED SUCCESSFULLY!\n');
      process.exit(0);
    }
  } catch (err) {
    console.error('Test execution error:', err);
    process.exit(1);
  }
}

runTests();

