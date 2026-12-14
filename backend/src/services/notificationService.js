const { Expo } = require('expo-server-sdk');
const Notification = require('../models/Notification');
const User = require('../models/User');

let expoClient = null;
function getExpoClient() {
  if (!expoClient) {
    const accessToken = (process.env.EXPO_ACCESS_TOKEN || '').trim();
    expoClient = accessToken ? new Expo({ accessToken }) : new Expo();
  }
  return expoClient;
}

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
  async createNotification({ recipient, type, event, title, message, data = {}, eventId, pushOptions = {} }) {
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

    // 5. Operating System Push Dispatch via Expo Push Service (FCM v1 / APNs)
    await this.dispatchPushIfConfigured(user, notification, pushOptions);

    return notification;
  }

  /**
   * Sends push notifications to a list of Expo push tokens in chunks,
   * pruning any DeviceNotRegistered tokens automatically.
   */
  async sendPushToTokens(tokens, { title, body, data = {}, sound = 'default', channelId = 'default', priority = 'high', imageUrl, categoryId }) {
    const validTokens = Array.from(
      new Set((tokens || []).filter((t) => typeof t === 'string' && Expo.isExpoPushToken(t.trim())).map((t) => t.trim()))
    );
    if (validTokens.length === 0) {
      return { sent: 0, invalidTokensRemoved: 0 };
    }

    const expo = getExpoClient();
    const cleanImageUrl = typeof imageUrl === 'string' && imageUrl.trim().startsWith('http') ? imageUrl.trim() : null;
    const messages = validTokens.map((pushToken) => ({
      to: pushToken,
      sound,
      title,
      body,
      data,
      channelId,
      priority,
      ...(categoryId ? { categoryId } : {}),
      ...(cleanImageUrl ? { richContent: { image: cleanImageUrl } } : {})
    }));

    const chunks = expo.chunkPushNotifications(messages);
    const deadTokens = [];
    const ticketIds = [];
    const ticketIdToToken = new Map();
    let sentCount = 0;

    console.log(`[NotificationService] Sending Expo push to ${validTokens.length} token(s) on channel '${channelId}'`);

    for (const chunk of chunks) {
      try {
        const tickets = await expo.sendPushNotificationsAsync(chunk);
        tickets.forEach((ticket, idx) => {
          const targetToken = chunk[idx]?.to;
          if (ticket.status === 'ok') {
            sentCount += 1;
            if (ticket.id) {
              ticketIds.push(ticket.id);
              if (targetToken) ticketIdToToken.set(ticket.id, targetToken);
            }
          } else if (ticket.status === 'error') {
            console.warn('[NotificationService] Push ticket error:', {
              token: targetToken,
              message: ticket.message,
              error: ticket.details?.error
            });
            if (ticket.details?.error === 'DeviceNotRegistered' && targetToken) {
              deadTokens.push(targetToken);
            }
          }
        });
      } catch (chunkErr) {
        console.warn('[NotificationService] Push chunk dispatch failed:', chunkErr.message);
      }
    }

    if (deadTokens.length > 0) {
      await User.updateMany(
        { 'pushTokens.token': { $in: deadTokens } },
        { $pull: { pushTokens: { token: { $in: deadTokens } } } }
      ).catch((pullErr) => {
        console.warn('[NotificationService] Failed to prune dead push tokens:', pullErr.message);
      });
    }

    // Asynchronously inspect Expo Push Receipts so FCM v1 errors (e.g. InvalidCredentials) are visible in logs
    if (ticketIds.length > 0) {
      const receiptTimer = setTimeout(async () => {
        try {
          const receiptIdChunks = expo.chunkPushNotificationReceiptIds(ticketIds);
          const deadFromReceipts = [];
          for (const idChunk of receiptIdChunks) {
            const receipts = await expo.getPushNotificationReceiptsAsync(idChunk);
            for (const [rId, receipt] of Object.entries(receipts || {})) {
              if (receipt.status === 'error') {
                console.warn('[NotificationService] Expo receipt error:', {
                  receiptId: rId,
                  message: receipt.message,
                  error: receipt.details?.error
                });
                if (receipt.details?.error === 'DeviceNotRegistered') {
                  const badToken = ticketIdToToken.get(rId);
                  if (badToken) deadFromReceipts.push(badToken);
                }
              }
            }
          }
          if (deadFromReceipts.length > 0) {
            await User.updateMany(
              { 'pushTokens.token': { $in: deadFromReceipts } },
              { $pull: { pushTokens: { token: { $in: deadFromReceipts } } } }
            ).catch(() => {});
          }
        } catch (receiptErr) {
          console.warn('[NotificationService] Failed to fetch push receipts:', receiptErr.message);
        }
      }, 3500);
      if (receiptTimer.unref) receiptTimer.unref();
    }

    return { sent: sentCount, invalidTokensRemoved: deadTokens.length };
  }

  /**
   * Safely attempts OS push dispatch for a user's registered Expo push tokens.
   */
  async dispatchPushIfConfigured(user, notification, pushOptions = {}) {
    if (!user.pushTokens || user.pushTokens.length === 0) {
      return;
    }

    const tokens = user.pushTokens.map((entry) => entry?.token).filter(Boolean);
    const payloadData = {
      notificationId: notification._id ? notification._id.toString() : undefined,
      event: notification.event,
      type: notification.type,
      orderId: notification.data?.orderId ? notification.data.orderId.toString() : undefined,
      slipId: notification.data?.slipId ? notification.data.slipId.toString() : undefined,
      ...(notification.data?.meta || {}),
      ...(pushOptions.data || {})
    };

    await this.sendPushToTokens(tokens, {
      title: notification.title,
      body: notification.message,
      data: payloadData,
      sound: pushOptions.sound || 'default',
      channelId: pushOptions.channelId || 'default',
      priority: pushOptions.priority || 'high',
      categoryId: pushOptions.categoryId
    });
  }

  /**
   * Builds a query matching personal notifications (and customer broadcasts strictly for customers).
   */
  _buildFeedFilter(recipientId, userRole = 'customer') {
    if (userRole === 'customer') {
      return {
        $or: [
          { recipient: recipientId },
          { recipient: null, audience: { $in: ['customer', 'all'] } }
        ]
      };
    }
    return { recipient: recipientId };
  }

  _buildUnreadFilter(recipientId, userRole = 'customer') {
    if (userRole === 'customer') {
      return {
        $or: [
          { recipient: recipientId, isRead: false },
          { recipient: null, audience: { $in: ['customer', 'all'] }, readBy: { $ne: recipientId } }
        ]
      };
    }
    return { recipient: recipientId, isRead: false };
  }

  /**
   * Fetch paginated notifications for a user (customer broadcasts strictly scoped to customers).
   */
  async getNotifications(recipientId, { page = 1, limit = 20, userRole = 'customer' } = {}) {
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(50, Math.max(1, parseInt(limit, 10) || 20));
    const skip = (pageNum - 1) * limitNum;

    const feedFilter = this._buildFeedFilter(recipientId, userRole);
    const unreadFilter = this._buildUnreadFilter(recipientId, userRole);

    const [rawItems, total, unreadCount] = await Promise.all([
      Notification.find(feedFilter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      Notification.countDocuments(feedFilter),
      Notification.countDocuments(unreadFilter)
    ]);

    const items = rawItems.map((item) => {
      if (item.recipient === null) {
        const hasRead = Array.isArray(item.readBy) && item.readBy.some((id) => String(id) === String(recipientId));
        return { ...item, isRead: hasRead };
      }
      return item;
    });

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
   * Get unread notification count for a user (customer broadcasts strictly scoped to customers).
   */
  async getUnreadCount(recipientId, userRole = 'customer') {
    return await Notification.countDocuments(this._buildUnreadFilter(recipientId, userRole));
  }

  /**
   * Mark a single notification as read by user (supports personal & customer broadcast notifications).
   */
  async markAsRead(notificationId, recipientId, userRole = 'customer') {
    const notification = await Notification.findOne({
      _id: notificationId,
      ...this._buildFeedFilter(recipientId, userRole)
    });

    if (!notification) {
      return null;
    }

    if (notification.recipient === null) {
      if (userRole !== 'customer') return null;
      await Notification.updateOne(
        { _id: notification._id },
        { $addToSet: { readBy: recipientId } }
      );
      return { ...notification.toObject(), isRead: true };
    }

    if (!notification.isRead) {
      notification.isRead = true;
      notification.readAt = new Date();
      await notification.save();
    }

    return notification;
  }

  /**
   * Mark all notifications as read for a user (personal & customer broadcasts for customers only).
   */
  async markAllAsRead(recipientId, userRole = 'customer') {
    const personalRes = await Notification.updateMany(
      { recipient: recipientId, isRead: false },
      { $set: { isRead: true, readAt: new Date() } }
    );
    let broadcastModified = 0;
    if (userRole === 'customer') {
      const broadcastRes = await Notification.updateMany(
        { recipient: null, audience: { $in: ['customer', 'all'] }, readBy: { $ne: recipientId } },
        { $addToSet: { readBy: recipientId } }
      );
      broadcastModified = broadcastRes.modifiedCount || 0;
    }
    return { modifiedCount: (personalRes.modifiedCount || 0) + broadcastModified };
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
   * Register or update a device push token for a user with cross-user deduplication.
   */
  async registerPushToken(userId, token, platform = 'android') {
    if (!token || typeof token !== 'string' || !token.trim()) {
      throw new Error('Valid token string required');
    }
    const trimmedToken = token.trim();

    // Cross-user deduplication: remove this device token from any other user account
    await User.updateMany(
      { _id: { $ne: userId }, 'pushTokens.token': trimmedToken },
      { $pull: { pushTokens: { token: trimmedToken } } }
    );

    const user = await User.findById(userId);
    if (!user) throw new Error('User not found');

    if (!user.pushTokens) user.pushTokens = [];

    // Remove any matching token if already registered to prevent duplicates on same user
    user.pushTokens = user.pushTokens.filter((t) => t.token !== trimmedToken);
    user.pushTokens.push({ token: trimmedToken, platform, createdAt: new Date() });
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

  /**
   * Broadcasts a promotional/general notification to all active customers
   * with registered Expo push tokens, persisting one global Notification record.
   */
  async broadcastToAllCustomers({ title, message, screen = 'Home', productId, category, route, sentBy, imageUrl }) {
    const trimmedTitle = String(title || '').trim();
    const trimmedMessage = String(message || '').trim();
    if (!trimmedTitle || !trimmedMessage) {
      throw new Error('Broadcast title and message are required.');
    }

    const resolvedScreen = typeof screen === 'string' && screen.trim() ? screen.trim() : 'Home';
    const meta = {
      category: 'promotion',
      screen: resolvedScreen,
      ...(productId ? { productId: String(productId).trim() } : {}),
      ...(category ? { category: String(category).trim() } : {}),
      ...(route ? { route: String(route).trim() } : {}),
      ...(sentBy ? { sentBy: sentBy.toString() } : {})
    };

    const notification = await Notification.create({
      recipient: null,
      audience: 'customer',
      type: 'general',
      event: 'admin_broadcast',
      title: trimmedTitle,
      message: trimmedMessage,
      data: {
        type: 'promotion',
        meta
      }
    });

    const customers = await User.find({
      $and: [
        { role: 'customer' },
        { role: { $nin: ['rider', 'admin', 'super_admin', 'superadmin', 'shop_manager', 'shop', 'manager'] } }
      ],
      isActive: true,
      'pushTokens.0': { $exists: true }
    })
      .select('pushTokens')
      .lean();

    const allTokens = [];
    for (const c of customers) {
      if (Array.isArray(c.pushTokens)) {
        for (const entry of c.pushTokens) {
          if (entry?.token) allTokens.push(entry.token);
        }
      }
    }

    const pushResult = await this.sendPushToTokens(allTokens, {
      title: trimmedTitle,
      body: trimmedMessage,
      data: {
        notificationId: notification._id.toString(),
        event: 'admin_broadcast',
        type: 'promotion',
        ...meta
      },
      sound: 'default',
      channelId: 'default',
      priority: 'high',
      imageUrl
    });

    return {
      notification,
      targetedCustomers: customers.length,
      targetedTokens: allTokens.length,
      ...pushResult
    };
  }

  /**
   * Lists recent Super Admin broadcast notifications.
   */
  async getBroadcastHistory({ page = 1, limit = 20 } = {}) {
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(50, Math.max(1, parseInt(limit, 10) || 20));
    const skip = (pageNum - 1) * limitNum;

    const filter = { recipient: null, audience: { $in: ['customer', 'all'] } };
    const [broadcasts, total] = await Promise.all([
      Notification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limitNum).lean(),
      Notification.countDocuments(filter)
    ]);

    return {
      broadcasts,
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum) || 1
      }
    };
  }
}

module.exports = new NotificationService();
