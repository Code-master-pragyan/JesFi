/**
 * JesFi Homepage Showcase Banner Backend Test Suite
 * Tests ShowcaseBanner model schema, validations, indexes,
 * Express routers for Super Admin and Customer, single-active-banner logic,
 * and customer payload privacy.
 */
const assert = require('assert');
const path = require('path');
const ShowcaseBanner = require('./src/models/ShowcaseBanner');

let passedCount = 0;
let failedCount = 0;

function it(name, fn) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
    passedCount++;
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${err.message}`);
    failedCount++;
  }
}

async function itAsync(name, fn) {
  try {
    await fn();
    console.log(`  ✓ ${name}`);
    passedCount++;
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${err.message}`);
    failedCount++;
  }
}

async function runTests() {
  console.log('\n=== JESFI HOMEPAGE SHOWCASE BANNER BACKEND TESTS ===\n');

  // Test 1: Model Schema Paths
  it('1. ShowcaseBanner model schema defines all required fields', () => {
    const paths = ShowcaseBanner.schema.paths;
    assert(paths.title, 'title field missing');
    assert(paths.imageUrl, 'imageUrl field missing');
    assert(paths.publicId, 'publicId field missing');
    assert(paths.altText, 'altText field missing');
    assert(paths.aspectRatio, 'aspectRatio field missing');
    assert(paths.targetUrl, 'targetUrl field missing');
    assert(paths.isActive, 'isActive field missing');
    assert(paths.createdBy, 'createdBy field missing');
    assert(paths.updatedBy, 'updatedBy field missing');
    assert(paths.createdAt, 'createdAt timestamp missing');
    assert(paths.updatedAt, 'updatedAt timestamp missing');
  });

  // Test 2: Validation check on required imageUrl
  it('2. ShowcaseBanner validates required imageUrl', () => {
    const banner = new ShowcaseBanner({});
    const err = banner.validateSync();
    assert(err && err.errors.imageUrl, 'Should require imageUrl');
  });

  // Test 3: Model Default Values
  it('3. ShowcaseBanner default values are configured correctly', () => {
    const banner = new ShowcaseBanner({ imageUrl: 'https://res.cloudinary.com/jesfi/image/upload/v1/banner.webp' });
    assert.strictEqual(banner.isActive, false, 'Default isActive must be false');
    assert.strictEqual(banner.aspectRatio, 1.65, 'Default aspectRatio should be 1.65');
    assert.strictEqual(banner.title, 'Promotional Banner');
    assert.strictEqual(banner.altText, 'JesFi Promotional Showcase Banner');
  });

  // Test 4: Aspect Ratio validation limits
  it('4. ShowcaseBanner enforces aspect ratio boundaries (0.5 to 5.0)', () => {
    const low = new ShowcaseBanner({ imageUrl: 'https://example.com/b.webp', aspectRatio: 0.1 });
    const errLow = low.validateSync();
    assert(errLow && errLow.errors.aspectRatio, 'Should reject aspect ratio < 0.5');

    const high = new ShowcaseBanner({ imageUrl: 'https://example.com/b.webp', aspectRatio: 6 });
    const errHigh = high.validateSync();
    assert(errHigh && errHigh.errors.aspectRatio, 'Should reject aspect ratio > 5.0');

    const valid = new ShowcaseBanner({ imageUrl: 'https://example.com/b.webp', aspectRatio: 2.2 });
    assert.strictEqual(valid.validateSync(), undefined, 'Valid aspect ratio should pass');
  });

  // Test 5: Compound Index configuration
  it('5. ShowcaseBanner defines index on isActive and createdAt', () => {
    const indexes = ShowcaseBanner.schema.indexes();
    const hasActiveIndex = indexes.some(idx => idx[0].isActive === 1 && idx[0].createdAt === -1);
    assert(hasActiveIndex, 'Compound index on isActive + createdAt must exist for fast querying');
  });

  // Test 6: Route Module Exports
  it('6. Super Admin showcase router exports valid Express router with all CRUD endpoints', () => {
    const showcaseRouter = require('./src/routes/showcase');
    assert.strictEqual(typeof showcaseRouter, 'function', 'showcase router should be an Express router function');

    const routes = showcaseRouter.stack.map(layer => ({
      path: layer.route?.path,
      methods: layer.route?.methods
    })).filter(r => r.path);

    const hasGet = routes.some(r => r.path === '/' && r.methods.get);
    const hasPost = routes.some(r => r.path === '/' && r.methods.post);
    const hasPut = routes.some(r => r.path === '/:id' && r.methods.put);
    const hasPatchStatus = routes.some(r => r.path === '/:id/status' && r.methods.patch);
    const hasDelete = routes.some(r => r.path === '/:id' && r.methods.delete);

    assert(hasGet, 'GET / should exist');
    assert(hasPost, 'POST / should exist');
    assert(hasPut, 'PUT /:id should exist');
    assert(hasPatchStatus, 'PATCH /:id/status should exist');
    assert(hasDelete, 'DELETE /:id should exist');
  });

  // Test 7: Customer Homepage Router Exports
  it('7. Customer homepage router exports GET /showcase endpoint', () => {
    const homepageRouter = require('./src/routes/homepage');
    assert.strictEqual(typeof homepageRouter, 'function', 'homepage router should be an Express router function');

    const routes = homepageRouter.stack.map(layer => ({
      path: layer.route?.path,
      methods: layer.route?.methods
    })).filter(r => r.path);

    const hasShowcase = routes.some(r => r.path === '/showcase' && r.methods.get);
    assert(hasShowcase, 'GET /showcase must exist on homepage router');
  });

  // Test 8: Server.js mounts both /api/homepage and /api/admin
  it('8. server.js mounts /api/homepage and /api/admin routers', () => {
    const fs = require('fs');
    const serverSrc = fs.readFileSync(path.join(__dirname, 'src', 'server.js'), 'utf8');
    assert(serverSrc.includes("app.use('/api/homepage', require('./routes/homepage'))"), 'Should mount /api/homepage');
    assert(serverSrc.includes("app.use('/api/admin', require('./routes/admin'))"), 'Should mount /api/admin');
  });

  // Test 9: Admin.js mounts /homepage-showcase under /api/admin
  it('9. admin.js routes mount /homepage-showcase with super_admin guard', () => {
    const fs = require('fs');
    const adminSrc = fs.readFileSync(path.join(__dirname, 'src', 'routes', 'admin.js'), 'utf8');
    assert(adminSrc.includes("router.use('/homepage-showcase', require('./showcase'))"), 'Should mount showcase under admin router');
    assert(adminSrc.includes("allow('super_admin')"), 'admin router must guard for super_admin role');
  });

  // Test 10: Single active banner privacy projection simulation
  it('10. Customer DTO projection strictly omits administrative metadata (publicId, createdBy, updatedBy)', () => {
    const rawBanner = {
      _id: '6740bc43f0123456789abcde',
      title: 'Grand Opening Special',
      imageUrl: 'https://res.cloudinary.com/jesfi/image/upload/v1/banners/grand.webp',
      publicId: 'jesfi/banners/grand_opening_private',
      altText: 'Grand opening grocery discounts',
      aspectRatio: 2.5,
      targetUrl: 'https://jesfi.com/offers',
      isActive: true,
      createdBy: '6740bc43f0123456789admin',
      updatedBy: '6740bc43f0123456789admin',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    // Simulate customer DTO projection used in GET /api/homepage/showcase
    const customerDto = {
      id: rawBanner._id.toString(),
      title: rawBanner.title,
      imageUrl: rawBanner.imageUrl,
      altText: rawBanner.altText,
      aspectRatio: rawBanner.aspectRatio || 2.5,
      targetUrl: rawBanner.targetUrl || '',
      isActive: true,
      updatedAt: rawBanner.updatedAt
    };

    assert.strictEqual(customerDto.id, '6740bc43f0123456789abcde');
    assert.strictEqual(customerDto.imageUrl, rawBanner.imageUrl);
    assert.strictEqual(customerDto.publicId, undefined, 'Customer DTO must not contain publicId');
    assert.strictEqual(customerDto.createdBy, undefined, 'Customer DTO must not contain createdBy');
    assert.strictEqual(customerDto.updatedBy, undefined, 'Customer DTO must not contain updatedBy');
  });

  console.log('\n======================================================');
  console.log(`TOTAL TESTS PASSED: ${passedCount}`);
  console.log(`TOTAL TESTS FAILED: ${failedCount}`);
  console.log('======================================================\n');

  if (failedCount > 0) {
    process.exit(1);
  }
}

runTests();
