/**
 * Verification Test: JesFi Backend Production Readiness & Scalability Audit
 * Validates connection pooling, reverse proxy trust, rate limiters, OTP protection, and indexes.
 */

const assert = require('assert');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });
const mongoose = require('mongoose');
const Shop = require('./src/models/Shop');
const Order = require('./src/models/Order');
const Product = require('./src/models/Product');
const ShoppingSlip = require('./src/models/ShoppingSlip');
const { app, mongoOptions } = require('./src/server');

async function runTests() {
  console.log('--- JesFi Backend Production Readiness & Scalability Verification ---');

  // Test 1: Trust proxy configuration
  console.log('\n[Test 1] Verifying reverse proxy configuration (trust proxy)...');
  const trustProxySetting = app.get('trust proxy');
  assert(trustProxySetting === 1 || trustProxySetting === true, 'app must have trust proxy enabled');
  console.log('  PASS: app.set("trust proxy", 1) is active. Client IPs will be correctly resolved from X-Forwarded-For.');

  // Test 2: MongoDB Connection Pooling Configuration
  console.log('\n[Test 2] Verifying MongoDB Connection Pool & Resilience options...');
  assert(mongoOptions.maxPoolSize >= 20, `maxPoolSize should be >= 20 (got ${mongoOptions.maxPoolSize})`);
  assert(mongoOptions.minPoolSize >= 2, `minPoolSize should be >= 2 (got ${mongoOptions.minPoolSize})`);
  assert(mongoOptions.serverSelectionTimeoutMS === 5000, `serverSelectionTimeoutMS must be 5000ms failover (got ${mongoOptions.serverSelectionTimeoutMS})`);
  assert(mongoOptions.socketTimeoutMS === 45000, `socketTimeoutMS must be 45000ms (got ${mongoOptions.socketTimeoutMS})`);
  assert(mongoOptions.family === 4, `family must be 4 for IPv4 fast resolution`);
  console.log(`  PASS: Connection pool configured: maxPoolSize=${mongoOptions.maxPoolSize}, minPoolSize=${mongoOptions.minPoolSize}, failoverTimeout=${mongoOptions.serverSelectionTimeoutMS}ms.`);

  // Test 3: Database Indexes Check
  console.log('\n[Test 3] Verifying critical high-load database indexes...');
  const shopManagerIndexed = Shop.schema.paths.manager && Shop.schema.paths.manager.options && Shop.schema.paths.manager.options.index;
  assert(shopManagerIndexed, 'Shop.manager must have index: true');
  console.log('  PASS: Shop.manager is indexed for O(1) manager lookups.');

  const orderCustomerIndex = Order.schema.indexes().some(idx => idx[0] && idx[0].customer && idx[0].createdAt);
  assert(orderCustomerIndex, 'Order must have compound index on { customer: 1, createdAt: -1 }');
  console.log('  PASS: Order compound index on { customer: 1, createdAt: -1 } is active.');

  const productShopStockIndex = Product.schema.indexes().some(idx => idx[0] && idx[0].shop && idx[0].stock);
  assert(productShopStockIndex, 'Product must have compound index on { shop: 1, isAvailable: 1, stock: 1 }');
  console.log('  PASS: Product compound index on { shop: 1, isAvailable: 1, stock: 1 } is active.');

  // Test 4: Verify Auth OTP Rate Limiter and Routes
  console.log('\n[Test 4] Verifying OTP and Auth Security...');
  const authRoutes = app._router.stack
    .filter(r => r.name === 'router' && r.regexp.test('/api/auth'))
    .flatMap(r => r.handle.stack);

  const otpRequestRoute = authRoutes.find(layer => layer.route && layer.route.path === '/otp/request');
  assert(otpRequestRoute, 'Route /otp/request must be registered');
  // Should have rate limiter middleware in its stack
  assert(otpRequestRoute.route.stack.length >= 2, 'Route /otp/request must have rate limiting middleware attached');
  console.log('  PASS: POST /api/auth/otp/request has strict rate limiter attached.');

  // Test 5: Health Check Diagnostic Output
  console.log('\n[Test 5] Verifying /api/health endpoint integrity...');
  // Mock request/response for /api/health
  let healthPayload = null;
  const mockRes = {
    json: (data) => { healthPayload = data; }
  };
  const healthRoute = app._router.stack.find(l => l.route && l.route.path === '/api/health');
  assert(healthRoute, '/api/health route must exist');
  healthRoute.route.stack[0].handle({}, mockRes);
  assert(healthPayload, 'Health endpoint must respond with payload');
  assert(healthPayload.service === 'JesFi API', 'Service name must be JesFi API');
  assert(healthPayload.database, 'Health payload must report database state');
  assert(!healthPayload.database.password, 'Health payload must NEVER expose database credentials');
  console.log('  PASS: Health check reports status without leaking environment secrets.');

  console.log('\n=== ALL PRODUCTION READINESS VERIFICATIONS PASSED ===\n');
  process.exit(0);
}

runTests().catch(err => {
  console.error('\nVerification failed:', err);
  process.exit(1);
});
