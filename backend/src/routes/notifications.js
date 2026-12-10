const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const { auth } = require('../middleware');
const notificationService = require('../services/notificationService');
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

module.exports = router;
