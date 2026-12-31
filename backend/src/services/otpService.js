const crypto = require('crypto');
const Otp = require('../models/Otp');

/**
 * ==============================================================================
 * JesFi Authentication Architecture — Phase 1: OTP Service
 * ==============================================================================
 * Central service for persistent OTP generation, hashing, validation, cooldown,
 * and brute-force protection.
 *
 * Security Invariants:
 * 1. Six-digit numeric OTPs generated via cryptographically secure crypto.randomInt().
 * 2. OTPs stored as SHA-256 hashes; raw codes never persisted or written to logs.
 * 3. Constant-time hash verification via crypto.timingSafeEqual().
 * 4. Default expiration: 5 minutes.
 * 5. Maximum incorrect verification attempts: 5.
 * 6. Server-side resend cooldown: 60 seconds.
 * 7. Single-use guarantee: marked isVerified: true atomically upon success.
 * 8. Race-condition resilience via atomic MongoDB conditional updates.
 * ==============================================================================
 */

const DEFAULT_EXPIRY_MINUTES = 5;
const DEFAULT_COOLDOWN_SECONDS = 30;
const DEFAULT_MAX_ATTEMPTS = 5;
const DEFAULT_HOURLY_LIMIT = Number(process.env.OTP_HOURLY_LIMIT) > 0 ? Number(process.env.OTP_HOURLY_LIMIT) : 6;
const HOURLY_WINDOW_MS = 60 * 60 * 1000;
const MAX_TRACKED_IDENTIFIERS = 5000;

const hourlyRequestWindow = new Map();

function enforceHourlyLimit(identifier, type = 'phone', now = Date.now()) {
  const normId = normalizeIdentifier(identifier, type);
  if (!normId) return { allowed: true, retryAfterSeconds: 0 };
  const key = `${type}:${normId}`;
  const cutoff = now - HOURLY_WINDOW_MS;
  const existing = (hourlyRequestWindow.get(key) || []).filter((ts) => ts > cutoff);

  if (existing.length >= DEFAULT_HOURLY_LIMIT) {
    const oldest = existing[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + HOURLY_WINDOW_MS - now) / 1000));
    hourlyRequestWindow.set(key, existing);
    return { allowed: false, retryAfterSeconds };
  }

  existing.push(now);
  if (hourlyRequestWindow.has(key)) {
    hourlyRequestWindow.delete(key);
  }
  hourlyRequestWindow.set(key, existing);

  while (hourlyRequestWindow.size > MAX_TRACKED_IDENTIFIERS) {
    const oldestKey = hourlyRequestWindow.keys().next().value;
    if (oldestKey === undefined) break;
    hourlyRequestWindow.delete(oldestKey);
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

/**
 * Normalizes a phone or email identifier into canonical storage format.
 * - Phone: strips non-digits, normalizes to 10-digit Indian standard.
 * - Email: trims whitespace and converts to lowercase.
 *
 * @param {string} identifier - Raw recipient phone number or email address
 * @param {'phone'|'email'} type - Identifier type
 * @returns {string} Normalized identifier string
 */
function normalizeIdentifier(identifier, type = 'phone') {
  if (!identifier || typeof identifier !== 'string') {
    return '';
  }

  if (type === 'phone') {
    const digits = identifier.replace(/\D/g, '');
    // Support 10-digit standard or +91 prefix (12 digits starting with 91)
    if (digits.length === 12 && digits.startsWith('91')) {
      return digits.slice(2);
    }
    return digits.slice(-10);
  }

  if (type === 'email') {
    return identifier.trim().toLowerCase();
  }

  return identifier.trim();
}

/**
 * Validates the format of an identifier.
 *
 * @param {string} normalizedId - Normalized identifier
 * @param {'phone'|'email'} type - Identifier type
 * @returns {boolean} True if format matches expectations
 */
function isValidIdentifier(normalizedId, type = 'phone') {
  if (!normalizedId) return false;

  if (type === 'phone') {
    return /^[6-9]\d{9}$/.test(normalizedId);
  }

  if (type === 'email') {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedId);
  }

  return false;
}

/**
 * Generates a cryptographically random six-digit OTP.
 * Range: 100000 to 999999 inclusive.
 *
 * @returns {string} 6-digit numeric OTP string
 */
