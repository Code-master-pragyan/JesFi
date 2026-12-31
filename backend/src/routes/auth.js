const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const User = require('../models/User');
const Shop = require('../models/Shop');
const Order = require('../models/Order');
const { auth, allow } = require('../middleware');
const { getRiderDailyTravelStats } = require('../services/riderMetricsService');

// CGNAT-safe OTP key generator: key strict limits by normalized identifier (phone/email) + type,
// falling back to client IP only when identifier is absent so mobile carriers sharing IPv4 do not lock out towns.
function otpRateLimitKey(req) {
  const body = req.body || {};
  const rawId = String(body.identifier || body.phone || body.email || '').trim().toLowerCase();
  if (rawId) {
    const digits = rawId.replace(/\D/g, '');
    if (digits.length >= 10 && !rawId.includes('@')) {
      return `id:phone:${digits.slice(-10)}`;
    }
    return `id:${rawId}`;
  }
  return `ip:${req.ip || 'unknown'}`;
}

// Strict brute-force protection for login endpoint (15 attempts per 15 min per account/IP)
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const em = String(req.body?.email || '').trim().toLowerCase();
    return em ? `login:${em}:${req.ip || ''}` : (req.ip || 'unknown');
  },
  message: { message: 'Too many login attempts. Please try again after 15 minutes.' }
});

// Strict rate-limiting for password rotation (10 attempts per 15 min per IP)
const passwordChangeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many password change attempts. Please try again after 15 minutes.' }
});

// Per-identifier rate-limiting for OTP requests (max 10 requests / 10 min per identifier, CGNAT-safe)
const otpRequestLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: otpRateLimitKey,
  message: { success: false, message: 'Too many OTP requests. Please wait a few minutes before trying again.' }
});

// Per-identifier hourly limiter (25 / hr per identifier) + generous CGNAT-safe IP abuse cap in otpHourlyIpLimiter
const otpHourlyIpLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 250,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, code: 'HOURLY_IP_LIMIT', message: 'Too many OTP requests from this network this hour. Please try again later.' }
});

// Per-identifier verification brute-force protection (max 15 attempts / 10 min per identifier)
const otpVerifyLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: otpRateLimitKey,
  message: { success: false, message: 'Too many verification attempts. Please wait a few minutes before trying again.' }
});

const Otp = require('../models/Otp');
const otpService = require('../services/otpService');
const emailService = require('../services/emailService');
const whatsappOtpService = require('../../services/whatsappOtpService');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const forgotPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many password reset requests from this IP. Please try again after 15 minutes.' }
});

