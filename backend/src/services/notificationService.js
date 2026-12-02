const Notification = require('../models/Notification');
const User = require('../models/User');

let getIOInstance = null;
try {
  const socketModule = require('../socket');
  getIOInstance = socketModule.getIO;
} catch (e) {
  // Socket module not yet loaded or in test environment
}

function safeGetIO() {
  try {
    if (getIOInstance) return getIOInstance();
    const socketModule = require('../socket');
    return socketModule.getIO();
  } catch (err) {
    return null;
  }
}

/**
 * Stage 3.3.9 — Customer Notification Service
 * Manages persistent in-app notifications, idempotency checks, realtime Socket.IO broadcasts,
 * and push token registrations.
 */
class NotificationService {
  /**
   * Creates and persists a customer notification with strict idempotency (eventId)
   * and dispatches a realtime Socket.IO event to the customer room.
   *
   * @param {Object} params
   * @param {string|mongoose.Types.ObjectId} params.recipient
   * @param {'order'|'slip'|'delivery'|'general'} params.type
   * @param {string} params.event
   * @param {string} params.title
   * @param {string} params.message
   * @param {Object} [params.data]
   * @param {string} [params.eventId] - Unique idempotency key
   * @returns {Promise<Notification>}
   */
  async createNotification({ recipient, type, event, title, message, data = {}, eventId }) {
    if (!recipient || !title || !message || !event) {
      throw new Error('Notification requires recipient, title, message, and event.');
    }

    // 1. Check recipient exists and verify preferences
    const user = await User.findById(recipient).select('notificationPreferences pushTokens');
    if (!user) {
      throw new Error(`Notification recipient ${recipient} not found.`);
    }

    // Check customer notification preferences
    if (user.notificationPreferences) {
      if (type === 'order' && user.notificationPreferences.orderUpdates === false) {
        return null; // Suppressed by user preference
      }
      if (type === 'slip' && user.notificationPreferences.slipUpdates === false) {
        return null; // Suppressed by user preference
      }
      if (type === 'delivery' && user.notificationPreferences.deliveryUpdates === false) {
        return null; // Suppressed by user preference
      }
    }

    // 2. Idempotency Check via eventId
    if (eventId) {
      const existing = await Notification.findOne({ eventId });
      if (existing) {
        return existing;
      }
    }

    // 3. Persist Notification Document
    let notification;
    try {
      notification = await Notification.create({
        recipient,
        type: type || 'general',
        event,
        title,
        message,
        data: {
          orderId: data.orderId || null,
          slipId: data.slipId || null,
          type: data.type || type,
          meta: data.meta || {}
        },
        eventId: eventId || undefined,
        isRead: false
      });
    } catch (err) {
      // If duplicate key on eventId race condition, return existing
      if (err.code === 11000 && eventId) {
        return await Notification.findOne({ eventId });
      }
      throw err;
    }

    // 4. Realtime Socket.IO Broadcast to private user room
    try {
      const io = safeGetIO();
      if (io) {
        const payload = {
          _id: notification._id,
          recipient: notification.recipient,
          type: notification.type,
          event: notification.event,
          title: notification.title,
          message: notification.message,
          data: notification.data,
          isRead: notification.isRead,
          createdAt: notification.createdAt
        };
        io.to(`user:${recipient.toString()}`).emit('notification:new', payload);
      }
    } catch (socketErr) {
      // Realtime failure should never block or fail the primary transaction
      console.warn('[NotificationService] Socket.IO emission failed:', socketErr.message);
    }

    // 5. Operating System Push Dispatch (FCM / Expo Push)
    // Note: If Firebase Admin SDK / Push credentials are not configured in environment,
    // we document the missing configuration instead of fabricating delivery.
    await this.dispatchPushIfConfigured(user, notification);

    return notification;
  }

