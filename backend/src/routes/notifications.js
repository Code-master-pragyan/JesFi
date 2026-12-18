const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const { auth } = require('../middleware');
const notificationService = require('../services/notificationService');
const webPushService = require('../services/webPushService');
const User = require('../models/User');

/**
 * Stage 3.3.9 — Customer Notification Routes
 * All endpoints strictly require JWT authentication and are isolated to req.user._id.
 */

/**
 * GET /api/notifications
 * Returns paginated notifications and total unread count for the authenticated customer.
 */
router.get('/', auth, async (req, res) => {
  try {
    const { page, limit } = req.query;
    const result = await notificationService.getNotifications(req.user._id, {
      page,
      limit,
      userRole: req.user.role
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ message: 'Failed to retrieve notifications', error: err.message });
  }
});

/**
 * GET /api/notifications/unread-count
 * Returns the unread notification count for badge rendering in the app header.
 */
router.get('/unread-count', auth, async (req, res) => {
  try {
    const count = await notificationService.getUnreadCount(req.user._id, req.user.role);
    res.json({ unreadCount: count });
  } catch (err) {
    res.status(500).json({ message: 'Failed to get unread count', error: err.message });
  }
});

/**
 * PATCH /api/notifications/:id/read
 * Marks a single notification as read.
 */
router.patch('/:id/read', auth, async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid notification ID format' });
    }

    const updated = await notificationService.markAsRead(id, req.user._id, req.user.role);
    if (!updated) {
      return res.status(404).json({ message: 'Notification not found' });
    }

    res.json({ success: true, notification: updated });
  } catch (err) {
    res.status(500).json({ message: 'Failed to mark notification as read', error: err.message });
  }
});

/**
 * PATCH /api/notifications/read-all
 * Marks all notifications for the authenticated user as read.
 */
router.patch('/read-all', auth, async (req, res) => {
  try {
    const result = await notificationService.markAllAsRead(req.user._id, req.user.role);
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ message: 'Failed to mark all notifications as read', error: err.message });
  }
});

/**
 * DELETE /api/notifications/:id
 * Deletes a notification belonging to the customer.
 */
router.delete('/:id', auth, async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid notification ID format' });
    }

    const deleted = await notificationService.deleteNotification(id, req.user._id);
    if (!deleted) {
      return res.status(404).json({ message: 'Notification not found' });
    }

    res.json({ success: true, message: 'Notification removed' });
  } catch (err) {
    res.status(500).json({ message: 'Failed to delete notification', error: err.message });
  }
});

/**
 * POST /api/notifications/push-token (and /register-token alias)
 * Registers an OS device token for push notifications with cross-user deduplication.
 */
async function handleRegisterPushToken(req, res) {
  try {
    const { token, platform } = req.body;
    if (!token || typeof token !== 'string' || !token.trim()) {
      return res.status(400).json({ message: 'Device token is required' });
    }
    await notificationService.registerPushToken(req.user._id, token.trim(), platform || 'android');
    res.json({ success: true, message: 'Push token registered successfully' });
  } catch (err) {
    res.status(500).json({ message: 'Failed to register device token', error: err.message });
  }
}

router.post('/push-token', auth, handleRegisterPushToken);
router.post('/register-token', auth, handleRegisterPushToken);

/**
 * DELETE /api/notifications/push-token (and /token alias)
 * Removes a device token on logout.
 */
async function handleUnregisterPushToken(req, res) {
  try {
    const token = req.body?.token || req.query?.token;
    if (!token || typeof token !== 'string' || !token.trim()) {
      return res.status(400).json({ message: 'Device token is required' });
    }
    await notificationService.unregisterPushToken(req.user._id, token.trim());
    res.json({ success: true, message: 'Push token unregistered' });
  } catch (err) {
    res.status(500).json({ message: 'Failed to unregister push token', error: err.message });
  }
}

router.delete('/push-token', auth, handleUnregisterPushToken);
router.delete('/token', auth, handleUnregisterPushToken);

/**
 * GET /api/notifications/preferences
 * Returns the customer's notification preferences.
 */