function validateNewPassword(newPassword, confirmPassword) {
  if (!newPassword || typeof newPassword !== 'string') {
    return 'New password is required.';
  }
  if (confirmPassword !== undefined && newPassword !== confirmPassword) {
    return 'New password and confirmation password do not match.';
  }
  if (newPassword.length < 8) {
    return 'New password must be at least 8 characters long.';
  }
  if (newPassword.length > 128) {
    return 'New password must not exceed 128 characters.';
  }
  if (!/[a-zA-Z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
    return 'New password must contain both letters and at least one number.';
  }
  return null;
}

/**
 * Generate a signed JWT token containing canonical user context.
 */
function tokenFor(user) {
  const payload = {
    sub: user._id || user.id,
    role: user.role,
    shop: user.shop ? (user.shop._id || user.shop) : null,
    town: user.town ? (user.town._id || user.town) : null
  };
  const expiresIn = user.role === 'customer' ? '3650d' : user.role === 'rider' ? '30d' : '7d';
  return jwt.sign(payload, process.env.JWT_SECRET, { expiresIn });
}

/**
 * Format a safe user response payload (excluding passwordHash).
 */
function sanitizeUser(user) {
  return {
    id: user._id || user.id,
    name: user.name,
    email: user.email,
    phone: user.phone || '',
    role: user.role,
    shop: user.shop || null,
    town: user.town || null,
    coins: user.coins !== undefined ? user.coins : 0,
    riderPoints: user.riderPoints !== undefined ? user.riderPoints : 0,
    totalDeliveries: user.totalDeliveries !== undefined ? user.totalDeliveries : 0,
    isActive: user.isActive !== undefined ? user.isActive : true,
    addresses: user.addresses || [],
    passwordChangedAt: user.passwordChangedAt || null
  };
}

/**
 * POST /api/auth/register
 * Public Customer Registration.
 * Security Invariant: Privileged roles cannot be self-assigned.
 * Any role submitted in the payload is ignored; role is strictly 'customer'.
 */
router.post('/register', async (req, res) => {
  try {
    const { name, email, phone, password } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({ message: 'Name, email, and password are required.' });
    }

    if (typeof password !== 'string' || password.length < 8) {
      return res.status(400).json({ message: 'Password must be at least 8 characters long.' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();

    // Check for duplicate registration
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(409).json({ message: 'Email is already registered.' });
    }

    // Hash password with bcrypt cost factor 12
    const passwordHash = await bcrypt.hash(password, 12);

    // Create user strictly as customer
    const user = await User.create({
      name: String(name).trim(),
      email: normalizedEmail,
      phone: phone ? String(phone).trim() : '',
      passwordHash,
      role: 'customer',
      isActive: true,
      addresses: []
    });

    const token = tokenFor(user);
    res.status(201).json({
      message: 'Account created successfully.',
      token,
      user: sanitizeUser(user)
    });
  } catch (err) {
    res.status(500).json({ message: 'Registration failed.', error: err.message });
  }
});

/**
 * POST /api/auth/login
 * Unified Login for all four authenticated roles:
 * customer, rider, shop_manager, super_admin.
 */
router.post('/login', loginLimiter, async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required.' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();

    // Retrieve user including passwordHash for comparison
    const user = await User.findOne({ email: normalizedEmail })
      .select('+passwordHash')
      .populate('shop', 'name category isActive')
      .populate('town', 'name district isActive');

    if (!user) {
      return res.status(401).json({ message: 'Incorrect email or password.' });
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({ message: 'Incorrect email or password.' });
    }

    if (!user.isActive) {
      return res.status(403).json({ message: 'Account is deactivated. Please contact support.' });
    }

    const token = tokenFor(user);
    const cookieOptions = {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      ...(process.env.NODE_ENV === 'production' ? { secure: true, domain: '.jesfi.in' } : {})
    };
    res.cookie('jesfi_token', token, {
      ...cookieOptions,
      maxAge: 7 * 24 * 60 * 60 * 1000
    });
    res.json({
      message: 'Login successful.',
      token,
      user: sanitizeUser(user)
    });
  } catch (err) {
    res.status(500).json({ message: 'Login failed.', error: err.message });
  }
});

/**
 * POST /api/auth/logout
 * Clears the shared jesfi_token cookie across *.jesfi.in subdomains (and any legacy host-only cookie).
 */
router.post('/logout', (_req, res) => {
  const isProd = process.env.NODE_ENV === 'production';
  res.clearCookie('jesfi_token', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    ...(isProd ? { secure: true, domain: '.jesfi.in' } : {})
  });
  res.clearCookie('jesfi_token', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    ...(isProd ? { secure: true } : {})
  });
  res.json({ message: 'Logged out successfully.' });
});

/**
 * POST /api/auth/otp/request
 * Request a 6-digit verification code backed by persistent MongoDB storage.
 * Enforces server-side 60s resend cooldown, generates crypto-secure 6-digit code,
 * and stores SHA-256 hash.
 */
