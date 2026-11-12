const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { auth, allow } = require('../middleware');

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
    addresses: user.addresses || []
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
router.post('/login', async (req, res) => {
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
 * GET /api/auth/me
 * Retrieves current authenticated user context.
 */
router.get('/me', auth, (req, res) => {
  res.json(sanitizeUser(req.user));
});

/**
 * GET /api/auth/riders
 * Lists delivery partners in a town for dispatch.
 * Restricted to super_admin and shop_manager.
 */
router.get('/riders', auth, allow('super_admin', 'shop_manager'), async (req, res) => {
  try {
    const filter = { role: 'rider', isActive: true };

    if (req.query.townId) {
      filter.town = req.query.townId;
    } else if (req.user.role === 'shop_manager' && req.user.shop && req.user.shop.town) {
      // If shop_manager doesn't specify townId, default to their shop's town
      filter.town = req.user.shop.town;
    }

    const riders = await User.find(filter)
      .select('name email phone town isActive')
      .populate('town', 'name');

    res.json(riders);
  } catch (err) {
    res.status(500).json({ message: 'Failed to retrieve delivery partners.', error: err.message });
  }
});

module.exports = router;
