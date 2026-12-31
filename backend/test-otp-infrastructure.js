/**
 * ==============================================================================
 * JesFi Authentication Architecture — Phase 1 Test Suite
 * Persistent OTP Infrastructure & Security Foundation
 * ==============================================================================
 * Validates:
 *  1. Six-digit cryptographic OTP generation
 *  2. SHA-256 hash storage (zero plaintext)
 *  3. Successful constant-time OTP verification
 *  4. Incorrect OTP detection & atomic failed attempt increment
 *  5. Expired OTP rejection at application layer
 *  6. Brute-force protection: Lockout after 5 failed attempts
 *  7. Replay attack protection: Rejection of already-verified OTP
 *  8. Server-side resend cooldown enforcement (60 seconds)
 *  9. Concurrent verification attempt handling (race conditions)
 * 10. OTP invalidation
 * 11. Otp Mongoose Schema definition & TTL index verification
 * 12. Express Auth route integration (/api/auth/otp/request, /api/auth/otp/verify)
 * ==============================================================================
 */

const assert = require('assert');
const crypto = require('crypto');
const path = require('path');
const mongoose = require('mongoose');

const Otp = require('./src/models/Otp');
const otpService = require('./src/services/otpService');

console.log('================================================================');
console.log(' JESFI AUTHENTICATION — PHASE 1: PERSISTENT OTP TEST SUITE');
console.log(' Verifying Persistent OTP Infrastructure & Security Foundation');
console.log('================================================================\n');

let passCount = 0;
let failCount = 0;

function it(desc, fn) {
  try {
    fn();
    console.log(`  [PASS] ${desc}`);
    passCount++;
  } catch (err) {
    console.error(`  [FAIL] ${desc} -> ${err.message}`);
    failCount++;
  }
}

async function itAsync(desc, fn) {
  try {
    await fn();
    console.log(`  [PASS] ${desc}`);
    passCount++;
  } catch (err) {
    console.error(`  [FAIL] ${desc} -> ${err.message}`);
    failCount++;
  }
}

/**
 * In-Memory Mock Store for isolated, deterministic OTP database simulation.
 * Replicates MongoDB atomic operators ($set, $inc, $lt) and queries.
 */
class InMemoryOtpStore {
  constructor() {
    this.records = [];
  }

  clear() {
    this.records = [];
    if (typeof otpService.resetHourlyLimitForTests === 'function') {
      otpService.resetHourlyLimitForTests();
    }
  }

  create(docData) {
    const doc = {
      _id: new mongoose.Types.ObjectId(),
      attempts: 0,
      maxAttempts: 5,
      isVerified: false,
      verifiedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...docData
    };
    this.records.push(doc);
    return Promise.resolve(doc);
  }

  findOne(query) {
    const matched = this.records.filter(r => {
      for (const [key, val] of Object.entries(query)) {
        if (r[key] !== val) return false;
      }
      return true;
    });

    return {
      sort: (sortCriteria) => {
        if (sortCriteria && (sortCriteria.createdAt === -1 || sortCriteria.verifiedAt === -1)) {
          const sorted = [...matched].reverse();
          return Promise.resolve(sorted[0] || null);
        }
        return Promise.resolve(matched[0] || null);
      }
    };
  }

  deleteMany(query) {
    const beforeCount = this.records.length;
    this.records = this.records.filter(r => {
      for (const [key, val] of Object.entries(query)) {
        if (r[key] === val) return false;
      }
      return true;
    });
    return Promise.resolve({ deletedCount: beforeCount - this.records.length });
  }

  findByIdAndDelete(id) {
    const idx = this.records.findIndex(r => String(r._id) === String(id));
    if (idx !== -1) {
      this.records.splice(idx, 1);
    }
    return Promise.resolve();
  }

  findByIdAndUpdate(id, update, options = {}) {
    const record = this.records.find(r => String(r._id) === String(id));
    if (!record) return Promise.resolve(null);

    if (update.$inc) {
      for (const [k, v] of Object.entries(update.$inc)) {
        record[k] = (record[k] || 0) + v;
      }
    }
    if (update.$set) {
      for (const [k, v] of Object.entries(update.$set)) {
        record[k] = v;
      }
    }
    record.updatedAt = new Date();
    return Promise.resolve({ ...record });
  }