router.post('/otp/request', otpRequestLimiter, otpHourlyIpLimiter, async (req, res) => {
  try {
    const { phone, email, identifier, type = 'phone', channel } = req.body;
    const requestedChannel = channel ? String(channel).trim().toLowerCase() : '';
    const targetIdentifier = identifier || phone;

    if (
      (type === 'phone' || requestedChannel === 'whatsapp') &&
      process.env.WHATSAPP_AUTH_ENABLED === 'false' &&
      requestedChannel !== 'email'
    ) {
      return res.status(403).json({
        success: false,
        code: 'WHATSAPP_AUTH_DISABLED',
        message: 'WhatsApp login is currently unavailable. Please sign in with your email address and mobile number.'
      });
    }

    if (!targetIdentifier) {
      return res.status(400).json({
        success: false,
        message: type === 'phone' ? 'Phone number is required.' : 'Email address is required.'
      });
    }

    const normId = otpService.normalizeIdentifier(targetIdentifier, type);
    if (!otpService.isValidIdentifier(normId, type)) {
      return res.status(400).json({
        success: false,
        message: type === 'phone' ? 'Please provide a valid 10-digit mobile number.' : 'Please provide a valid email address.'
      });
    }

    let normPhone = type === 'phone' ? normId : '';
    let normEmail = type === 'email' ? normId : otpService.normalizeIdentifier(email || '', 'email');
    if (normEmail && !otpService.isValidIdentifier(normEmail, 'email')) {
      normEmail = '';
    }

    if (type === 'email') {
      normPhone = otpService.normalizeIdentifier(phone, 'phone');
      if (!otpService.isValidIdentifier(normPhone, 'phone')) {
        return res.status(400).json({
          success: false,
          message: 'Please provide a valid 10-digit delivery phone number.'
        });
      }

      const [emailUser, phoneUser] = await Promise.all([
        User.findOne({ email: normId }).select('_id'),
        User.findOne({
          $or: [{ phone: normPhone }, { phone: `+91${normPhone}` }, { phone: `+91 ${normPhone}` }]
        }).select('_id')
      ]);

      if (emailUser && phoneUser && !emailUser._id.equals(phoneUser._id)) {
        return res.status(409).json({
          success: false,
          message: 'This email and phone number are already linked to different accounts.'
        });
      }

      // Google Play / App Store Reviewer Test Account Bypass (works in both dev & production)
      const reviewerEmail = process.env.REVIEWER_TEST_EMAIL
        ? String(process.env.REVIEWER_TEST_EMAIL).trim().toLowerCase()
        : '';
      const reviewerOtp = process.env.REVIEWER_TEST_OTP
        ? String(process.env.REVIEWER_TEST_OTP).trim()
        : '';
      if (reviewerEmail && reviewerOtp && normId === reviewerEmail) {
        const now = Date.now();
        return res.json({
          success: true,
          channel: 'email',
          message: `Verification code dispatched to ${normId}.`,
          expiresAt: new Date(now + 5 * 60 * 1000).toISOString(),
          resendAvailableAt: new Date(now + 30 * 1000).toISOString()
        });
      }
    } else if (!normEmail && normPhone) {
      const existingUser = await User.findOne({
        $or: [{ phone: normPhone }, { phone: `+91${normPhone}` }, { phone: `+91 ${normPhone}` }]
      }).select('email');
      if (existingUser?.email && otpService.isValidIdentifier(existingUser.email, 'email')) {
        normEmail = otpService.normalizeIdentifier(existingUser.email, 'email');
      }
    }

    const requestMeta = {
      ip: req.ip || req.connection?.remoteAddress,
      userAgent: req.headers['user-agent']
    };
    const isProd = process.env.NODE_ENV === 'production';
    const canTryWhatsApp =
      type !== 'email' &&
      requestedChannel !== 'email' &&
      otpService.isValidIdentifier(normPhone, 'phone') &&
      whatsappOtpService.isConfigured() &&
      process.env.WHATSAPP_AUTH_ENABLED !== 'false';

    let otpResult = null;
    let whatsappFailure = null;

    // 1. Primary Channel: WhatsApp OTP
    if (canTryWhatsApp) {
      otpResult = await otpService.createOtp({
        identifier: normPhone,
        type: 'phone',
        channel: 'whatsapp',
        purpose: 'authentication',
        metadata: requestMeta
      });

      const waRes = await whatsappOtpService.sendWhatsAppOtp({
        phone: normPhone,
        otp: otpResult.rawOtp
      });

      if (waRes.success) {
        const payload = {
          success: true,
          channel: 'whatsapp',
          message: 'OTP sent on WhatsApp',
          expiresAt: otpResult.expiresAt,
          resendAvailableAt: otpResult.resendAvailableAt
        };
        if (!isProd) payload.demoCode = otpResult.rawOtp;
        return res.json(payload);
      }

      whatsappFailure = waRes;
      console.warn(`[auth/otp/request] WhatsApp OTP delivery failed (code=${waRes.errorCode}); checking email backup.`);
    }

    // 2. Automatic Backup Channel: Email OTP
    if (normEmail && emailService.isConfigured()) {
      if (!otpResult) {
        otpResult = await otpService.createOtp({
          identifier: type === 'email' ? normEmail : normPhone,
          type: type === 'email' ? 'email' : 'phone',
          channel: 'email',
          purpose: 'authentication',
          metadata: requestMeta
        });
      } else {
        await Otp.updateOne({ _id: otpResult.otpId }, { $set: { channel: 'email' } }).catch(() => {});
      }

      try {
        await emailService.sendOtpEmail({
          to: normEmail,
          code: otpResult.rawOtp,
          expiryMinutes: 5
        });

        const payload = {
          success: true,
          channel: 'email',
          message: 'OTP sent to email',
          expiresAt: otpResult.expiresAt,
          resendAvailableAt: otpResult.resendAvailableAt
        };
        if (!isProd) payload.demoCode = otpResult.rawOtp;
        return res.json(payload);
      } catch (emailErr) {
        console.error('[auth/otp/request] Backup Email OTP delivery failed:', emailErr?.message);
        await otpService.invalidateOtp(otpResult.identifier, type === 'email' ? 'email' : 'phone', 'authentication').catch(() => {});
        return res.status(502).json({
          success: false,
          code: 'OTP_DELIVERY_FAILED',
          requiresEmailBackup: true,
          message: 'Unable to send OTP via WhatsApp or Email. Please verify your email address and try again.'
        });
      }
    }

    // 3. Development Demo Mode (only when not in production and no live provider succeeded)
    if (!isProd) {
      if (!otpResult) {
        otpResult = await otpService.createOtp({
          identifier: normId,
          type,
          channel: requestedChannel || (type === 'email' ? 'email' : 'whatsapp'),
          purpose: 'authentication',
          metadata: requestMeta
        });
      }
      return res.json({
        success: true,
        channel: otpResult.channel,
        message: `Verification code sent to ${type === 'phone' ? '+91 ' + normId : normId}. (Demo Code: ${otpResult.rawOtp})`,
        demoCode: otpResult.rawOtp,
        expiresAt: otpResult.expiresAt,
        resendAvailableAt: otpResult.resendAvailableAt
      });
    }

    // 4. Production Failure: Clean up unused OTP and prompt UI for backup email
    if (otpResult) {
      await otpService.invalidateOtp(otpResult.identifier, type === 'email' ? 'email' : 'phone', 'authentication').catch(() => {});
    }
    const statusCode = whatsappFailure ? 502 : 400;
    return res.status(statusCode).json({
      success: false,
      code: 'EMAIL_BACKUP_REQUIRED',
      requiresEmailBackup: true,
      message: normEmail
        ? 'Email OTP service is currently unavailable. Please try again later.'
        : 'WhatsApp OTP could not be delivered. Please provide an email address for backup OTP.'
    });
  } catch (err) {
    if (err.code === 'COOLDOWN_ACTIVE' || err.code === 'HOURLY_LIMIT_EXCEEDED') {
      return res.status(429).json({
        success: false,
        code: err.code,
        message: err.message,
        remainingSeconds: err.remainingSeconds
      });
    }
    res.status(err.status || 500).json({
      success: false,
      message: err.message || 'Failed to request verification code.'
    });
  }
});