  /**
   * Safely attempts OS push dispatch if configured.
   */
  async dispatchPushIfConfigured(user, notification) {
    if (!user.pushTokens || user.pushTokens.length === 0) {
      return; // No registered device tokens
    }

    // Production check: In this environment, FCM / Expo push server credentials are not configured.
    // We log and return safely without blocking or throwing.
    // In production with FCM credentials:
    // admin.messaging().sendMulticast({ tokens, notification: { title, body }, data })
  }

  /**
   * Fetch paginated notifications for a customer.
   */
  async getNotifications(recipientId, { page = 1, limit = 20 } = {}) {
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(50, Math.max(1, parseInt(limit, 10) || 20));
    const skip = (pageNum - 1) * limitNum;

    const [items, total, unreadCount] = await Promise.all([
      Notification.find({ recipient: recipientId })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      Notification.countDocuments({ recipient: recipientId }),
      Notification.countDocuments({ recipient: recipientId, isRead: false })
    ]);

    return {
      notifications: items,
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum) || 1,
        hasMore: skip + items.length < total
      },
      unreadCount
    };
  }

  /**
   * Get unread notification count for a customer.
   */
  async getUnreadCount(recipientId) {
    return await Notification.countDocuments({ recipient: recipientId, isRead: false });
  }

  /**
   * Mark a single notification as read by customer.
   */
  async markAsRead(notificationId, recipientId) {
    const notification = await Notification.findOne({
      _id: notificationId,
      recipient: recipientId
    });

    if (!notification) {
      return null;
    }

    if (!notification.isRead) {
      notification.isRead = true;
      notification.readAt = new Date();
      await notification.save();
    }

    return notification;
  }

  /**
   * Mark all notifications as read for a customer.
   */
  async markAllAsRead(recipientId) {
    const result = await Notification.updateMany(
      { recipient: recipientId, isRead: false },
      { $set: { isRead: true, readAt: new Date() } }
    );
    return { modifiedCount: result.modifiedCount };
  }

  /**
   * Delete a notification (must belong to recipient).
   */
  async deleteNotification(notificationId, recipientId) {
    const result = await Notification.findOneAndDelete({
      _id: notificationId,
      recipient: recipientId
    });
    return result;
  }

  /**
   * Register or update a device push token for a customer.
   */
  async registerPushToken(userId, token, platform = 'android') {
    if (!token || typeof token !== 'string') {
      throw new Error('Valid token string required');
    }
    const user = await User.findById(userId);
    if (!user) throw new Error('User not found');

    if (!user.pushTokens) user.pushTokens = [];

    // Remove any matching token if already registered to prevent duplicates
    user.pushTokens = user.pushTokens.filter(t => t.token !== token);
    user.pushTokens.push({ token, platform, createdAt: new Date() });
    await user.save();
    return { success: true };
  }

  /**
   * Unregister a device push token on logout or account switch.
   */
  async unregisterPushToken(userId, token) {
    const user = await User.findById(userId);
    if (!user) return { success: false };

    if (user.pushTokens) {
      user.pushTokens = user.pushTokens.filter(t => t.token !== token);
      await user.save();
    }
    return { success: true };
  }

  /**
   * Update customer notification preferences.
   */
  async updatePreferences(userId, { orderUpdates, slipUpdates, deliveryUpdates }) {
    const user = await User.findById(userId);
    if (!user) throw new Error('User not found');

    if (!user.notificationPreferences) {
      user.notificationPreferences = {
        orderUpdates: true,
        slipUpdates: true,
        deliveryUpdates: true
      };
    }

    if (typeof orderUpdates === 'boolean') user.notificationPreferences.orderUpdates = orderUpdates;
    if (typeof slipUpdates === 'boolean') user.notificationPreferences.slipUpdates = slipUpdates;
    if (typeof deliveryUpdates === 'boolean') user.notificationPreferences.deliveryUpdates = deliveryUpdates;

    await user.save();
    return user.notificationPreferences;
  }
}

module.exports = new NotificationService();
