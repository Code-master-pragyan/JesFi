const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('./models/User');
const Order = require('./models/Order');
const Shop = require('./models/Shop');

const { createCorsOriginValidator } = require('./utils/corsConfig');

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

let ioInstance = null;

/**
 * Initializes the Socket.IO server with JWT authentication, role-based room routing,
 * and live delivery tracking.
 *
 * @param {import('http').Server} httpServer
 * @param {string[] | string} origin
 * @returns {Server}
 */
function init(httpServer, origin = '*') {
  const { updateRiderLocation } = require('./services/location');

  ioInstance = new Server(httpServer, {
    cors: {
      origin: createCorsOriginValidator(origin),
      credentials: true,
      methods: ['GET', 'POST']
    },
    pingInterval: 25000,
    pingTimeout: 20000,
    maxHttpBufferSize: 1e5,
    perMessageDeflate: false
  });

  // ===========================================================================
  // 1. SOCKET.IO AUTHENTICATION MIDDLEWARE
  // ===========================================================================
  ioInstance.use(async (socket, next) => {
    try {
      // Extract token from handshake auth, Authorization header, or HttpOnly jesfi_token cookie (*.jesfi.in portals)
      let token = socket.handshake.auth?.token;
      if (!token && socket.handshake.headers?.authorization) {
        const header = socket.handshake.headers.authorization;
        token = header.startsWith('Bearer ') ? header.slice(7).trim() : header;
      }
      if (!token && socket.handshake.headers?.cookie) {
        token = getCookieValue(socket.handshake.headers.cookie, 'jesfi_token');
      }

      if (!token) {
        return next(new Error('Authentication failed: Missing token.'));
      }

      let payload;
      try {
        payload = jwt.verify(token, process.env.JWT_SECRET);
      } catch (err) {
        if (err.name === 'TokenExpiredError') {
          return next(new Error('Authentication failed: Token has expired.'));
        }
        return next(new Error('Authentication failed: Invalid token.'));
      }

      if (!payload || !payload.sub) {
        return next(new Error('Authentication failed: Invalid token payload.'));
      }

      // Resolve lightweight user context from MongoDB (avoids 2 extra populate queries per socket reconnect)
      const user = await User.findById(payload.sub)
        .select('_id role isActive shop town')
        .lean();

      if (!user) {
        return next(new Error('Authentication failed: User account not found.'));
      }

      if (!user.isActive) {
        return next(new Error('Authentication failed: Account is deactivated.'));
      }

      // Attach verified user context to socket instance
      socket.user = user;
      next();
    } catch (err) {
      next(new Error(`Authentication error: ${err.message}`));
    }
  });

  // ===========================================================================
  // 2. SOCKET CONNECTION & EVENT HANDLERS
  // ===========================================================================
  ioInstance.on('connection', async (socket) => {
    const user = socket.user;
    const userId = user._id.toString();

    // Automatically join the user's private personal room
    socket.join(`user:${userId}`);

    // Super Admin global room for live district order updates
    if (user.role === 'super_admin') {
      socket.join('admin:global');
    }

    // If Shop Manager or Shopkeeper with assigned shop, automatically join shop room
    if ((user.role === 'shop_manager' || user.role === 'shopkeeper') && user.shop) {
      const shopId = (user.shop._id || user.shop).toString();
      socket.join(`shop:${shopId}`);
    }

    // If Location / Town Manager with assigned town, join town room AND all shops in that town
    if (user.role === 'shop_manager' && user.town) {
      const townId = (user.town._id || user.town).toString();
      socket.join(`town:${townId}`);
      try {
        const townShops = await Shop.find({ town: townId }).select('_id').lean();
        townShops.forEach((s) => {
          if (s?._id) socket.join(`shop:${s._id.toString()}`);
        });
      } catch (shopLookupErr) {
        console.warn('[Socket] Failed to join town shop rooms for manager:', shopLookupErr.message);
      }
    }

    // -------------------------------------------------------------------------
    // Order Room Joining (order:join)
    // -------------------------------------------------------------------------
    socket.on('order:join', async (data, ack) => {
      try {
        const orderId = data?.orderId;
        if (!orderId || !mongoose.Types.ObjectId.isValid(orderId)) {
          if (typeof ack === 'function') ack({ success: false, message: 'Invalid order ID format.' });
          return;
        }

        const order = await Order.findById(orderId)
          .select('customer shop town rider')
          .lean();
        if (!order) {
          if (typeof ack === 'function') ack({ success: false, message: 'Order not found.' });
          return;
        }

        // Verify authorized ownership against verified user role
        let authorized = false;
        const userIdStr = String(user._id);
        if (user.role === 'super_admin') {
          authorized = true;
        } else if (user.role === 'customer') {
          authorized = Boolean(order.customer && String(order.customer) === userIdStr);
        } else if (user.role === 'shop_manager') {
          const mgrShopId = user.shop?._id || user.shop;
          const mgrTownId = user.town?._id || user.town;
          const isShopMatch = mgrShopId && order.shop && String(order.shop) === String(mgrShopId);
          const isTownMatch = mgrTownId && order.town && String(order.town) === String(mgrTownId);
          authorized = Boolean(isShopMatch || isTownMatch);
        } else if (user.role === 'rider') {
          authorized = Boolean(order.rider && String(order.rider) === userIdStr);
        }

        if (!authorized) {
          if (typeof ack === 'function') {
            ack({ success: false, message: 'Unauthorized: You do not have permission to join this order room.' });
          }
          return;
        }

        socket.join(`order:${orderId}`);
        if (typeof ack === 'function') {
          ack({ success: true, room: `order:${orderId}` });
        }
      } catch (err) {
        if (typeof ack === 'function') {
          ack({ success: false, message: 'Internal error joining order room.' });
        }
      }
    });

    // Backward-compatibility alias for order:watch
    socket.on('order:watch', async (data, ack) => {
      try {
        const orderId = data?.orderId;
        if (!orderId || !mongoose.Types.ObjectId.isValid(orderId)) return;
        const order = await Order.findById(orderId)
          .select('customer shop town rider')
          .lean();
        if (!order) return;

        const userIdStr = String(user._id);
        const permitted = (user.role === 'super_admin') ||
          (user.role === 'shop_manager' && (
            (user.shop && order.shop && String(order.shop) === String(user.shop._id || user.shop)) ||
            (user.town && order.town && String(order.town) === String(user.town._id || user.town))
          )) ||
          (user.role === 'customer' && order.customer && String(order.customer) === userIdStr) ||
          (user.role === 'rider' && order.rider && String(order.rider) === userIdStr);

        if (permitted) {
          socket.join(`order:${orderId}`);
          if (typeof ack === 'function') ack({ success: true, room: `order:${orderId}` });
        } else {
          if (typeof ack === 'function') ack({ success: false, message: 'Unauthorized' });
        }
      } catch (err) {
        if (typeof ack === 'function') ack({ success: false, message: 'Internal error joining order room.' });
      }
    });

    // -------------------------------------------------------------------------
    // Order Room Leaving (order:leave)
    // -------------------------------------------------------------------------
    socket.on('order:leave', (data, ack) => {
      const orderId = data?.orderId;
      if (orderId) {
        socket.leave(`order:${orderId}`);
      }
      if (typeof ack === 'function') ack({ success: true });
    });

    // -------------------------------------------------------------------------
    // Shop Room Joining (shop:join)
    // -------------------------------------------------------------------------
    socket.on('shop:join', async (data, ack) => {
      try {
        const shopId = data?.shopId;
        if (!shopId || !mongoose.Types.ObjectId.isValid(shopId)) {
          if (typeof ack === 'function') ack({ success: false, message: 'Invalid shop ID format.' });
          return;
        }

        let authorized = false;
        if (user.role === 'super_admin') {
          authorized = true;
        } else if (user.role === 'shop_manager') {
          const mgrShopId = (user.shop?._id || user.shop)?.toString();
          authorized = mgrShopId === shopId.toString();
        }

        if (!authorized) {
          if (typeof ack === 'function') {
            ack({ success: false, message: 'Unauthorized: You do not have permission to join this shop room.' });
          }
          return;
        }

        socket.join(`shop:${shopId}`);
        if (typeof ack === 'function') {
          ack({ success: true, room: `shop:${shopId}` });
        }
      } catch (err) {
        if (typeof ack === 'function') {
          ack({ success: false, message: 'Internal error joining shop room.' });
        }
      }
    });

    // -------------------------------------------------------------------------
    // Town Operational & Discovery Room Joining (town:join - Super Admin & Customer)
    // -------------------------------------------------------------------------
    socket.on('town:join', async (data, ack) => {
      try {
        const townId = data?.townId;
        if (!townId || !mongoose.Types.ObjectId.isValid(townId)) {
          if (typeof ack === 'function') ack({ success: false, message: 'Invalid town ID format.' });
          return;
        }

        const mgrTownId = (user.town?._id || user.town)?.toString();
        const isOwnTownManager = user.role === 'shop_manager' && mgrTownId === townId.toString();
        if (user.role !== 'super_admin' && user.role !== 'customer' && !isOwnTownManager) {
          if (typeof ack === 'function') {
            ack({ success: false, message: 'Unauthorized: Town rooms are restricted to Super Admins, Town Managers, and Customers.' });
          }
          return;
        }

        // Customers join the public shop-status discovery room so they never receive town-wide order PII
        const targetRoom = user.role === 'customer' ? `town:${townId}:public` : `town:${townId}`;
        socket.join(targetRoom);
        if (typeof ack === 'function') {
          ack({ success: true, room: targetRoom });
        }
      } catch (err) {
        if (typeof ack === 'function') {
          ack({ success: false, message: 'Internal error joining town room.' });
        }
      }
    });

    // -------------------------------------------------------------------------
    // Town Room Leaving (town:leave)
    // -------------------------------------------------------------------------
    socket.on('town:leave', (data, ack) => {
      const townId = data?.townId;
      if (townId) {
        socket.leave(`town:${townId}`);
        socket.leave(`town:${townId}:public`);
      }
      if (typeof ack === 'function') ack({ success: true });
    });

    // -------------------------------------------------------------------------
    // Live Rider GPS Location Update (rider:location_update)
    // -------------------------------------------------------------------------
    socket.on('rider:location_update', async (data, ack) => {
      try {
        if (user.role !== 'rider') {
          if (typeof ack === 'function') {
            ack({ success: false, message: 'Unauthorized: Only delivery partners can publish location updates.' });
          }
          return;
        }

        const { orderId, lat, lng, timestamp, heading, speed } = data || {};
        const now = Date.now();
        if (socket._lastGpsOrderId === String(orderId) && socket._lastGpsAt && now - socket._lastGpsAt < 800) {
          if (typeof ack === 'function') {
            ack({ success: true, throttled: true, orderId: String(orderId || '') });
          }
          return;
        }
        socket._lastGpsOrderId = String(orderId || '');
        socket._lastGpsAt = now;
        const result = await updateRiderLocation(orderId, user._id, { lat, lng, timestamp, heading, speed });

        if (typeof ack === 'function') {
          ack(result);
        }
      } catch (err) {
        if (typeof ack === 'function') {
          ack({ success: false, message: err.message });
        }
      }
    });
  });

  return ioInstance;
}

/**
 * Returns the active Socket.IO server instance.
 * Throws an error if not initialized.
 */
function getIO() {
  if (!ioInstance) {
    throw new Error('Socket.IO is not initialized. Ensure socket.init() has been executed.');
  }
  return ioInstance;
}

/**
 * Returns diagnostic metadata regarding Socket.IO readiness and active client connections.
 */
function getStatus() {
  return {
    initialized: ioInstance !== null,
    connectedClients: ioInstance?.engine?.clientsCount || 0,
  };
}

module.exports = {
  init,
  getIO,
  getStatus,
};