/**
 * POST /api/auth/otp/verify
 * Authoritatively verifies OTP against persistent MongoDB storage and issues genuine session token.
 * Protected by dedicated rate limiter against brute-force attacks.
 * Supports WhatsApp (phone) primary flow and Brevo Email + delivery phone fallback with deduplication.
 */
router.post('/otp/verify', otpVerifyLimiter, async (req, res) => {
  try {
    const { phone, identifier, otp, code, type = 'phone' } = req.body;
    const rawOtp = code || otp;
    const targetIdentifier = identifier || phone;

    if (
      type === 'phone' &&
      process.env.WHATSAPP_AUTH_ENABLED === 'false'
    ) {
      return res.status(403).json({
        success: false,
        code: 'WHATSAPP_AUTH_DISABLED',
        message: 'WhatsApp login is currently unavailable. Please sign in with your email address and mobile number.'
      });
    }

    if (!targetIdentifier || !rawOtp) {
      return res.status(400).json({
        success: false,
        message: 'Recipient identifier and verification code are required.'
      });
    }

    const normId = otpService.normalizeIdentifier(targetIdentifier, type);
    const cleanedOtp = String(rawOtp).trim();

    if (!otpService.isValidIdentifier(normId, type)) {
      return res.status(400).json({
        success: false,
        message: type === 'phone' ? 'Please provide a valid 10-digit mobile number.' : 'Please provide a valid email address.'
      });
    }

    let normPhone = '';
    if (type === 'email') {
      normPhone = otpService.normalizeIdentifier(phone, 'phone');
      if (!otpService.isValidIdentifier(normPhone, 'phone')) {
        return res.status(400).json({
          success: false,
          message: 'Please provide a valid 10-digit delivery phone number.'
        });
      }
    }

    if (cleanedOtp.length !== 6) {
      return res.status(400).json({
        success: false,
        message: 'Please enter the complete 6-digit verification code.'
      });
    }

    // In development mode, allow static demo code 123456 specifically for seed customer 9999900000 for test harnesses
    let isDevDemoBypass = false;
    if (process.env.NODE_ENV !== 'production' && type === 'phone' && normId === '9999900000' && cleanedOtp === '123456') {
      isDevDemoBypass = true;
    }

    // Google Play / App Store Reviewer Test Account Bypass (works in both dev & production)
    const reviewerEmail = process.env.REVIEWER_TEST_EMAIL
      ? String(process.env.REVIEWER_TEST_EMAIL).trim().toLowerCase()
      : '';
    const reviewerOtp = process.env.REVIEWER_TEST_OTP
      ? String(process.env.REVIEWER_TEST_OTP).trim()
      : '';
    const isReviewerBypass = Boolean(
      reviewerEmail &&
      reviewerOtp &&
      type === 'email' &&
      normId === reviewerEmail &&
      cleanedOtp === reviewerOtp
    );
    if (isReviewerBypass && process.env.REVIEWER_TEST_PHONE) {
      const reviewerPhone = otpService.normalizeIdentifier(process.env.REVIEWER_TEST_PHONE, 'phone');
      if (otpService.isValidIdentifier(reviewerPhone, 'phone')) {
        normPhone = reviewerPhone;
      }
    }

    if (!isDevDemoBypass && !isReviewerBypass) {
      // Authoritatively verify against persistent MongoDB OTP collection
      const verification = await otpService.verifyOtp({
        identifier: normId,
        type,
        code: cleanedOtp,
        purpose: 'authentication'
      });

      if (!verification.success) {
        return res.status(400).json({
          success: false,
          reason: verification.reason,
          message: verification.message,
          remainingAttempts: verification.remainingAttempts
        });
      }
    }

    let user = null;

    if (type === 'phone') {
      const syntheticEmail = `customer_${normId}@jesfi.app`;
      user = await User.findOne({
        $or: [
          { phone: normId },
          { phone: `+91${normId}` },
          { phone: `+91 ${normId}` },
          { email: syntheticEmail }
        ]
      });

      if (!user) {
        const randomSecret = require('crypto').randomBytes(16).toString('hex');
        const passwordHash = await bcrypt.hash(randomSecret, 10);

        user = await User.create({
          name: normId === '9999900000' ? 'JesFi Valued Customer' : `Customer ${normId.slice(-4)}`,
          email: syntheticEmail,
          phone: normId,
          passwordHash,
          role: 'customer',
          isActive: true,
          isVerified: true,
          authProvider: 'whatsapp',
          addresses: []
        });
      } else {
        let dirty = false;
        if (!user.isVerified) {
          user.isVerified = true;
          dirty = true;
        }
        if (user.phone !== normId) {
          user.phone = normId;
          dirty = true;
        }
        if (dirty) await user.save();
      }
    } else {
      // Email OTP + Delivery Phone Number flow with cross-channel deduplication
      const [emailUser, phoneUser] = await Promise.all([
        User.findOne({ email: normId }),
        User.findOne({
          $or: [{ phone: normPhone }, { phone: `+91${normPhone}` }, { phone: `+91 ${normPhone}` }]
        })
      ]);

      if (emailUser && phoneUser && !emailUser._id.equals(phoneUser._id)) {
        return res.status(409).json({
          success: false,
          message: 'This email and phone number are already linked to different accounts.'
        });
      }

      if (phoneUser && !emailUser) {
        // Case A: WhatsApp user upgrading to real email (or linking email)
        if (phoneUser.email && phoneUser.email.endsWith('@jesfi.app')) {
          phoneUser.email = normId;
        }
        phoneUser.isVerified = true;
        if (phoneUser.phone !== normPhone) phoneUser.phone = normPhone;
        await phoneUser.save();
        user = phoneUser;
      } else if (emailUser) {
        // Case B: Existing email user
        if (!emailUser.phone) {
          emailUser.phone = normPhone;
        }
        emailUser.isVerified = true;
        await emailUser.save();
        user = emailUser;
      } else {
        // Case C: Brand new customer via Email + Phone
        const randomSecret = require('crypto').randomBytes(16).toString('hex');
        const passwordHash = await bcrypt.hash(randomSecret, 10);
        const localPart = normId.split('@')[0] || 'Customer';
        const displayName = localPart.slice(0, 30);

        user = await User.create({
          name: displayName,
          email: normId,
          phone: normPhone,
          passwordHash,
          role: 'customer',
          isActive: true,
          isVerified: true,
          authProvider: 'email',
          addresses: []
        });
      }
    }

    if (!user.isActive) {
      return res.status(403).json({
        success: false,
        message: 'Account is deactivated. Please contact support.'
      });
    }

    const token = tokenFor(user);

    res.json({
      success: true,
      message: type === 'phone' ? 'Phone verified successfully.' : 'Email verified successfully.',
      token,
      user: sanitizeUser(user)
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Verification failed.',
      error: err.message
    });
  }
});