function generateOtp() {
  return crypto.randomInt(100000, 1000000).toString();
}

/**
 * Computes the SHA-256 hash of an OTP code string.
 *
 * @param {string} code - The plain OTP code
 * @returns {string} Hex-encoded SHA-256 digest (64 characters)
 */
function hashOtp(code) {
  return crypto
    .createHash('sha256')
    .update(String(code).trim())
    .digest('hex');
}

/**
 * Checks if resend cooldown is active for an identifier.
 *
 * @param {string} identifier - Raw or normalized identifier
 * @param {'phone'|'email'} type - Identifier type
 * @param {string} purpose - Purpose e.g. 'authentication'
 * @returns {Promise<{ canResend: boolean, remainingSeconds: number }>}
 */
async function enforceResendCooldown(identifier, type = 'phone', purpose = 'authentication') {
  const normId = normalizeIdentifier(identifier, type);
  if (!normId) {
    return { canResend: true, remainingSeconds: 0 };
  }

  const latest = await Otp.findOne({
    identifier: normId,
    type,
    purpose,
    isVerified: false
  }).sort({ createdAt: -1 });

  if (!latest || !latest.resendAvailableAt) {
    return { canResend: true, remainingSeconds: 0 };
  }

  const now = Date.now();
  const cooldownTarget = new Date(latest.resendAvailableAt).getTime();

  if (now < cooldownTarget) {
    const remainingSeconds = Math.ceil((cooldownTarget - now) / 1000);
    return { canResend: false, remainingSeconds };
  }

  return { canResend: true, remainingSeconds: 0 };
}

/**
 * Checks whether an OTP document is within the maximum allowed verification attempts.
 *
 * @param {object} otpDoc - Otp Mongoose document or plain object
 * @returns {boolean} True if attempts < maxAttempts
 */
function enforceAttemptLimit(otpDoc) {
  if (!otpDoc) return false;
  const attempts = Number.isFinite(otpDoc.attempts) ? otpDoc.attempts : 0;
  const maxAttempts = Number.isFinite(otpDoc.maxAttempts) ? otpDoc.maxAttempts : DEFAULT_MAX_ATTEMPTS;
  return attempts < maxAttempts;
}

/**
 * Creates and persists a new secure OTP in MongoDB.
 * Supersedes previous unverified active OTPs for the same identifier and purpose.
 *
 * @param {object} params
 * @param {string} params.identifier - Recipient phone number or email
 * @param {'phone'|'email'} [params.type='phone'] - Identifier type
 * @param {'whatsapp'|'email'|'sms'} [params.channel='whatsapp'] - Delivery channel
 * @param {string} [params.purpose='authentication'] - Purpose
 * @param {object} [params.metadata={}] - Optional request metadata (ip, userAgent)
 * @param {number} [params.expiryMinutes=5] - Validity window in minutes
 * @param {number} [params.cooldownSeconds=60] - Cooldown period in seconds
 * @returns {Promise<{ success: boolean, otpId: string, rawOtp: string, expiresAt: Date, resendAvailableAt: Date, channel: string, identifier: string }>}
 */
