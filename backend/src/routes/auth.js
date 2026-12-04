const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const User = require('../models/User');
const Shop = require('../models/Shop');
const Order = require('../models/Order');
const { auth, allow } = require('../middleware');

// Strict brute-force protection for login endpoint (15 attempts per 15 min per IP)
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many login attempts from this IP. Please try again after 15 minutes.' }
});

// Strict rate-limiting for password rotation (10 attempts per 15 min per IP)
const passwordChangeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many password change attempts. Please try again after 15 minutes.' }
});

// Strict rate-limiting for SMS OTP requests (max 10 requests per 10 min per IP)
const otpRequestLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many OTP requests from this IP. Please wait a few minutes before trying again.' }
});

// Strict rate-limiting for OTP verification to defend against brute-force attacks (15 attempts per 10 min per IP)
const otpVerifyLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many verification attempts from this IP. Please wait a few minutes before trying again.' }
});

const otpService = require('../services/otpService');
const emailService = require('../services/emailService');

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
  return jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '7d' });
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
router.post('/otp/request', otpRequestLimiter, async (req, res) => {
  try {
    const { phone, identifier, type = 'phone', channel = 'whatsapp' } = req.body;
    const targetIdentifier = identifier || phone;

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

    // Create persistent, hashed OTP in MongoDB with 60s cooldown enforcement
    const otpResult = await otpService.createOtp({
      identifier: normId,
      type,
      channel,
      purpose: 'authentication',
      metadata: {
        ip: req.ip || req.connection?.remoteAddress,
        userAgent: req.headers['user-agent']
      }
    });

    // In production, dispatch via delivery provider (Phase 2); never expose raw code
    if (process.env.NODE_ENV === 'production') {
      return res.json({
        success: true,
        message: type === 'phone' ? `Verification code dispatched to +91 ${normId}.` : `Verification code dispatched to ${normId}.`,
        expiresAt: otpResult.expiresAt,
        resendAvailableAt: otpResult.resendAvailableAt
      });
    }

    // In development & testing environments, return code in response for rapid testing
    res.json({
      success: true,
      message: `Verification code sent to ${type === 'phone' ? '+91 ' + normId : normId}. (Demo Code: ${otpResult.rawOtp})`,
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
      message: err.message || 'Failed to request verification code.'
    });
  }
});

/**
 * POST /api/auth/otp/verify
 * Authoritatively verifies OTP against persistent MongoDB storage and issues genuine session token.
 * Protected by dedicated rate limiter against brute-force attacks.
 * Creates customer account automatically if not previously registered.
 */
router.post('/otp/verify', otpVerifyLimiter, async (req, res) => {
  try {
    const { phone, identifier, otp, type = 'phone' } = req.body;
    const targetIdentifier = identifier || phone;

    if (!targetIdentifier || !otp) {
      return res.status(400).json({
        success: false,
        message: 'Recipient identifier and verification code are required.'
      });
    }

    const normId = otpService.normalizeIdentifier(targetIdentifier, type);
    const cleanedOtp = String(otp).trim();

    if (!otpService.isValidIdentifier(normId, type)) {
      return res.status(400).json({
        success: false,
        message: type === 'phone' ? 'Please provide a valid 10-digit mobile number.' : 'Please provide a valid email address.'
      });
    }

    if (cleanedOtp.length !== 6) {
      return res.status(400).json({
        success: false,
        message: 'Please enter the complete 6-digit verification code.'
      });
    }

    // In development mode, allow static demo code 123456 specifically for seed customer 9999900000 for test harnesses
    let isDevDemoBypass = false;
    if (process.env.NODE_ENV !== 'production' && normId === '9999900000' && cleanedOtp === '123456') {
      isDevDemoBypass = true;
    }

    if (!isDevDemoBypass) {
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

    // Find existing customer by phone or default synthetic email pattern
    const syntheticEmail = `customer_${normId}@jesfi.app`;
    let user = await User.findOne({
      $or: [
        { phone: normId },
        { phone: `+91${normId}` },
        { phone: `+91 ${normId}` },
        { email: syntheticEmail }
      ]
    });

    if (!user) {
      // Auto-provision new customer with secure random passwordHash
      const randomSecret = require('crypto').randomBytes(16).toString('hex');
      const passwordHash = await bcrypt.hash(randomSecret, 10);

      user = await User.create({
        name: normId === '9999900000' ? 'JesFi Valued Customer' : `Customer ${normId.slice(-4)}`,
        email: syntheticEmail,
        phone: normId,
        passwordHash,
        role: 'customer',
        isActive: true,
        addresses: []
      });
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
      message: 'Phone verified successfully.',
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
 * GET /api/auth/me
 * Retrieves current authenticated user context.
 */
router.get('/me', auth, (req, res) => {
  res.json(sanitizeUser(req.user));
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
 * Lists delivery partners in a town for dispatch with real-time active delivery workload.
 * Security Invariant: Shop Manager is strictly constrained to their assigned shop's town.
 * Any client-supplied townId query parameter is ignored for shop_manager.
 * Super Admin may optionally supply ?townId to filter by town.
 */
router.get('/riders', auth, allow('super_admin', 'shop_manager'), async (req, res) => {
  try {
    const filter = { role: 'rider', isActive: true };

    if (req.user.role === 'shop_manager') {
      // Security Invariant: Force town scoping directly from authenticated manager's town/shop
      let townId = req.user.town ? (req.user.town._id || req.user.town) : null;

      if (!townId) {
        const managerShop = req.user.shop;
        if (managerShop && managerShop.town) {
          townId = managerShop.town._id || managerShop.town;
        } else if (managerShop) {
          const dbShop = await Shop.findById(managerShop._id || managerShop).select('town');
          townId = dbShop ? dbShop.town : null;
        }
      }

      if (!townId) {
        const Town = require('../models/Town');
        const townDoc = await Town.findOne({ manager: req.user._id });
        townId = townDoc ? townDoc._id : null;
      }

      if (!townId) {
        return res.status(403).json({
          success: false,
          message: 'Access denied: Location Manager is not associated with an active town.'
        });
      }

      filter.town = townId;
    } else if (req.user.role === 'super_admin') {
      // Super Admin is authorized to filter by townId if provided
      if (req.query.townId) {
        filter.town = req.query.townId;
      }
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
          status: { $in: ['ready_for_pickup', 'out_for_delivery'] }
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

    const enrichedRiders = riders.map(r => {
      const stats = taskMap[r._id.toString()] || {
        assignedOrdersCount: 0,
        activeDeliveriesCount: 0,
        lastLocationLat: null,
        lastLocationLng: null,
        lastLocationUpdatedAt: null
      };

      // Availability status: Available if 0 active deliveries, Busy if currently delivering
      const availabilityStatus = stats.activeDeliveriesCount > 0 ? 'busy' : 'available';

      return {
        _id: r._id,
        id: r._id,
        name: r.name,
        email: r.email,
        phone: r.phone || '',
        town: r.town,
        isActive: r.isActive,
        availabilityStatus,
        assignedOrdersCount: stats.assignedOrdersCount,
        activeDeliveriesCount: stats.activeDeliveriesCount,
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
    res.status(500).json({ message: 'Failed to retrieve delivery partners.', error: err.message });
  }
});

module.exports = router;
