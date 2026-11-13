require('dotenv').config();
const http = require('http');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const { validateImageBuffer } = require('./src/middleware/upload');
const { uploadImageBuffer, deleteImage, isConfigured } = require('./src/services/cloudinary');
const uploadRoutes = require('./src/routes/uploads');

console.log('=== STARTING JESFI v2.0 CLOUDINARY & MEDIA UPLOAD TESTS ===\n');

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

// Sample binary images for testing
// Complete valid 1x1 pixel JPEG
const VALID_JPEG = Buffer.from(
  'ffd8ffe000104a46494600010101004800480000ffdb004300080606070605080707070909080a0c140d0c0b0b0c1912130f141d1a1f1e1d1a1c1c20242e2720222c231c1c2837292c30313434341f27393d38323c2e333431ffc0000b080001000101011100ffc4001f0000010501010101010100000000000000000102030405060708090a0bffda0008010100003f007f00ffd9',
  'hex'
);

const VALID_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);

const VALID_WEBP = Buffer.from(
  '524946461a000000574542505650384c0d0000002f00000010071011118888fe0700',
  'hex'
);

const FAKE_SPOOFED_IMAGE = Buffer.from('MZ This is not a real image header, it is an executable or text');

async function runUploadTests() {
  let server = null;
  try {
    const JWT_SECRET = process.env.JWT_SECRET || 'test_secret_for_upload_validation_testing_32chars';
    process.env.JWT_SECRET = JWT_SECRET;

    // Connect DB if URI present (needed by auth middleware to resolve user)
    if (process.env.MONGODB_URI) {
      if (mongoose.connection.readyState !== 1) {
        await mongoose.connect(process.env.MONGODB_URI);
      }
    }

    const User = require('./src/models/User');
    const Shop = require('./src/models/Shop');
    const Town = require('./src/models/Town');

    // 1. UNIT TESTS: BINARY MAGIC BYTE VALIDATION
    console.log('--- 1. Image Format & Magic Byte Validation ---');
    assert(validateImageBuffer(VALID_JPEG) === 'image/jpeg', 'JPEG magic numbers (FF D8 FF) correctly verified');
    assert(validateImageBuffer(VALID_PNG) === 'image/png', 'PNG magic numbers (89 50 4E 47) correctly verified');
    assert(validateImageBuffer(VALID_WEBP) === 'image/webp', 'WebP magic numbers (RIFF...WEBP) correctly verified');
    assert(validateImageBuffer(FAKE_SPOOFED_IMAGE) === false, 'Spoofed file buffer with fake extension is correctly rejected');
    assert(validateImageBuffer(Buffer.from('tiny')) === false, 'Buffer under 12 bytes returns false safely');

    // 2. SETUP TEST HTTP SERVER
    console.log('\n--- 2. Setting Up Test HTTP Server for API Verification ---');
    const app = express();
    app.use(express.json());
    app.use('/api/uploads', uploadRoutes);

    server = http.createServer(app);
    await new Promise(resolve => server.listen(0, resolve));
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}/api/uploads`;
    console.log(`Test server active on ${baseUrl}\n`);

    // Create test town and shops fixtures in DB
    const testTown = await Town.findOneAndUpdate(
      { name: 'Upload Test Town' },
      {
        district: 'Upload District',
        location: { type: 'Point', coordinates: [76.9558, 11.0168] },
        serviceRadiusKm: 10,
        isActive: true
      },
      { upsert: true, new: true }
    );

    const testShop = await Shop.findOneAndUpdate(
      { name: 'Upload Test Shop A' },
      {
        town: testTown._id,
        category: 'grocery',
        address: '123 Test Market',
        location: { type: 'Point', coordinates: [76.9558, 11.0168] },
        isActive: true
      },
      { upsert: true, new: true }
    );

    const otherShop = await Shop.findOneAndUpdate(
      { name: 'Upload Test Shop B' },
      {
        town: testTown._id,
        category: 'bakery',
        address: '456 Test Market',
        location: { type: 'Point', coordinates: [76.9558, 11.0168] },
        isActive: true
      },
      { upsert: true, new: true }
    );

    const dummyShopId = testShop._id;
    const otherShopId = otherShop._id;

    const customerUser = await User.findOneAndUpdate(
      { email: 'test.upload.customer@jesfi.test' },
      { name: 'Upload Customer', passwordHash: 'hash', role: 'customer', town: testTown._id, isActive: true },
      { upsert: true, new: true }
    );
    const riderUser = await User.findOneAndUpdate(
      { email: 'test.upload.rider@jesfi.test' },
      { name: 'Upload Rider', passwordHash: 'hash', role: 'rider', town: testTown._id, isActive: true },
      { upsert: true, new: true }
    );
    const shopManagerUser = await User.findOneAndUpdate(
      { email: 'test.upload.manager@jesfi.test' },
      { name: 'Upload Manager', passwordHash: 'hash', role: 'shop_manager', shop: dummyShopId, town: testTown._id, isActive: true },
      { upsert: true, new: true }
    );
    const superAdminUser = await User.findOneAndUpdate(
      { email: 'test.upload.admin@jesfi.test' },
      { name: 'Upload Admin', passwordHash: 'hash', role: 'super_admin', isActive: true },
      { upsert: true, new: true }
    );

    const customerToken = jwt.sign({ sub: customerUser._id, role: 'customer' }, JWT_SECRET);
    const riderToken = jwt.sign({ sub: riderUser._id, role: 'rider' }, JWT_SECRET);
    const managerToken = jwt.sign({ sub: shopManagerUser._id, role: 'shop_manager', shop: dummyShopId }, JWT_SECRET);
    const superAdminToken = jwt.sign({ sub: superAdminUser._id, role: 'super_admin' }, JWT_SECRET);

    // 3. HTTP ENDPOINT AUTH & ROLE ACCESS TESTS
    console.log('--- 3. Authorization & Role Access Control on Upload Endpoints ---');

    // 3a: Anonymous request to /slip
    const resAnon = await fetch(`${baseUrl}/slip`, { method: 'POST' });
    assert(resAnon.status === 401, 'Anonymous request to /api/uploads/slip returns 401 Unauthorized', `status=${resAnon.status}`);

    // 3b: Rider request to /slip (must be customer only)
    const resRiderSlip = await fetch(`${baseUrl}/slip`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${riderToken}` }
    });
    const riderSlipText = await resRiderSlip.text();
    assert(resRiderSlip.status === 403, 'Rider attempting /api/uploads/slip is blocked with 403 Forbidden', `status=${resRiderSlip.status}, body=${riderSlipText}`);

    // 3c: Customer request to /product (must be super_admin or shop_manager)
    const resCustProd = await fetch(`${baseUrl}/product`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerToken}` }
    });
    const custProdText = await resCustProd.text();
    assert(resCustProd.status === 403, 'Customer attempting /api/uploads/product is blocked with 403 Forbidden', `status=${resCustProd.status}, body=${custProdText}`);

    // 3d: Rider request to /product
    const resRiderProd = await fetch(`${baseUrl}/product`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${riderToken}` }
    });
    const riderProdText = await resRiderProd.text();
    assert(resRiderProd.status === 403, 'Rider attempting /api/uploads/product is blocked with 403 Forbidden', `status=${resRiderProd.status}, body=${riderProdText}`);

    // 4. MULTER VALIDATION ON /api/uploads/slip
    console.log('\n--- 4. Multer Upload Validation on /api/uploads/slip ---');

    // 4a: Missing file field
    const formEmpty = new FormData();
    const resMissing = await fetch(`${baseUrl}/slip`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerToken}` },
      body: formEmpty
    });
    const missingText = await resMissing.text();
    assert(resMissing.status === 400, 'Request with missing file returns 400 Bad Request', `status=${resMissing.status}, body=${missingText}`);

    // 4b: Invalid extension / MIME (.txt file)
    const formTxt = new FormData();
    formTxt.append('image', new Blob(['Hello text file'], { type: 'text/plain' }), 'test.txt');
    const resTxt = await fetch(`${baseUrl}/slip`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerToken}` },
      body: formTxt
    });
    assert(resTxt.status === 400, 'Unsupported MIME type (text/plain) is rejected with 400 Bad Request');

    // 4c: Spoofed file (text file renamed to .png)
    const formSpoof = new FormData();
    formSpoof.append('image', new Blob([FAKE_SPOOFED_IMAGE], { type: 'image/png' }), 'spoof.png');
    const resSpoof = await fetch(`${baseUrl}/slip`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerToken}` },
      body: formSpoof
    });
    assert(resSpoof.status === 400, 'Spoofed file content (text renamed to .png) is rejected by binary inspection');

    // 4d: Oversized file (> 5 MB)
    console.log('Testing 5MB size limit rejection...');
    const oversizedBuffer = Buffer.alloc(5 * 1024 * 1024 + 1024, 0xFF); // 5MB + 1KB
    const formOversized = new FormData();
    formOversized.append('image', new Blob([oversizedBuffer], { type: 'image/jpeg' }), 'oversized.jpg');
    const resOversized = await fetch(`${baseUrl}/slip`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerToken}` },
      body: formOversized
    });
    assert(resOversized.status === 400, 'File exceeding 5MB is rejected by Multer size limiter');

    // 5. SHOP MANAGER OWNERSHIP ENFORCEMENT ON /api/uploads/product
    console.log('\n--- 5. Shop Manager Ownership Enforcement on /api/uploads/product ---');

    // 5a: Shop Manager attempting to upload for a DIFFERENT shopId
    const formTampered = new FormData();
    formTampered.append('image', new Blob([VALID_PNG], { type: 'image/png' }), 'prod.png');
    formTampered.append('shopId', otherShopId.toString());

    const resTampered = await fetch(`${baseUrl}/product`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${managerToken}` },
      body: formTampered
    });
    assert(resTampered.status === 403, 'Shop Manager tampering with foreign shopId is blocked with 403 Forbidden');

    // 6. CLOUDINARY CONFIGURATION & LIVE INTEGRATION TEST
    console.log('\n--- 6. Cloudinary Configuration & Integration Test ---');
    const configured = isConfigured();
    console.log(`Cloudinary Configured in .env: ${configured ? 'YES' : 'NO'}`);

    if (configured) {
      // 6a: Test live upload of sample shopping slip by Customer
      console.log('Executing live Cloudinary upload test for Customer shopping slip...');
      const formValidSlip = new FormData();
      formValidSlip.append('image', new Blob([VALID_JPEG], { type: 'image/jpeg' }), 'test-slip.jpg');

      const resLiveSlip = await fetch(`${baseUrl}/slip`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${customerToken}` },
        body: formValidSlip
      });
      const slipData = await resLiveSlip.json();

      assert(resLiveSlip.status === 201, 'Live shopping slip upload returns 201 Created');
      assert(slipData.secure_url && slipData.secure_url.startsWith('https://res.cloudinary.com'), 'Cloudinary returned valid secure_url');
      assert(slipData.public_id && slipData.public_id.startsWith('jesfi/shopping-slips'), 'Cloudinary stored asset in jesfi/shopping-slips folder');

      // Cleanup test asset from Cloudinary
      if (slipData.public_id) {
        console.log(`Cleaning up test slip asset [${slipData.public_id}]...`);
        const deleted = await deleteImage(slipData.public_id);
        assert(deleted, 'Test slip asset successfully deleted from Cloudinary');
      }

      // 6b: Test live upload of sample product image by Shop Manager
      console.log('\nExecuting live Cloudinary upload test for Shop Manager product image...');
      const formValidProd = new FormData();
      formValidProd.append('image', new Blob([VALID_PNG], { type: 'image/png' }), 'test-product.png');

      const resLiveProd = await fetch(`${baseUrl}/product`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${managerToken}` },
        body: formValidProd
      });
      const prodData = await resLiveProd.json();

      assert(resLiveProd.status === 201, 'Live product image upload returns 201 Created');
      assert(prodData.secure_url && prodData.secure_url.startsWith('https://res.cloudinary.com'), 'Cloudinary returned valid secure_url for product');
      assert(prodData.public_id && prodData.public_id.startsWith('jesfi/products'), 'Cloudinary stored asset in jesfi/products folder');
      assert(prodData.shop === dummyShopId.toString(), 'Response derives correct shop context from authenticated Shop Manager');

      // Cleanup test product asset from Cloudinary
      if (prodData.public_id) {
        console.log(`Cleaning up test product asset [${prodData.public_id}]...`);
        const deletedProd = await deleteImage(prodData.public_id);
        assert(deletedProd, 'Test product asset successfully deleted from Cloudinary');
      }

      // 6c: Test live upload by Super Admin (with explicit shopId)
      console.log('\nExecuting live Cloudinary upload test for Super Admin product image...');
      const formAdminProd = new FormData();
      formAdminProd.append('image', new Blob([VALID_WEBP], { type: 'image/webp' }), 'test-admin-product.webp');
      formAdminProd.append('shopId', otherShopId.toString());

      const resLiveAdmin = await fetch(`${baseUrl}/product`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${superAdminToken}` },
        body: formAdminProd
      });
      const adminData = await resLiveAdmin.json();

      assert(resLiveAdmin.status === 201, 'Super Admin product upload returns 201 Created');
      assert(adminData.shop === otherShopId.toString(), 'Super Admin can specify any shop for product media');

      if (adminData.public_id) {
        console.log(`Cleaning up test admin product asset [${adminData.public_id}]...`);
        const deletedAdmin = await deleteImage(adminData.public_id);
        assert(deletedAdmin, 'Test admin product asset successfully deleted from Cloudinary');
      }
    } else {
      console.log('Skipping live Cloudinary upload (mocking verification): Credentials not set.');
    }

    // Clean up test users, shops, towns
    await User.deleteMany({
      email: {
        $in: [
          'test.upload.customer@jesfi.test',
          'test.upload.rider@jesfi.test',
          'test.upload.manager@jesfi.test',
          'test.upload.admin@jesfi.test'
        ]
      }
    });
    await Shop.deleteMany({ name: { $in: ['Upload Test Shop A', 'Upload Test Shop B'] } });
    await Town.deleteMany({ name: 'Upload Test Town' });

    console.log('\n======================================================');
    console.log(`TOTAL TESTS PASSED: ${passCount}`);
    console.log(`TOTAL TESTS FAILED: ${failCount}`);
    if (failCount === 0) {
      console.log('ALL MEDIA UPLOAD & CLOUDINARY INTEGRATION TESTS PASSED!');
    }
    console.log('======================================================\n');
  } catch (err) {
    console.error('Test execution error:', err);
    failCount++;
  } finally {
    if (server) {
      server.close();
    }
    if (mongoose.connection.readyState === 1) {
      await mongoose.disconnect();
    }
    process.exit(failCount === 0 ? 0 : 1);
  }
}

runUploadTests();