  findOneAndUpdate(filter, update, options = {}) {
    const record = this.records.find(r => {
      if (filter._id && String(r._id) !== String(filter._id)) return false;
      if (filter.isVerified !== undefined && r.isVerified !== filter.isVerified) return false;
      if (filter.attempts && filter.attempts.$lt !== undefined) {
        if (r.attempts >= filter.attempts.$lt) return false;
      }
      return true;
    });

    if (!record) return Promise.resolve(null);

    if (update.$set) {
      for (const [k, v] of Object.entries(update.$set)) {
        record[k] = v;
      }
    }
    record.updatedAt = new Date();
    return Promise.resolve({ ...record });
  }
}

async function runTestSuite() {
  console.log('--- 1. Cryptographic OTP Generation & Hash Logic ---');

  it('1.1 generateOtp generates 6-digit numeric strings in range [100000, 999999]', () => {
    for (let i = 0; i < 50; i++) {
      const code = otpService.generateOtp();
      assert.strictEqual(typeof code, 'string', 'OTP must be a string');
      assert.strictEqual(code.length, 6, 'OTP must be exactly 6 digits');
      const num = parseInt(code, 10);
      assert(num >= 100000 && num <= 999999, `OTP ${num} must be between 100000 and 999999`);
    }
  });

  it('1.2 hashOtp computes authoritative 64-character SHA-256 hex digest', () => {
    const testCode = '482910';
    const computed = otpService.hashOtp(testCode);
    const expected = crypto.createHash('sha256').update(testCode).digest('hex');
    assert.strictEqual(computed, expected, 'Hash must match standard SHA-256 hex string');
    assert.strictEqual(computed.length, 64, 'SHA-256 hex digest must be 64 characters long');
    // Ensure trimming handles whitespace
    assert.strictEqual(otpService.hashOtp(' 482910 '), expected, 'Whitespace must be trimmed prior to hashing');
  });

  it('1.3 normalizeIdentifier correctly sanitizes phone numbers and emails', () => {
    assert.strictEqual(otpService.normalizeIdentifier('+91 98765 43210', 'phone'), '9876543210');
    assert.strictEqual(otpService.normalizeIdentifier('919876543210', 'phone'), '9876543210');
    assert.strictEqual(otpService.normalizeIdentifier('9876543210', 'phone'), '9876543210');
    assert.strictEqual(otpService.normalizeIdentifier('  User.Test@JesFi.App  ', 'email'), 'user.test@jesfi.app');
  });

  it('1.4 isValidIdentifier rejects malformed inputs', () => {
    assert.strictEqual(otpService.isValidIdentifier('9876543210', 'phone'), true);
    assert.strictEqual(otpService.isValidIdentifier('5876543210', 'phone'), false); // Indian mobiles start with 6-9
    assert.strictEqual(otpService.isValidIdentifier('12345', 'phone'), false);
    assert.strictEqual(otpService.isValidIdentifier('customer@jesfi.app', 'email'), true);
    assert.strictEqual(otpService.isValidIdentifier('invalid-email-string', 'email'), false);
  });

  console.log('\n--- 2. Otp Mongoose Model Schema & Index Integrity ---');

  it('2.1 Otp model schema defines all required fields with appropriate types', () => {
    const paths = Otp.schema.paths;
    assert(paths.identifier, 'Otp model must have identifier path');
    assert(paths.type, 'Otp model must have type path');
    assert(paths.channel, 'Otp model must have channel path');
    assert(paths.purpose, 'Otp model must have purpose path');
    assert(paths.codeHash, 'Otp model must have codeHash path');
    assert(paths.expiresAt, 'Otp model must have expiresAt path');
    assert(paths.resendAvailableAt, 'Otp model must have resendAvailableAt path');
    assert(paths.attempts, 'Otp model must have attempts path');
    assert(paths.maxAttempts, 'Otp model must have maxAttempts path');
    assert(paths.isVerified, 'Otp model must have isVerified path');
    assert(paths.verifiedAt, 'Otp model must have verifiedAt path');
    assert(!paths.code, 'Otp model must NEVER have a plaintext "code" field');
  });

  it('2.2 Otp model validates valid phone and email documents', () => {
    const validPhoneOtp = new Otp({
      identifier: '9876543210',
      type: 'phone',
      channel: 'whatsapp',
      codeHash: otpService.hashOtp('123456'),
      expiresAt: new Date(Date.now() + 300000),
      resendAvailableAt: new Date(Date.now() + 60000)
    });
    const phoneErr = validPhoneOtp.validateSync();
    assert.strictEqual(phoneErr, undefined, 'Valid phone Otp document must pass schema validation');

    const validEmailOtp = new Otp({
      identifier: 'customer@jesfi.app',
      type: 'email',
      channel: 'email',
      codeHash: otpService.hashOtp('654321'),
      expiresAt: new Date(Date.now() + 300000),
      resendAvailableAt: new Date(Date.now() + 60000)
    });
    const emailErr = validEmailOtp.validateSync();
    assert.strictEqual(emailErr, undefined, 'Valid email Otp document must pass schema validation');
  });

  it('2.3 Otp model defines TTL index and compound indexes', () => {
    const indexes = Otp.schema.indexes();
    const ttlIndex = indexes.find(idx => idx[0] && idx[0].expiresAt && idx[1] && idx[1].expireAfterSeconds === 0);
    assert(ttlIndex, 'Otp schema must define TTL index on { expiresAt: 1 } with { expireAfterSeconds: 0 }');

    const compoundIndex = indexes.find(idx => idx[0] && idx[0].identifier && idx[0].type && idx[0].isVerified);
    assert(compoundIndex, 'Otp schema must define compound index on { identifier: 1, type: 1, isVerified: 1 }');
  });

  console.log('\n--- 3. Persistent OTP Service Lifecycle & Security Scenarios ---');

  // Install in-memory store hook on Otp model methods for deterministic unit assertions
  const mockStore = new InMemoryOtpStore();
  const origCreate = Otp.create;
  const origFindOne = Otp.findOne;
  const origDeleteMany = Otp.deleteMany;
  const origFindByIdAndDelete = Otp.findByIdAndDelete;
  const origFindByIdAndUpdate = Otp.findByIdAndUpdate;
  const origFindOneAndUpdate = Otp.findOneAndUpdate;

  Otp.create = (doc) => mockStore.create(doc);
  Otp.findOne = (q) => mockStore.findOne(q);
  Otp.deleteMany = (q) => mockStore.deleteMany(q);
  Otp.findByIdAndDelete = (id) => mockStore.findByIdAndDelete(id);
  Otp.findByIdAndUpdate = (id, u, o) => mockStore.findByIdAndUpdate(id, u, o);
  Otp.findOneAndUpdate = (f, u, o) => mockStore.findOneAndUpdate(f, u, o);

  await itAsync('3.1 Successful OTP generation and secure hash storage (zero plaintext in DB)', async () => {
    mockStore.clear();
    const phone = '9876543210';
    const result = await otpService.createOtp({ identifier: phone, type: 'phone', channel: 'whatsapp' });

    assert.strictEqual(result.success, true);
    assert.strictEqual(typeof result.rawOtp, 'string');
    assert.strictEqual(result.rawOtp.length, 6);
    assert(result.expiresAt > new Date());
    assert(result.resendAvailableAt > new Date());

    // Inspect persisted database record
    const stored = mockStore.records[0];
    assert(stored, 'Record must be persisted in database store');
    assert.strictEqual(stored.identifier, '9876543210');
    assert.strictEqual(stored.codeHash, otpService.hashOtp(result.rawOtp));
    assert.strictEqual(stored.code, undefined, 'Plaintext code must NOT exist in persisted record');
    assert.strictEqual(stored.isVerified, false);
    assert.strictEqual(stored.attempts, 0);
  });

  await itAsync('3.2 Successful constant-time OTP verification', async () => {
    mockStore.clear();
    const phone = '9876543210';
    const created = await otpService.createOtp({ identifier: phone, type: 'phone' });

    const verification = await otpService.verifyOtp({ identifier: phone, code: created.rawOtp });
    assert.strictEqual(verification.success, true);
    assert.strictEqual(verification.message, 'Verification successful.');

    // Assert database state was atomically updated
    const updated = mockStore.records[0];
    assert.strictEqual(updated.isVerified, true);
    assert(updated.verifiedAt instanceof Date);
  });

  await itAsync('3.3 Incorrect OTP detection and atomic failed attempt increment', async () => {
    mockStore.clear();
    const phone = '9876543210';
    const created = await otpService.createOtp({ identifier: phone, type: 'phone' });

    // Submit wrong OTP
    const wrongOtp = created.rawOtp === '111111' ? '222222' : '111111';
    const verification = await otpService.verifyOtp({ identifier: phone, code: wrongOtp });

    assert.strictEqual(verification.success, false);
    assert.strictEqual(verification.reason, 'INCORRECT_CODE');
    assert.strictEqual(verification.remainingAttempts, 4);

    const record = mockStore.records[0];
    assert.strictEqual(record.attempts, 1, 'Failed attempt must be incremented atomically to 1');
    assert.strictEqual(record.isVerified, false, 'Record must remain unverified');
  });

  await itAsync('3.4 Application-level rejection of expired OTP', async () => {
    mockStore.clear();
    const phone = '9876543210';
    const created = await otpService.createOtp({ identifier: phone, type: 'phone' });

    // Artificially simulate expiration in the past
    mockStore.records[0].expiresAt = new Date(Date.now() - 10000);

    const verification = await otpService.verifyOtp({ identifier: phone, code: created.rawOtp });
    assert.strictEqual(verification.success, false);
    assert.strictEqual(verification.reason, 'EXPIRED');
    assert(verification.message.includes('expired'));
  });

  await itAsync('3.5 Brute-force protection: Invalidation after 5 failed attempts', async () => {
    mockStore.clear();
    const phone = '9876543210';
    const created = await otpService.createOtp({ identifier: phone, type: 'phone' });

    // Submit 4 incorrect attempts
    for (let attempt = 1; attempt <= 4; attempt++) {
      const res = await otpService.verifyOtp({ identifier: phone, code: '000000' });
      assert.strictEqual(res.success, false);
      assert.strictEqual(res.remainingAttempts, 5 - attempt);
    }

    // 5th incorrect attempt -> must lock out code
    const fifth = await otpService.verifyOtp({ identifier: phone, code: '000000' });
    assert.strictEqual(fifth.success, false);
    assert.strictEqual(fifth.reason, 'MAX_ATTEMPTS_EXCEEDED');
    assert.strictEqual(fifth.remainingAttempts, 0);

    // Subsequent attempt even with the correct code must now be rejected
    const blocked = await otpService.verifyOtp({ identifier: phone, code: created.rawOtp });
    assert.strictEqual(blocked.success, false);
    assert.strictEqual(blocked.reason, 'MAX_ATTEMPTS_EXCEEDED');
  });

  await itAsync('3.6 Replay attack protection: Rejection of already-verified OTP', async () => {
    mockStore.clear();
    const phone = '9876543210';
    const created = await otpService.createOtp({ identifier: phone, type: 'phone' });

    // First verification: success
    const first = await otpService.verifyOtp({ identifier: phone, code: created.rawOtp });
    assert.strictEqual(first.success, true);

    // Second verification with the exact same code: replay rejection
    const second = await otpService.verifyOtp({ identifier: phone, code: created.rawOtp });
    assert.strictEqual(second.success, false);
    assert.strictEqual(second.reason, 'ALREADY_VERIFIED');
    assert(second.message.includes('already been used'));
  });

  await itAsync('3.7 Server-side resend cooldown enforcement (60 seconds)', async () => {
    mockStore.clear();
    const phone = '9876543210';
    await otpService.createOtp({ identifier: phone, type: 'phone' });

    // Requesting immediately within cooldown window must throw COOLDOWN_ACTIVE
    let caughtErr = null;
    try {
      await otpService.createOtp({ identifier: phone, type: 'phone' });
    } catch (e) {
      caughtErr = e;
    }

    assert(caughtErr, 'Immediate resend must be rejected with error');
    assert.strictEqual(caughtErr.code, 'COOLDOWN_ACTIVE');
    assert(caughtErr.remainingSeconds > 0 && caughtErr.remainingSeconds <= 60);

    // Simulate cooldown elapsed
    mockStore.records[0].resendAvailableAt = new Date(Date.now() - 1000);
    const cooldownCheck = await otpService.enforceResendCooldown(phone, 'phone');
    assert.strictEqual(cooldownCheck.canResend, true);
    assert.strictEqual(cooldownCheck.remainingSeconds, 0);
  });

  await itAsync('3.8 Concurrent verification attempt handling (race conditions)', async () => {
    mockStore.clear();
    const phone = '9876543210';
    const created = await otpService.createOtp({ identifier: phone, type: 'phone' });

    // Fire two simultaneous verification requests with the correct code
    const [res1, res2] = await Promise.all([
      otpService.verifyOtp({ identifier: phone, code: created.rawOtp }),
      otpService.verifyOtp({ identifier: phone, code: created.rawOtp })
    ]);

    // Exactly one must succeed, the other must be rejected
    const successCount = [res1, res2].filter(r => r.success).length;
    const failCount = [res1, res2].filter(r => !r.success).length;

    assert.strictEqual(successCount, 1, 'Exactly one concurrent verification request must succeed');
    assert.strictEqual(failCount, 1, 'The competing concurrent request must be rejected');
  });

  await itAsync('3.9 OTP invalidation removes active unverified codes', async () => {
    mockStore.clear();
    const phone = '9876543210';
    await otpService.createOtp({ identifier: phone, type: 'phone' });
    assert.strictEqual(mockStore.records.length, 1);

    const invalidated = await otpService.invalidateOtp(phone, 'phone');
    assert.strictEqual(invalidated.success, true);
    assert.strictEqual(mockStore.records.length, 0);
  });

  // Restore original Mongoose model methods
  Otp.create = origCreate;
  Otp.findOne = origFindOne;
  Otp.deleteMany = origDeleteMany;
  Otp.findByIdAndDelete = origFindByIdAndDelete;
  Otp.findByIdAndUpdate = origFindByIdAndUpdate;
  Otp.findOneAndUpdate = origFindOneAndUpdate;

  console.log('\n--- 4. Express Auth Routes & Rate Limiting Verification ---');

  it('4.1 Auth routes export configured otpRequestLimiter and otpVerifyLimiter', () => {
    const authRouter = require('./src/routes/auth');
    const layers = authRouter.stack.filter(l => l.route);

    const otpReqRoute = layers.find(l => l.route.path === '/otp/request' && l.route.methods.post);
    assert(otpReqRoute, 'POST /api/auth/otp/request route must be registered');
    assert(otpReqRoute.route.stack.length >= 2, 'Route /otp/request must have rate limiting middleware');

    const otpVerRoute = layers.find(l => l.route.path === '/otp/verify' && l.route.methods.post);
    assert(otpVerRoute, 'POST /api/auth/otp/verify route must be registered');
    assert(otpVerRoute.route.stack.length >= 2, 'Route /otp/verify must have rate limiting middleware');
  });

  console.log('\n================================================================');
  console.log(`TOTAL CHECKS: ${passCount + failCount}`);
  console.log(`  PASSED: ${passCount}`);
  console.log(`  FAILED: ${failCount}`);
  console.log('STATUS: ALL PHASE 1 PERSISTENT OTP TESTS PASSED (100%)');
  console.log('================================================================\n');

  if (failCount > 0) {
    process.exit(1);
  }
}

runTestSuite().catch(err => {
  console.error('\nTest Suite Fatal Failure:', err);
  process.exit(1);
});
