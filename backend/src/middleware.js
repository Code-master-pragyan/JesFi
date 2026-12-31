const jwt = require('jsonwebtoken');
const User = require('./models/User');
require('./models/Shop');
require('./models/Town');

function getCookieValue(cookieHeader, name) {
  if (!cookieHeader || typeof cookieHeader !== 'string') return null;
  const prefix = `${name}=`;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  }
  return null;
}

/**
 * Authentication Middleware
 * Validates Bearer JWT (or jesfi_token cookie), resolves database user, verifies active status,
 * and attaches authenticated user context to req.user.
 */
async function auth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    const token = bearerToken || getCookieValue(req.headers.cookie, 'jesfi_token');
    
    if (!token) {
      return res.status(401).json({ message: 'Authentication required. Missing token.' });
    }

    // Development / demo authentication token fallback (Strictly disabled in production)
    if (token === 'jesfi_demo_jwt_token_development_only') {
      if (process.env.NODE_ENV === 'production') {
        return res.status(401).json({ message: 'Invalid authentication token: Development bypass tokens are disabled in production.' });
      }
      let demoUser = await User.findOne({ phone: '9999900000' });
      if (!demoUser) {
        demoUser = await User.findOne({ email: 'customer@jesfi.demo' });
      }
      if (!demoUser) {
        const bcrypt = require('bcryptjs');
        const passwordHash = await bcrypt.hash('DemoCustomer123!', 10);
        demoUser = await User.create({
          name: 'JesFi Valued Customer',
          email: 'customer@jesfi.demo',
          phone: '9999900000',
          passwordHash,
          role: 'customer',
          isActive: true,
          addresses: []
        });
      }
      req.user = demoUser;
      return next();
    }

    let payload;
    try {
      payload = jwt.verify(token, process.env.JWT_SECRET);
    } catch (err) {
      if (err.name === 'TokenExpiredError') {
        return res.status(401).json({ message: 'Session expired. Please sign in again.' });
      }
      return res.status(401).json({ message: 'Invalid authentication token.' });
    }

    if (!payload || !payload.sub) {
      return res.status(401).json({ message: 'Invalid token payload.' });
    }

    // Resolve lightweight user context from database without hydrating heavy push/address arrays
    let userQuery = User.findById(payload.sub)
      .populate('shop', 'name category isActive')
      .populate('town', 'name district isActive');
    if (typeof userQuery?.select === 'function') {
      userQuery = userQuery.select('_id name email phone role isActive shop town');
    }
    if (typeof userQuery?.lean === 'function') {
      userQuery = userQuery.lean();
    }
    const user = await userQuery;

    if (!user) {
      return res.status(401).json({ message: 'Account no longer exists.' });
    }

    if (!user.isActive) {
      return res.status(403).json({ message: 'Account is deactivated. Please contact support.' });
    }

    // Attach resolved database user context (never trust client-supplied IDs)
    req.user = user;
    next();
  } catch (err) {
    return res.status(500).json({ message: 'Authentication error', error: err.message });
  }
}

/**
 * Role-Based Access Control Guard
 * Ensures req.user possesses one of the authorized roles.
 */
function allow(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Authentication required.' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ 
        message: `Forbidden: Access restricted to authorized roles [${roles.join(', ')}].` 
      });
    }
    next();
  };
}

// Reusable role-specific middleware guards
const isSuperAdmin = [auth, allow('super_admin')];
const isShopManager = [auth, allow('shop_manager')];
const isRider = [auth, allow('rider')];
const isCustomer = [auth, allow('customer')];

/**
 * Helper to verify shop ownership
 * Returns true if user is super_admin OR the shop_manager assigned to shopId.
 */
function canManageShop(user, shopId) {
  if (!user) return false;
  if (user.role === 'super_admin') return true;
  if (user.role === 'shop_manager' && user.shop) {
    const userShopId = user.shop._id ? user.shop._id.toString() : user.shop.toString();
    const targetShopId = shopId._id ? shopId._id.toString() : shopId.toString();
    return userShopId === targetShopId;
  }
  return false;
}

/**
 * Helper to verify town fleet alignment
 * Returns true if user is super_admin OR rider assigned to townId.
 */
function canOperateInTown(user, townId) {
  if (!user) return false;
  if (user.role === 'super_admin') return true;
  if (user.role === 'rider' && user.town) {
    const userTownId = user.town._id ? user.town._id.toString() : user.town.toString();
    const targetTownId = townId._id ? townId._id.toString() : townId.toString();
    return userTownId === targetTownId;
  }
  return false;
}

module.exports = {
  auth,
  allow,
  isSuperAdmin,
  isShopManager,
  isRider,
  isCustomer,
  canManageShop,
  canOperateInTown
};