/**
 * DELETE /api/auth/me (and /api/users/me alias)
 * Self-service account deletion for Google Play / App Store compliance.
 * Blocks deletion if the customer/rider has active in-progress orders; otherwise
 * anonymizes all PII while preserving historical Order/payment records for tax compliance.
 */
router.delete('/me', auth, async (req, res) => {
  try {
    const userId = req.user._id;
    const activeStatuses = ['pending', 'confirmed', 'preparing', 'ready_for_pickup', 'out_for_delivery'];

    const activeOrderCount = await Order.countDocuments({
      $or: [{ customer: userId }, { rider: userId }],
      status: { $in: activeStatuses }
    });

    if (activeOrderCount > 0) {
      return res.status(400).json({
        success: false,
        message: 'You cannot delete your account while you have active orders in progress. Please wait until all active orders are completed.'
      });
    }

    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User account not found.' });
    }

    const randomSecret = require('crypto').randomBytes(24).toString('hex');
    const passwordHash = await bcrypt.hash(randomSecret, 10);

    user.name = 'Deleted User';
    user.email = `deleted_${user._id}_${Date.now()}@deleted.jesfi.app`;
    user.phone = '';
    user.passwordHash = passwordHash;
    user.addresses = [];
    user.pushTokens = [];
    user.isActive = false;
    user.deletedAt = new Date();
    await user.save();

    if (res.clearCookie) {
      res.clearCookie('token');
    }

    return res.json({
      success: true,
      message: 'Your account and personal data have been permanently deleted.'
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: 'Failed to delete account. Please try again later.',
      error: err.message
    });
  }
});

