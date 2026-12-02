const mongoose = require('mongoose');

/**
 * ==============================================================================
 * JesFi Authentication Architecture — Phase 1: Persistent OTP Model
 * ==============================================================================
 * Persistent, MongoDB-backed OTP storage replacing volatile process memory.
 *
 * Security Invariants:
 * 1. Never stores raw or plaintext OTP codes. Strictly stores cryptographically secure SHA-256 hash.
 * 2. MongoDB TTL index automatically cleans up stale documents in the background.
 * 3. Application-level verification strictly evaluates expiresAt (never relies solely on TTL timing).
 * 4. Tracks failed verification attempts to defend against online brute-force attacks.
 * 5. Records resendAvailableAt to enforce server-side cooldown periods between dispatches.
 * ==============================================================================
 */
const otpSchema = new mongoose.Schema(
  {
    identifier: {
      type: String,
      required: [true, 'Recipient identifier (phone or email) is required.'],
      trim: true,
      lowercase: true,
      index: true
    },
    type: {
      type: String,
      enum: {
        values: ['phone', 'email'],
        message: '{VALUE} is not a valid identifier type.'
      },
      required: [true, 'Identifier type (phone or email) is required.'],
      index: true
    },
    channel: {
      type: String,
      enum: {
        values: ['whatsapp', 'email', 'sms'],
        message: '{VALUE} is not a supported OTP delivery channel.'
      },
      default: 'whatsapp'
    },
    purpose: {
      type: String,
      enum: {
        values: ['authentication', 'password_reset', 'verification'],
        message: '{VALUE} is not a valid OTP purpose.'
      },
      default: 'authentication',
      index: true
    },
    codeHash: {
      type: String,
      required: [true, 'SHA-256 OTP code hash is required.'],
      select: true // Needed for hash comparison during verification
    },
    expiresAt: {
      type: Date,
      required: [true, 'Expiration timestamp is required.']
    },
    resendAvailableAt: {
      type: Date,
      required: [true, 'Resend cooldown timestamp is required.']
    },
    attempts: {
      type: Number,
      default: 0,
      min: 0
    },
    maxAttempts: {
      type: Number,
      default: 5,
      min: 1
    },
    isVerified: {
      type: Boolean,
      default: false,
      index: true
    },
    verifiedAt: {
      type: Date,
      default: null
    },
    metadata: {
      ip: { type: String, default: null },
      userAgent: { type: String, default: null }
    }
  },
  {
    timestamps: true
  }
);

// ------------------------------------------------------------------------------
// MongoDB Indexes
// ------------------------------------------------------------------------------

// Automatic background TTL cleanup after expiresAt has passed
otpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// Compound index for high-performance active OTP retrieval by identifier & type
otpSchema.index({ identifier: 1, type: 1, isVerified: 1 });

// Compound index for cooldown inspection and chronological lookups
otpSchema.index({ identifier: 1, purpose: 1, createdAt: -1 });

// Composite index to facilitate fast active session lookups
otpSchema.index({ identifier: 1, purpose: 1, isVerified: 1, expiresAt: 1 });

module.exports = mongoose.models.Otp || mongoose.model('Otp', otpSchema);
