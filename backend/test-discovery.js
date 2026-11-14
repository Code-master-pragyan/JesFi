require('dotenv').config();
const http = require('http');
const express = require('express');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');

const Town = require('./src/models/Town');
const Shop = require('./src/models/Shop');
const Product = require('./src/models/Product');
const User = require('./src/models/User');

const townsRouter = require('./src/routes/towns');
const shopsRouter = require('./src/routes/shops');
const productsRouter = require('./src/routes/products');

console.log('=== STARTING JESFI v2.0 DISCOVERY APIS TEST SUITE ===\n');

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

async function runDiscoveryTests() {
  let server = null;
  try {
    const JWT_SECRET = process.env.JWT_SECRET || 'test_secret_for_discovery_testing_32chars';
    process.env.JWT_SECRET = JWT_SECRET;

    if (!process.env.MONGODB_URI) {
      throw new Error('MONGODB_URI is required for discovery API tests.');
    }

    if (mongoose.connection.readyState !== 1) {
      await mongoose.connect(process.env.MONGODB_URI);
    }

    // 1. SETUP TEST FIXTURES
    console.log('1. Setting up test fixtures in MongoDB...');

    // Clean up any stale discovery test fixtures
    await Product.deleteMany({ name: { $regex: /^Discovery Test/ } });
    await Shop.deleteMany({ name: { $regex: /^Discovery Test/ } });
    await Town.deleteMany({ name: { $regex: /^Discovery Test/ } });
    await User.deleteMany({ email: { $regex: /@discovery\.test$/ } });

    // Create Towns
    const townAlpha = await Town.create({
      name: 'Discovery Test Town Alpha',
      district: 'Kozhikode',
      location: { type: 'Point', coordinates: [75.7804, 11.2588] },
      serviceRadiusKm: 10,
      isActive: true
    });

    const townBeta = await Town.create({
      name: 'Discovery Test Town Beta',
      district: 'Kozhikode',
      location: { type: 'Point', coordinates: [75.8900, 11.2800] },
      serviceRadiusKm: 12,
      isActive: true
    });

    const townGammaInactive = await Town.create({
      name: 'Discovery Test Town Gamma Inactive',
      district: 'Kozhikode',
      location: { type: 'Point', coordinates: [75.7500, 11.3500] },
      serviceRadiusKm: 8,
      isActive: false
    });

    // Create Managers
    const managerA = await User.create({
      name: 'Discovery Manager A',
      email: 'managerA@discovery.test',
      passwordHash: 'hash',
      role: 'shop_manager',
      isActive: true
    });

    const managerB = await User.create({
      name: 'Discovery Manager B',
      email: 'managerB@discovery.test',
      passwordHash: 'hash',
      role: 'shop_manager',
      isActive: true
    });

    const superAdmin = await User.create({
      name: 'Discovery Super Admin',
      email: 'superadmin@discovery.test',
      passwordHash: 'hash',
      role: 'super_admin',
      isActive: true
    });

    // Create Shops
    const shopA1 = await Shop.create({
      name: 'Discovery Test Alpha Grocery',
      town: townAlpha._id,
      category: 'Grocery',
      address: 'Shop 1, Market Road, Town Alpha',
      location: { type: 'Point', coordinates: [75.7810, 11.2590] },
      phone: '+919999000001',
      manager: managerA._id,
      commissionRate: 10,
      isActive: true,
      operatingHours: { opensAt: '08:00', closesAt: '21:00' }
    });
    managerA.shop = shopA1._id;
    await managerA.save();

    const shopA2Bakery = await Shop.create({
      name: 'Discovery Test Alpha Bakery',
      town: townAlpha._id,
      category: 'Bakery',
      address: 'Shop 2, Bakery Lane, Town Alpha',
      location: { type: 'Point', coordinates: [75.7850, 11.2610] },
      phone: '+919999000002',
      manager: managerA._id,
      commissionRate: 12,
      isActive: true,
      operatingHours: { opensAt: '09:00', closesAt: '20:00' }
    });

    const shopA3Inactive = await Shop.create({
      name: 'Discovery Test Alpha Closed Store',
      town: townAlpha._id,
      category: 'Grocery',
      address: 'Shop 3, Old Street, Town Alpha',
      location: { type: 'Point', coordinates: [75.7820, 11.2595] },
      phone: '+919999000003',
      manager: managerA._id,
      commissionRate: 10,
      isActive: false
    });

    const shopB1 = await Shop.create({
      name: 'Discovery Test Beta Supermarket',
      town: townBeta._id,
      category: 'Grocery',
      address: 'Shop 1, High Street, Town Beta',
      location: { type: 'Point', coordinates: [75.8910, 11.2810] },
      phone: '+919999000004',
      manager: managerB._id,
      commissionRate: 10,
      isActive: true
    });
    managerB.shop = shopB1._id;
    await managerB.save();

    // Create Products
    const prodA1_Apple = await Product.create({
      shop: shopA1._id,
      town: townAlpha._id,
      name: 'Discovery Test Fresh Kashmir Apples',
      category: 'Fruits & Vegetables',
      description: 'Crispy sweet apples from Kashmir',
      unit: '1 kg',
      price: 180,
      costPrice: 130, // Internal sensitive field! Must NEVER leak!
      originalPrice: 200,
      stock: 45,
      image: 'https://res.cloudinary.com/demo/image/upload/apple.webp',
      isAvailable: true
    });

    const prodA1_Milk = await Product.create({
      shop: shopA1._id,
      town: townAlpha._id,
      name: 'Discovery Test Fresh Dairy Milk',
      category: 'Dairy',
      description: 'Pasteurized toned milk 500ml',
      unit: '500 ml',
      price: 28,
      costPrice: 22,
      stock: 60,
      image: 'https://res.cloudinary.com/demo/image/upload/milk.webp',
      isAvailable: true
    });

    const prodA2_Bread = await Product.create({
      shop: shopA2Bakery._id,
      town: townAlpha._id,
      name: 'Discovery Test Artisan Sourdough',
      category: 'Bakery',
      description: 'Wood fired fresh sourdough loaf',
      unit: '400 g',
      price: 90,
      costPrice: 50,
      stock: 15,
      image: 'https://res.cloudinary.com/demo/image/upload/bread.webp',
      isAvailable: true
    });

    const prodA3_Inactive = await Product.create({
      shop: shopA3Inactive._id,
      town: townAlpha._id,
      name: 'Discovery Test Secret Inactive Item',
      category: 'Grocery',
      price: 100,
      costPrice: 70,
      stock: 20,
      isAvailable: true
    });

    const prodB1_Rice = await Product.create({
      shop: shopB1._id,
      town: townBeta._id,
      name: 'Discovery Test Beta Basmati Rice',
      category: 'Grocery',
      description: 'Premium long grain basmati rice',
      unit: '5 kg',
      price: 450,
      costPrice: 380,
      stock: 25,
      image: 'https://res.cloudinary.com/demo/image/upload/rice.webp',
      isAvailable: true
    });

    // Generate JWT tokens
    const managerAToken = jwt.sign({ sub: managerA._id, role: 'shop_manager', shop: shopA1._id }, JWT_SECRET);
    const managerBToken = jwt.sign({ sub: managerB._id, role: 'shop_manager', shop: shopB1._id }, JWT_SECRET);
    const superAdminToken = jwt.sign({ sub: superAdmin._id, role: 'super_admin' }, JWT_SECRET);

    // 2. SETUP TEST EXPRESS APPLICATION
    console.log('\n2. Starting Test HTTP Express Server...');
    const app = express();
    app.use(express.json());
    app.use('/api/towns', townsRouter);
    app.use('/api/shops', shopsRouter);
    app.use('/api/products', productsRouter);

    server = http.createServer(app);
    await new Promise(resolve => server.listen(0, resolve));
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}/api`;
    console.log(`Test API running at ${baseUrl}\n`);

    // =========================================================================
    // 3. TOWN APIS TESTS
    // =========================================================================
    console.log('--- 3. Town Discovery APIs ---');

    // 3a. GET /api/towns: returns active towns only
    const resTowns = await fetch(`${baseUrl}/towns`);
    const townsBody = await resTowns.json();
    assert(resTowns.status === 200, 'GET /api/towns returns 200 OK');
    assert(townsBody.success === true, 'Response contains success: true');
    assert(Array.isArray(townsBody.data), 'data is an array');

    const returnedTownNames = townsBody.data.map(t => t.name);
    assert(returnedTownNames.includes('Discovery Test Town Alpha'), 'Includes active Town Alpha');
    assert(returnedTownNames.includes('Discovery Test Town Beta'), 'Includes active Town Beta');
    assert(!returnedTownNames.includes('Discovery Test Town Gamma Inactive'), 'Excludes inactive Town Gamma');

    const alphaItem = townsBody.data.find(t => t.name === 'Discovery Test Town Alpha');
    assert(alphaItem.id && alphaItem.district && alphaItem.serviceRadiusKm === 10, 'Town payload includes id, district, serviceRadiusKm');
    assert(alphaItem.location && alphaItem.location.type === 'Point', 'Town payload includes GeoJSON Point location');
    assert(alphaItem.__v === undefined, 'Internal __v field is not leaked');

    // 3b. GET /api/towns/:townId: specific active town
    const resTownAlpha = await fetch(`${baseUrl}/towns/${townAlpha._id}`);
    const townAlphaBody = await resTownAlpha.json();
    assert(resTownAlpha.status === 200, 'GET /api/towns/:townId returns 200 OK for active town');
    assert(townAlphaBody.data.name === 'Discovery Test Town Alpha', 'Returns correct town details');

    // 3c. GET /api/towns/:townId: inactive town returns 404
    const resInactiveTown = await fetch(`${baseUrl}/towns/${townGammaInactive._id}`);
    assert(resInactiveTown.status === 404, 'GET /api/towns/:townId returns 404 for inactive town');

    // 3d. GET /api/towns/:townId: invalid ObjectId returns 400
    const resInvalidTownId = await fetch(`${baseUrl}/towns/not-a-valid-id`);
    assert(resInvalidTownId.status === 400, 'GET /api/towns/:townId returns 400 for invalid ObjectId format');

    // 3e. GET /api/towns/:townId: nonexistent valid ObjectId returns 404
    const nonExistentTownId = new mongoose.Types.ObjectId();
    const resNonExistentTown = await fetch(`${baseUrl}/towns/${nonExistentTownId}`);
    assert(resNonExistentTown.status === 404, 'GET /api/towns/:townId returns 404 for nonexistent town');

    // =========================================================================
    // 4. SHOP DISCOVERY APIS TESTS
    // =========================================================================
    console.log('\n--- 4. Shop Discovery APIs ---');

    // 4a. Missing townId returns 400
    const resNoTownId = await fetch(`${baseUrl}/shops`);
    assert(resNoTownId.status === 400, 'GET /api/shops without townId returns 400 Bad Request');

    // 4b. Invalid townId returns 400
    const resBadTownId = await fetch(`${baseUrl}/shops?townId=invalid-id`);
    assert(resBadTownId.status === 400, 'GET /api/shops with invalid townId returns 400 Bad Request');

    // 4c. Inactive town returns 404
    const resShopsInactiveTown = await fetch(`${baseUrl}/shops?townId=${townGammaInactive._id}`);
    assert(resShopsInactiveTown.status === 404, 'GET /api/shops for inactive town returns 404 Not Found');

    // 4d. GET /api/shops?townId=townAlpha._id
    const resShopsAlpha = await fetch(`${baseUrl}/shops?townId=${townAlpha._id}`);
    const shopsAlphaBody = await resShopsAlpha.json();
    assert(resShopsAlpha.status === 200, 'GET /api/shops?townId=:id returns 200 OK');
    const shopNamesAlpha = shopsAlphaBody.data.map(s => s.name);
    assert(shopNamesAlpha.includes('Discovery Test Alpha Grocery'), 'Includes active shop Alpha Grocery');
    assert(shopNamesAlpha.includes('Discovery Test Alpha Bakery'), 'Includes active shop Alpha Bakery');
    assert(!shopNamesAlpha.includes('Discovery Test Alpha Closed Store'), 'Excludes inactive shop Alpha Closed Store');
    assert(!shopNamesAlpha.includes('Discovery Test Beta Supermarket'), 'Does not leak shop from Town Beta');

    // Verify shop payload hygiene
    const sampleShop = shopsAlphaBody.data[0];
    assert(sampleShop.manager === undefined, 'Shop manager user reference is stripped');
    assert(sampleShop.commissionRate === undefined, 'Sensitive commissionRate is stripped');
    assert(sampleShop.operatingHours && sampleShop.operatingHours.opensAt, 'Operating hours are provided');
    assert(sampleShop.town && sampleShop.town.name === 'Discovery Test Town Alpha', 'Town context populated correctly');

    // 4e. Filter by category
    const resShopsBakery = await fetch(`${baseUrl}/shops?townId=${townAlpha._id}&category=Bakery`);
    const shopsBakeryBody = await resShopsBakery.json();
    assert(shopsBakeryBody.data.length === 1 && shopsBakeryBody.data[0].category === 'Bakery', 'Category filter correctly isolates Bakery shop');

    // 4f. Search by shop name
    const resShopsSearch = await fetch(`${baseUrl}/shops?townId=${townAlpha._id}&search=grocery`);
    const shopsSearchBody = await resShopsSearch.json();
    assert(shopsSearchBody.data.length === 1 && shopsSearchBody.data[0].name === 'Discovery Test Alpha Grocery', 'Search by name returns matching shop case-insensitively');

    // 4g. Distance calculation when coordinates are supplied
    // Customer location: [75.7800, 11.2580]
    const customerLng = 75.7800;
    const customerLat = 11.2580;
    const resShopsDistance = await fetch(`${baseUrl}/shops?townId=${townAlpha._id}&lat=${customerLat}&lng=${customerLng}`);
    const shopsDistanceBody = await resShopsDistance.json();
    assert(resShopsDistance.status === 200, 'Shops with lat/lng returns 200 OK');
    assert(shopsDistanceBody.data.length >= 2, 'Returns active shops with distance');
    const firstShop = shopsDistanceBody.data[0];
    assert(typeof firstShop.distanceKm === 'number' && firstShop.distanceKm >= 0, 'distanceKm is calculated and attached as numeric value');
    assert(shopsDistanceBody.data[0].distanceKm <= shopsDistanceBody.data[1].distanceKm, 'Shops are sorted ascending by distance');

    // 4h. Invalid coordinate handling
    const resBadCoord = await fetch(`${baseUrl}/shops?townId=${townAlpha._id}&lat=999&lng=75.7800`);
    assert(resBadCoord.status === 400, 'Latitude outside [-90, 90] is rejected with 400 Bad Request');

    const resSingleCoord = await fetch(`${baseUrl}/shops?townId=${townAlpha._id}&lat=11.2580`);
    assert(resSingleCoord.status === 400, 'Providing lat without lng is rejected with 400 Bad Request');

    // 4i. GET /api/shops/:shopId
    const resSingleShop = await fetch(`${baseUrl}/shops/${shopA1._id}?lat=${customerLat}&lng=${customerLng}`);
    const singleShopBody = await resSingleShop.json();
    assert(resSingleShop.status === 200, 'GET /api/shops/:shopId returns 200 OK');
    assert(singleShopBody.data.name === 'Discovery Test Alpha Grocery', 'Returns requested shop details');
    assert(singleShopBody.data.distanceKm !== undefined, 'Returns distanceKm when coordinates passed');
    assert(singleShopBody.data.manager === undefined && singleShopBody.data.commissionRate === undefined, 'No sensitive manager or commission fields returned');

    // 4j. Inactive shop returns 404
    const resInactiveShop = await fetch(`${baseUrl}/shops/${shopA3Inactive._id}`);
    assert(resInactiveShop.status === 404, 'GET /api/shops/:shopId for inactive shop returns 404 Not Found');

    // =========================================================================
    // 5. PRODUCT DISCOVERY APIS TESTS
    // =========================================================================
    console.log('\n--- 5. Product Discovery APIs ---');

    // 5a. Categories endpoint
    const resCats = await fetch(`${baseUrl}/products/categories?townId=${townAlpha._id}`);
    const catsBody = await resCats.json();
    assert(resCats.status === 200, 'GET /api/products/categories returns 200 OK');
    assert(catsBody.data.includes('All'), 'Categories array includes "All"');
    assert(catsBody.data.includes('Bakery') && catsBody.data.includes('Dairy'), 'Categories include active shop categories');

    // 5b. GET /api/products?townId=:townId
    const resProdsAlpha = await fetch(`${baseUrl}/products?townId=${townAlpha._id}`);
    const prodsAlphaBody = await resProdsAlpha.json();
    assert(resProdsAlpha.status === 200, 'GET /api/products?townId=:id returns 200 OK');
    assert(prodsAlphaBody.success === true, 'Response has success: true');
    assert(prodsAlphaBody.pagination && prodsAlphaBody.pagination.page === 1, 'Pagination metadata is included');

    const prodNamesAlpha = prodsAlphaBody.data.map(p => p.name);
    assert(prodNamesAlpha.includes('Discovery Test Fresh Kashmir Apples'), 'Includes apples from Shop A1');
    assert(prodNamesAlpha.includes('Discovery Test Fresh Dairy Milk'), 'Includes milk from Shop A1');
    assert(prodNamesAlpha.includes('Discovery Test Artisan Sourdough'), 'Includes bread from Shop A2');
    assert(!prodNamesAlpha.includes('Discovery Test Secret Inactive Item'), 'Excludes product from inactive Shop A3');
    assert(!prodNamesAlpha.includes('Discovery Test Beta Basmati Rice'), 'Does NOT leak product from Town Beta');

    // 5c. Security check: costPrice MUST NOT be exposed
    for (const p of prodsAlphaBody.data) {
      assert(p.costPrice === undefined, `costPrice is not exposed for product: ${p.name}`);
    }

    // 5d. Multi-Store Isolation: Shop filtering
    const resProdsShopA2 = await fetch(`${baseUrl}/products?townId=${townAlpha._id}&shopId=${shopA2Bakery._id}`);
    const prodsShopA2Body = await resProdsShopA2.json();
    assert(prodsShopA2Body.data.length === 1 && prodsShopA2Body.data[0].name === 'Discovery Test Artisan Sourdough', 'Filtering by shopId isolates only that shop\'s items');

    // 5e. Cross-town Shop filter conflict is rejected
    // Requesting Town Alpha with a shopId that belongs to Town Beta
    const resCrossTownConflict = await fetch(`${baseUrl}/products?townId=${townAlpha._id}&shopId=${shopB1._id}`);
    assert(resCrossTownConflict.status === 400, 'Requesting shopId belonging to another town is rejected with 400 Bad Request');

    // 5f. Category filtering
    const resProdsDairy = await fetch(`${baseUrl}/products?townId=${townAlpha._id}&category=Dairy`);
    const prodsDairyBody = await resProdsDairy.json();
    assert(prodsDairyBody.data.length === 1 && prodsDairyBody.data[0].name === 'Discovery Test Fresh Dairy Milk', 'Category filter returns only Dairy products');

    // 5g. Case-insensitive search
    const resSearch = await fetch(`${baseUrl}/products?townId=${townAlpha._id}&search=kashmir`);
    const searchBody = await resSearch.json();
    assert(searchBody.data.length === 1 && searchBody.data[0].name === 'Discovery Test Fresh Kashmir Apples', 'Search finds product case-insensitively');

    // 5h. Pagination parameters
    const resPage1 = await fetch(`${baseUrl}/products?townId=${townAlpha._id}&page=1&limit=2`);
    const page1Body = await resPage1.json();
    assert(page1Body.data.length === 2, 'Page 1 limit=2 returns exactly 2 products');
    assert(page1Body.pagination.total === 3, 'Pagination total reports exactly 3 products in Town Alpha');
    assert(page1Body.pagination.totalPages === 2, 'Pagination reports totalPages = 2');

    const resPage2 = await fetch(`${baseUrl}/products?townId=${townAlpha._id}&page=2&limit=2`);
    const page2Body = await resPage2.json();
    assert(page2Body.data.length === 1, 'Page 2 returns remaining 1 product');

    // 5i. Distance enrichment from customer coordinates to shop
    const resProdsDistance = await fetch(`${baseUrl}/products?townId=${townAlpha._id}&lat=${customerLat}&lng=${customerLng}`);
    const prodsDistanceBody = await resProdsDistance.json();
    assert(resProdsDistance.status === 200, 'Products with lat/lng returns 200 OK');
    const firstProd = prodsDistanceBody.data[0];
    assert(typeof firstProd.distanceKm === 'number', 'Each product is enriched with distanceKm to its shop');
    assert(firstProd.shop && firstProd.shop.name && firstProd.town && firstProd.town.name, 'Product includes populated shop and town context');

    // 5j. Distance sorting (sort=distance_asc)
    const resProdsDistSort = await fetch(`${baseUrl}/products?townId=${townAlpha._id}&lat=${customerLat}&lng=${customerLng}&sort=distance_asc`);
    const prodsDistSortBody = await resProdsDistSort.json();
    assert(resProdsDistSort.status === 200, 'Products sort=distance_asc returns 200 OK');
    assert(prodsDistSortBody.data[0].distanceKm <= prodsDistSortBody.data[1].distanceKm, 'Products ordered ascending by distance to shop');

    // 5k. GET /api/products/:id single product retrieval
    const resSingleProd = await fetch(`${baseUrl}/products/${prodA1_Apple._id}?lat=${customerLat}&lng=${customerLng}`);
    const singleProdBody = await resSingleProd.json();
    assert(resSingleProd.status === 200, 'GET /api/products/:id returns 200 OK');
    assert(singleProdBody.data.name === 'Discovery Test Fresh Kashmir Apples', 'Returns correct product details');
    assert(singleProdBody.data.costPrice === undefined, 'Single product view does NOT expose costPrice');
    assert(singleProdBody.data.distanceKm !== undefined, 'Single product view enriches distanceKm');
    assert(singleProdBody.data.shop.name === 'Discovery Test Alpha Grocery', 'Single product view embeds shop context');

    // 5l. Inactive product or product of inactive shop returns 404
    const resInactiveProd = await fetch(`${baseUrl}/products/${prodA3_Inactive._id}`);
    assert(resInactiveProd.status === 404, 'Product belonging to inactive shop returns 404 Not Found');

    // =========================================================================
    // 6. MULTI-STORE MERCHANT PRODUCT AUTHORIZATION & OWNERSHIP
    // =========================================================================
    console.log('\n--- 6. Multi-Store Merchant Product Authorization ---');

    // 6a. Shop Manager A cannot create product for Shop B
    const resTamperedCreate = await fetch(`${baseUrl}/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`
      },
      body: JSON.stringify({
        name: 'Tampered Product',
        category: 'Grocery',
        price: 100,
        stock: 10,
        shop: shopB1._id // Manager A tries to inject into Shop B!
      })
    });
    const createdData = await resTamperedCreate.json();
    assert(createdData.data.shop.id.toString() === shopA1._id.toString(), 'Shop Manager A product creation is strictly bound to Manager A shop, ignoring body.shop');

    // Cleanup created tampered test product
    if (createdData.data.id) {
      await Product.findByIdAndDelete(createdData.data.id);
    }

    // 6b. Shop Manager A cannot update product belonging to Shop B
    const resUnauthorizedPatch = await fetch(`${baseUrl}/products/${prodB1_Rice._id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`
      },
      body: JSON.stringify({ price: 999 })
    });
    assert(resUnauthorizedPatch.status === 403, 'Shop Manager A is blocked with 403 Forbidden when trying to edit Shop B product');

    // 6c. Shop Manager A cannot delete product belonging to Shop B
    const resUnauthorizedDelete = await fetch(`${baseUrl}/products/${prodB1_Rice._id}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${managerAToken}`
      }
    });
    assert(resUnauthorizedDelete.status === 403, 'Shop Manager A is blocked with 403 Forbidden when trying to delete Shop B product');

    // 6d. Super Admin can update any shop product
    const resAdminPatch = await fetch(`${baseUrl}/products/${prodB1_Rice._id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${superAdminToken}`
      },
      body: JSON.stringify({ description: 'Updated by Super Admin' })
    });
    assert(resAdminPatch.status === 200, 'Super Admin can update products across any shop');

    console.log('\n======================================================');
    console.log(`TOTAL TESTS PASSED: ${passCount}`);
    console.log(`TOTAL TESTS FAILED: ${failCount}`);
    if (failCount === 0) {
      console.log('ALL TOWN, SHOP & PRODUCT DISCOVERY TESTS PASSED!');
    }
    console.log('======================================================\n');
  } catch (err) {
    console.error('Test suite error:', err);
    failCount++;
  } finally {
    // Clean up test fixtures
    console.log('Cleaning up test fixtures from database...');
    await Product.deleteMany({ name: { $regex: /^Discovery Test/ } });
    await Shop.deleteMany({ name: { $regex: /^Discovery Test/ } });
    await Town.deleteMany({ name: { $regex: /^Discovery Test/ } });
    await User.deleteMany({ email: { $regex: /@discovery\.test$/ } });

    if (server) {
      server.close();
    }
    if (mongoose.connection.readyState === 1) {
      await mongoose.disconnect();
    }
    process.exit(failCount === 0 ? 0 : 1);
  }
}

runDiscoveryTests();