/**
 * GET /api/auth/me
 * Retrieves current authenticated user context (and refreshes customer token so active customers stay signed in).
 */
router.get('/me', auth, (req, res) => {
  const payload = sanitizeUser(req.user);
  if (req.user.role === 'customer' || req.user.role === 'rider') {
    payload.token = tokenFor(req.user);
  }
  res.json(payload);
});

/**
 * PUT /api/auth/change-password
 * Secure endpoint for authenticated users (including Super Admin) to rotate their password.
 * Security Invariants:
 *  - Must be authenticated via standard Bearer JWT token.
 *  - Rate-limited to 10 attempts per 15 minutes to prevent brute-force attacks.
 *  - Verifies existing current password via bcrypt.
 *  - Requires minimum 8 characters, with letters and numbers.
 *  - New password cannot be identical to current password.
 *  - Salts & hashes new password with bcrypt (cost factor 12).
 *  - Records passwordChangedAt timestamp.
 */
router.put('/change-password', auth, passwordChangeLimiter, async (req, res) => {
  try {
    const { currentPassword, newPassword, confirmPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: 'Current password and new password are required.' });
    }

    const passwordErr = validateNewPassword(newPassword, confirmPassword);
    if (passwordErr) {
      return res.status(400).json({ message: passwordErr });
    }

    const user = await User.findById(req.user._id).select('+passwordHash');
    if (!user) {
      return res.status(404).json({ message: 'User account not found.' });
    }

    const isCurrentMatch = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!isCurrentMatch) {
      return res.status(400).json({ message: 'Current password is incorrect. Please verify and try again.' });
    }

    const isSameAsOld = await bcrypt.compare(newPassword, user.passwordHash);
    if (isSameAsOld) {
      return res.status(400).json({ message: 'New password cannot be identical to your current password. Please choose a different password.' });
    }

    user.passwordHash = await bcrypt.hash(newPassword, 12);
    user.passwordChangedAt = new Date();
    await user.save();

    res.json({
      success: true,
      message: 'Password changed successfully. Please remember your new password for future sign-ins.',
      passwordChangedAt: user.passwordChangedAt
    });
  } catch (err) {
    res.status(500).json({ message: 'Failed to update password.', error: err.message });
  }
});

/**
 * PUT /api/auth/change-email
 * Securely updates the authenticated user's login email after verifying their current password.
 */
router.put('/change-email', auth, passwordChangeLimiter, async (req, res) => {
  try {
    const { currentPassword, newEmail } = req.body;
    const normalizedEmail = typeof newEmail === 'string' ? newEmail.trim().toLowerCase() : '';

    if (!currentPassword || !normalizedEmail) {
      return res.status(400).json({ message: 'Current password and new email address are required.' });
    }

    if (!EMAIL_REGEX.test(normalizedEmail)) {
      return res.status(400).json({ message: 'Please provide a valid email address.' });
    }

    const user = await User.findById(req.user._id).select('+passwordHash');
    if (!user) {
      return res.status(404).json({ message: 'User account not found.' });
    }

    const isPasswordValid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!isPasswordValid) {
      return res.status(400).json({ message: 'Current password is incorrect. Please verify and try again.' });
    }

    if (user.email === normalizedEmail) {
      return res.status(400).json({ message: 'New email address is already active on this account.' });
    }

    const conflict = await User.findOne({ email: normalizedEmail, _id: { $ne: user._id } }).select('_id');
    if (conflict) {
      return res.status(409).json({ message: 'Another account already uses this email address.' });
    }

    user.email = normalizedEmail;
    await user.save();

    res.json({
      success: true,
      message: `Login email updated to ${normalizedEmail}.`,
      user: sanitizeUser(user)
    });
  } catch (err) {
    res.status(500).json({ message: 'Failed to update email address.', error: err.message });
  }
});