async function createOtp({
  identifier,
  type = 'phone',
  channel = 'whatsapp',
  purpose = 'authentication',
  metadata = {},
  expiryMinutes = DEFAULT_EXPIRY_MINUTES,
  cooldownSeconds = DEFAULT_COOLDOWN_SECONDS
} = {}) {
  const normId = normalizeIdentifier(identifier, type);
  if (!normId) {
    const err = new Error(type === 'phone' ? 'Valid mobile number is required.' : 'Valid email address is required.');
    err.code = 'INVALID_IDENTIFIER';
    err.status = 400;
    throw err;
  }

  if (!isValidIdentifier(normId, type)) {
    const err = new Error(
      type === 'phone'
        ? 'Please enter a valid 10-digit Indian mobile number.'
        : 'Please enter a valid email address.'
    );
    err.code = 'MALFORMED_IDENTIFIER';
    err.status = 400;
    throw err;
  }

  // 1. Enforce Server-Side Resend Cooldown
  const cooldown = await enforceResendCooldown(normId, type, purpose);
  if (!cooldown.canResend) {
    const err = new Error(`Please wait ${cooldown.remainingSeconds} second(s) before requesting a new code.`);
    err.code = 'COOLDOWN_ACTIVE';
    err.remainingSeconds = cooldown.remainingSeconds;
    err.status = 429;
    throw err;
  }

  // 1b. Enforce Per-Identifier Hourly Rate Limit
  const hourly = enforceHourlyLimit(normId, type);
  if (!hourly.allowed) {
    const err = new Error('Hourly OTP limit reached for this number. Please try again later.');
    err.code = 'HOURLY_LIMIT_EXCEEDED';
    err.remainingSeconds = hourly.retryAfterSeconds;
    err.status = 429;
    throw err;
  }

  // 2. Invalidate / delete previous active unverified OTPs to prevent duplicate codes
  await Otp.deleteMany({
    identifier: normId,
    type,
    purpose,
    isVerified: false
  });

  // 3. Generate 6-digit numeric OTP and compute SHA-256 hash
  const rawOtp = generateOtp();
  const codeHash = hashOtp(rawOtp);

  // 4. Calculate lifecycle timestamps
  const now = Date.now();
  const expiresAt = new Date(now + expiryMinutes * 60 * 1000);
  const resendAvailableAt = new Date(now + cooldownSeconds * 1000);

  // 5. Persist Otp document
  const otpDoc = await Otp.create({
    identifier: normId,
    type,
    channel,
    purpose,
    codeHash,
    expiresAt,
    resendAvailableAt,
    attempts: 0,
    maxAttempts: DEFAULT_MAX_ATTEMPTS,
    isVerified: false,
    metadata: {
      ip: metadata.ip || null,
      userAgent: metadata.userAgent || null
    }
  });

  return {
    success: true,
    otpId: otpDoc._id.toString(),
    rawOtp, // Passed to delivery provider; NEVER logged or persisted in DB
    expiresAt,
    resendAvailableAt,
    channel,
    identifier: normId
  };
}

/**
 * Authoritatively verifies a user-submitted OTP code against persistent MongoDB storage.
 *
 * Uses:
 *  - Constant-time timingSafeEqual() to eliminate timing side-channel attacks.
 *  - Atomic MongoDB operations to increment failed attempts and prevent race conditions.
 *  - Strict application-level expiration enforcement.
 *  - Maximum failed attempt thresholding.
 *
 * @param {object} params
 * @param {string} params.identifier - Recipient phone or email
 * @param {'phone'|'email'} [params.type='phone'] - Identifier type
 * @param {string} params.code - User-supplied 6-digit code
 * @param {string} [params.purpose='authentication'] - Purpose
 * @returns {Promise<{ success: boolean, reason?: string, message: string, remainingAttempts?: number, otpDoc?: object }>}
 */
