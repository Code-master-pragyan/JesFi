const mongoose = require('mongoose');
const path = require('path');

console.log('=== STARTING JESFI STAGE 3.3.8 WISHLIST BACKEND TESTS ===\n');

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
    // 1. Model Loading
    console.log('Test 1: Model Loading & Schema Setup');
    const Wishlist = require('./src/models/Wishlist');
    assert(Boolean(Wishlist), 'Wishlist model loads successfully');
    assert(Wishlist.modelName === 'Wishlist', 'Model registered with name Wishlist');

    // 2. Field Validation
    console.log('\nTest 2: Schema Field Validation');
    const validId1 = new mongoose.Types.ObjectId();
    const validId2 = new mongoose.Types.ObjectId();
    const validShopId = new mongoose.Types.ObjectId();
    const validTownId = new mongoose.Types.ObjectId();

    const validWishlist = new Wishlist({
      customer: validId1,
      product: validId2,
      shop: validShopId,
      town: validTownId
    });
    const valErr = validWishlist.validateSync();
    assert(!valErr, 'Valid Wishlist item passes schema validation');

    // Missing customer
    const missingCustomer = new Wishlist({
      product: validId2
    });
    const missingCustErr = missingCustomer.validateSync();
    assert(Boolean(missingCustErr && missingCustErr.errors.customer), 'Fails schema validation when customer is missing');

    // Missing product
    const missingProduct = new Wishlist({
      customer: validId1
    });
    const missingProdErr = missingProduct.validateSync();
    assert(Boolean(missingProdErr && missingProdErr.errors.product), 'Fails schema validation when product is missing');

    // 3. Index Audit
    console.log('\nTest 3: Index Registration & Compound Constraints');
    const indexes = Wishlist.schema.indexes();
    
    // Check compound unique index { customer: 1, product: 1 }
    const compoundUnique = indexes.find(idx => 
      idx[0].customer === 1 && idx[0].product === 1 && idx[1] && idx[1].unique === true
    );
    assert(Boolean(compoundUnique), 'Compound unique index { customer: 1, product: 1 } is registered');

    // Check chronological retrieval index { customer: 1, createdAt: -1 }
    const chronoIndex = indexes.find(idx => 
      idx[0].customer === 1 && idx[0].createdAt === -1
    );
    assert(Boolean(chronoIndex), 'Chronological query index { customer: 1, createdAt: -1 } is registered');

    // 4. Route Module Verification
    console.log('\nTest 4: Route Module & Endpoints Audit');
    const wishlistRouter = require('./src/routes/wishlist');
    assert(Boolean(wishlistRouter), 'Wishlist route module imports successfully');

    // Inspect stack in Express router
    const routes = wishlistRouter.stack.map(layer => ({
      path: layer.route?.path,
      methods: Object.keys(layer.route?.methods || {})
    })).filter(r => r.path);

    const hasGetRoot = routes.some(r => r.path === '/' && r.methods.includes('get'));
    const hasPostRoot = routes.some(r => r.path === '/' && r.methods.includes('post'));
    const hasDeleteProduct = routes.some(r => r.path === '/:productId' && r.methods.includes('delete'));
    const hasCheckProduct = routes.some(r => r.path === '/check/:productId' && r.methods.includes('get'));

    assert(hasGetRoot, 'GET / route is registered in wishlist router');
    assert(hasPostRoot, 'POST / route is registered in wishlist router');
    assert(hasDeleteProduct, 'DELETE /:productId route is registered in wishlist router');
    assert(hasCheckProduct, 'GET /check/:productId route is registered in wishlist router');

    // 5. Server Mount Audit
    console.log('\nTest 5: Server Mount Audit');
    const fs = require('fs');
    const serverCode = fs.readFileSync(path.join(__dirname, 'src', 'server.js'), 'utf8');
    assert(serverCode.includes('/api/wishlist'), 'Server mounts /api/wishlist route');

  } catch (err) {
    console.error('Fatal error during wishlist backend tests:', err);
    failCount++;
  }

  console.log(`\n=== WISHLIST BACKEND SUMMARY: ${passCount} passed, ${failCount} failed ===`);
  if (failCount > 0) {
    process.exit(1);
  }
}

runTests();