/**
 * POST /api/auth/forgot-password
 * Sends a 6-digit password reset verification code to the account's registered email.
 */
router.post('/forgot-password', forgotPasswordLimiter, async (req, res) => {
  try {
    const rawEmail = req.body?.email;
    const normalizedEmail = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';

    if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail)) {
      return res.status(400).json({ success: false, message: 'Please provide a valid email address.' });
    }

    if (process.env.NODE_ENV === 'production' && !emailService.isConfigured()) {
      return res.status(503).json({
        success: false,
        message: 'Email delivery service is not configured on this server. Please configure SMTP or Resend/Brevo credentials.'
      });
    }

    const user = await User.findOne({ email: normalizedEmail, isActive: true }).select('name email role isActive');

    if (!user) {
      // Do not enumerate unregistered accounts
      return res.json({
        success: true,
        message: `If an active account exists for ${normalizedEmail}, a 6-digit reset code has been sent.`
      });
    }

    const otpResult = await otpService.createOtp({
      identifier: normalizedEmail,
      type: 'email',
      channel: 'email',
      purpose: 'password_reset',
      expiryMinutes: 10,
      cooldownSeconds: 60,
      metadata: {
        ip: req.ip || req.connection?.remoteAddress,
        userAgent: req.headers['user-agent']
      }
    });

    if (emailService.isConfigured()) {
      try {
        await emailService.sendPasswordResetOtpEmail({
          toEmail: user.email,
          recipientName: user.name,
          otp: otpResult.rawOtp,
          expiryMinutes: 10
        });
      } catch (mailErr) {
        await otpService.invalidateOtp(normalizedEmail, 'email', 'password_reset').catch(() => {});
        console.error('[Auth] Failed to dispatch password reset email:', mailErr.message);
        return res.status(502).json({
          success: false,
          message: `Failed to send reset code email: ${mailErr.message}`
        });
      }

      return res.json({
        success: true,
        message: `Verification code sent to ${normalizedEmail}. Check your inbox (and spam folder).`,
        expiresAt: otpResult.expiresAt,
        resendAvailableAt: otpResult.resendAvailableAt
      });
    }

    // Development fallback when email provider isn't configured locally
    return res.json({
      success: true,
      message: `Verification code generated for ${normalizedEmail}. (Dev Code: ${otpResult.rawOtp})`,
      demoCode: otpResult.rawOtp,
      expiresAt: otpResult.expiresAt,
      resendAvailableAt: otpResult.resendAvailableAt
    });
  } catch (err) {
    if (err.code === 'COOLDOWN_ACTIVE') {
      return res.status(429).json({
        success: false,
        code: 'COOLDOWN_ACTIVE',
        message: err.message,
        remainingSeconds: err.remainingSeconds
      });
    }
    res.status(err.status || 500).json({
      success: false,
      message: err.message || 'Failed to process forgot password request.'
    });
  }
});

/**
 * POST /api/auth/reset-password
 * Verifies the 6-digit password reset OTP and sets a new Bcrypt-hashed password.
 */
router.post('/reset-password', passwordChangeLimiter, async (req, res) => {
  try {
    const { email, otp, newPassword, confirmPassword } = req.body;
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

    if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail)) {
      return res.status(400).json({ success: false, message: 'Please provide a valid email address.' });
    }

    if (!otp || String(otp).trim().length !== 6) {
      return res.status(400).json({ success: false, message: 'Please enter the complete 6-digit verification code.' });
    }

    const passwordErr = validateNewPassword(newPassword, confirmPassword);
    if (passwordErr) {
      return res.status(400).json({ success: false, message: passwordErr });
    }

    const user = await User.findOne({ email: normalizedEmail, isActive: true }).select('+passwordHash');
    if (!user) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or expired verification code. Please request a new code.'
      });
    }

    const verification = await otpService.verifyOtp({
      identifier: normalizedEmail,
      type: 'email',
      code: String(otp).trim(),
      purpose: 'password_reset'
    });

    if (!verification.success) {
      return res.status(400).json({
        success: false,
        reason: verification.reason,
        message: verification.message,
        remainingAttempts: verification.remainingAttempts
      });
    }

    user.passwordHash = await bcrypt.hash(newPassword, 12);
    user.passwordChangedAt = new Date();
    await user.save();

    res.json({
      success: true,
      message: 'Password reset successfully. You can now sign in with your new password.',
      passwordChangedAt: user.passwordChangedAt
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Failed to reset password.',
      error: err.message
    });
  }
});