async function verifyOtp({
  identifier,
  type = 'phone',
  code,
  purpose = 'authentication'
} = {}) {
  const normId = normalizeIdentifier(identifier, type);
  const cleanedCode = String(code || '').trim();

  if (!normId) {
    return {
      success: false,
      reason: 'INVALID_IDENTIFIER',
      message: type === 'phone' ? 'Phone number is required.' : 'Email address is required.'
    };
  }

  if (!cleanedCode || cleanedCode.length !== 6 || !/^\d{6}$/.test(cleanedCode)) {
    return {
      success: false,
      reason: 'INVALID_FORMAT',
      message: 'Please enter the complete 6-digit verification code.'
    };
  }

  // 1. Retrieve the latest unverified OTP document
  const otpDoc = await Otp.findOne({
    identifier: normId,
    type,
    purpose,
    isVerified: false
  }).sort({ createdAt: -1 });

  if (!otpDoc) {
    // Check if an already verified OTP was recently used (Replay Attack Defense)
    const recentVerified = await Otp.findOne({
      identifier: normId,
      type,
      purpose,
      isVerified: true
    }).sort({ verifiedAt: -1 });

    if (recentVerified && recentVerified.verifiedAt && (Date.now() - new Date(recentVerified.verifiedAt).getTime() < 10 * 60 * 1000)) {
      return {
        success: false,
        reason: 'ALREADY_VERIFIED',
        message: 'This verification code has already been used. Please request a new code.'
      };
    }

    return {
      success: false,
      reason: 'NOT_FOUND',
      message: 'No active verification code found for this account. Please request a new code.'
    };
  }

  // 2. Application-Level Expiration Check (Do not rely on MongoDB TTL latency)
  if (Date.now() > new Date(otpDoc.expiresAt).getTime()) {
    // Delete expired record
    await Otp.findByIdAndDelete(otpDoc._id).catch(() => {});
    return {
      success: false,
      reason: 'EXPIRED',
      message: 'Verification code has expired. Please request a new code.'
    };
  }

  // 3. Attempt Limit Check
  if (otpDoc.attempts >= otpDoc.maxAttempts) {
    return {
      success: false,
      reason: 'MAX_ATTEMPTS_EXCEEDED',
      message: 'Too many incorrect attempts. This verification code has been invalidated. Please request a new code.',
      remainingAttempts: 0
    };
  }

  // 4. Constant-Time Hash Comparison
  const candidateHash = hashOtp(cleanedCode);
  const candidateBuffer = Buffer.from(candidateHash, 'hex');
  const storedBuffer = Buffer.from(otpDoc.codeHash, 'hex');

  const isMatch =
    candidateBuffer.length === storedBuffer.length &&
    crypto.timingSafeEqual(candidateBuffer, storedBuffer);

  // 5. Successful Match: Atomically mark verified with concurrency protection
  if (isMatch) {
    const updated = await Otp.findOneAndUpdate(
      {
        _id: otpDoc._id,
        isVerified: false,
        attempts: { $lt: otpDoc.maxAttempts }
      },
      {
        $set: {
          isVerified: true,
          verifiedAt: new Date()
        }
      },
      { new: true }
    );

    if (!updated) {
      // Race condition: another concurrent verification request already verified or reached max attempts
      return {
        success: false,
        reason: 'CONCURRENCY_CONFLICT',
        message: 'Verification could not be completed. Please request a new code.'
      };
    }

    return {
      success: true,
      message: 'Verification successful.',
      otpDoc: updated
    };
  }

  // 6. Incorrect Code: Atomically increment failed attempts
  const incrementedDoc = await Otp.findByIdAndUpdate(
    otpDoc._id,
    { $inc: { attempts: 1 } },
    { new: true }
  );

  const currentAttempts = incrementedDoc ? incrementedDoc.attempts : otpDoc.attempts + 1;
  const remainingAttempts = Math.max(0, otpDoc.maxAttempts - currentAttempts);

  if (remainingAttempts === 0) {
    return {
      success: false,
      reason: 'MAX_ATTEMPTS_EXCEEDED',
      message: 'Too many incorrect attempts. This verification code has been invalidated. Please request a new code.',
      remainingAttempts: 0
    };
  }

  return {
    success: false,
    reason: 'INCORRECT_CODE',
    message: `Invalid verification code. You have ${remainingAttempts} attempt(s) remaining.`,
    remainingAttempts
  };
}

/**
 * Invalidates and cleans up active unverified OTPs for a given identifier.
 *
 * @param {string} identifier - Recipient phone or email
 * @param {'phone'|'email'} [type='phone'] - Identifier type
 * @param {string} [purpose='authentication'] - Purpose
 * @returns {Promise<{ success: boolean, deletedCount: number }>}
 */
async function invalidateOtp(identifier, type = 'phone', purpose = 'authentication') {
  const normId = normalizeIdentifier(identifier, type);
  if (!normId) {
    return { success: false, deletedCount: 0 };
  }

  const result = await Otp.deleteMany({
    identifier: normId,
    type,
    purpose,
    isVerified: false
  });

  return {
    success: true,
    deletedCount: result.deletedCount || 0
  };
}

function resetHourlyLimitForTests() {
  hourlyRequestWindow.clear();
}

module.exports = {
  generateOtp,
  hashOtp,
  normalizeIdentifier,
  isValidIdentifier,
  enforceResendCooldown,
  enforceHourlyLimit,
  resetHourlyLimitForTests,
  enforceAttemptLimit,
  createOtp,
  verifyOtp,
  invalidateOtp,
  DEFAULT_EXPIRY_MINUTES,
  DEFAULT_COOLDOWN_SECONDS,
  DEFAULT_MAX_ATTEMPTS,
  DEFAULT_HOURLY_LIMIT
};