router.get('/preferences', auth, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('notificationPreferences');
    res.json({
      preferences: user?.notificationPreferences || {
        orderUpdates: true,
        slipUpdates: true,
        deliveryUpdates: true
      }
    });
  } catch (err) {
    res.status(500).json({ message: 'Failed to retrieve preferences', error: err.message });
  }
});

/**
 * PATCH /api/notifications/preferences
 * Updates the customer's notification preferences.
 */
router.patch('/preferences', auth, async (req, res) => {
  try {
    const { orderUpdates, slipUpdates, deliveryUpdates } = req.body;
    const updated = await notificationService.updatePreferences(req.user._id, {
      orderUpdates,
      slipUpdates,
      deliveryUpdates
    });
    res.json({ success: true, preferences: updated });
  } catch (err) {
    res.status(500).json({ message: 'Failed to update preferences', error: err.message });
  }
});

/**
 * GET /api/notifications/web-push/vapid-public-key
 * Returns the VAPID public key for browser Service Worker PushManager subscription.
 */
router.get('/web-push/vapid-public-key', auth, (req, res) => {
  const publicKey = webPushService.getPublicKey();
  const enabled = webPushService.isEnabled();
  res.json({ success: true, enabled, publicKey: enabled ? publicKey : '' });
});

/**
 * POST /api/notifications/web-push/subscribe
 * Stores or updates a browser PushSubscription on the authenticated user.
 */
router.post('/web-push/subscribe', auth, async (req, res) => {
  try {
    const sub = req.body?.subscription || req.body;
    if (!sub || typeof sub.endpoint !== 'string' || !sub.endpoint.trim() || !sub.keys?.p256dh || !sub.keys?.auth) {
      return res.status(400).json({ success: false, message: 'Valid browser PushSubscription is required.' });
    }

    const endpoint = sub.endpoint.trim();
    const userAgent = String(req.headers['user-agent'] || '').slice(0, 240);

    // Cross-user deduplication for shared browsers/devices
    await User.updateMany(
      { _id: { $ne: req.user._id } },
      { $pull: { webPushSubscriptions: { endpoint } } }
    );

    await User.updateOne(
      { _id: req.user._id },
      { $pull: { webPushSubscriptions: { endpoint } } }
    );

    await User.updateOne(
      { _id: req.user._id },
      {
        $push: {
          webPushSubscriptions: {
            $each: [{
              endpoint,
              expirationTime: sub.expirationTime ?? null,
              keys: {
                p256dh: String(sub.keys.p256dh),
                auth: String(sub.keys.auth)
              },
              userAgent,
              createdAt: new Date(),
              updatedAt: new Date()
            }],
            $slice: -10
          }
        }
      }
    );

    res.json({ success: true, message: 'Browser push subscription saved.' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to save browser push subscription.', error: err.message });
  }
});

/**
 * POST /api/notifications/web-push/unsubscribe
 * Removes a browser PushSubscription endpoint from the authenticated user.
 */
router.post('/web-push/unsubscribe', auth, async (req, res) => {
  try {
    const endpoint = req.body?.endpoint;
    if (!endpoint || typeof endpoint !== 'string') {
      return res.status(400).json({ success: false, message: 'Subscription endpoint is required.' });
    }
    await User.updateOne(
      { _id: req.user._id },
      { $pull: { webPushSubscriptions: { endpoint: endpoint.trim() } } }
    );
    res.json({ success: true, message: 'Browser push subscription removed.' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to remove browser push subscription.', error: err.message });
  }
});

/**
 * POST /api/notifications/web-push/test
 * Sends a test Web Push notification to the authenticated user's subscribed browsers.
 */
router.post('/web-push/test', auth, async (req, res) => {
  try {
    const result = await webPushService.sendWebPushToUsers([req.user._id], {
      title: '🔔 JesFi Manager Test Alert',
      body: 'Live browser & background notifications are active for your manager account.',
      url: '/shop/orders',
      tag: 'jesfi-manager-test'
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to send test Web Push.', error: err.message });
  }
});

module.exports = router;