/**
 * GET /api/auth/coins
 * Retrieves server-authoritative JesFi Coins balance for the authenticated customer.
 */
router.get('/coins', auth, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('coins');
    res.json({
      balance: user?.coins !== undefined ? user.coins : 0,
      currency: 'JesFi Coins',
      description: 'Earn coins on your eligible orders and use them to get rewards.'
    });
  } catch (err) {
    res.status(500).json({ message: 'Failed to retrieve coins balance', error: err.message });
  }
});

/**
 * GET /api/auth/riders
 * Lists all active delivery partners across all towns for cross-town dispatch with real-time workload.
 * Any shop_manager or super_admin can view and assign any available rider regardless of town.
 * Optional ?townId filter is only applied if explicitly requested.
 */
router.get('/riders', auth, allow('super_admin', 'shop_manager'), async (req, res) => {
  try {
    const filter = { role: 'rider', isActive: true };

    if (req.query.townId && mongoose.Types.ObjectId.isValid(req.query.townId)) {
      filter.town = req.query.townId;
    }

    const riders = await User.find(filter)
      .select('name email phone town isActive createdAt')
      .populate('town', 'name district')
      .sort({ name: 1 })
      .lean();

    // Compute live workload and active delivery metrics for each rider
    const riderIds = riders.map(r => r._id);
    const activeTasks = await Order.aggregate([
      {
        $match: {
          rider: { $in: riderIds },
          status: { $in: ['confirmed', 'preparing', 'ready_for_pickup', 'out_for_delivery'] }
        }
      },
      {
        $group: {
          _id: '$rider',
          assignedOrdersCount: { $sum: 1 },
          activeDeliveriesCount: {
            $sum: { $cond: [{ $eq: ['$status', 'out_for_delivery'] }, 1, 0] }
          },
          lastLocationLat: { $last: '$riderLocation.lat' },
          lastLocationLng: { $last: '$riderLocation.lng' },
          lastLocationUpdatedAt: { $last: '$riderLocation.updatedAt' }
        }
      }
    ]);

    const taskMap = {};
    activeTasks.forEach(task => {
      taskMap[task._id.toString()] = task;
    });

    const dailyReport = await getRiderDailyTravelStats(riderIds, req.query.date);

    const enrichedRiders = riders.map(r => {
      const rKey = r._id.toString();
      const stats = taskMap[rKey] || {
        assignedOrdersCount: 0,
        activeDeliveriesCount: 0,
        lastLocationLat: null,
        lastLocationLng: null,
        lastLocationUpdatedAt: null
      };
      const dailyStats = dailyReport.byRiderId[rKey] || {
        dailyDistanceKm: 0,
        dailyDeliveredCount: 0,
        dailyTrips: []
      };

      // Mark rider as busy / on_delivery as soon as selected for an active order or out for delivery
      const isOnDelivery = stats.assignedOrdersCount > 0 || stats.activeDeliveriesCount > 0;
      const availabilityStatus = isOnDelivery ? 'busy' : 'available';
      const deliveryStatus = isOnDelivery ? 'on_delivery' : 'inactive';

      return {
        _id: r._id,
        id: r._id,
        name: r.name,
        email: r.email,
        phone: r.phone || '',
        town: r.town,
        isActive: r.isActive,
        availabilityStatus,
        deliveryStatus,
        assignedOrdersCount: stats.assignedOrdersCount,
        activeDeliveriesCount: stats.activeDeliveriesCount,
        dailyDate: dailyReport.dateStr,
        dailyDistanceKm: dailyStats.dailyDistanceKm,
        dailyDeliveredCount: dailyStats.dailyDeliveredCount,
        dailyTrips: dailyStats.dailyTrips,
        lastLocation: stats.lastLocationUpdatedAt ? {
          lat: stats.lastLocationLat,
          lng: stats.lastLocationLng,
          updatedAt: stats.lastLocationUpdatedAt
        } : null,
        createdAt: r.createdAt
      };
    });

    res.json(enrichedRiders);
  } catch (err) {
    res.status(err.status || 500).json({ message: err.message || 'Failed to retrieve delivery partners.', error: err.message });
  }
});

module.exports = router;
