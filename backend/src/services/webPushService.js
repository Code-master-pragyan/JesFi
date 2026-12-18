const webpush = require('web-push');
const User = require('../models/User');

let configured = false;

function ensureConfigured() {
  if (configured) return true;
  const publicKey = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = (process.env.VAPID_SUBJECT || 'mailto:jesfiofficial@gmail.com').trim();

  if (!publicKey || !privateKey) {
    return false;
  }

  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    configured = true;
    return true;
  } catch (err) {
    console.warn('[WebPush] Failed to configure VAPID details:', err.message);
    return false;
  }
}

function getPublicKey() {
  return (process.env.VAPID_PUBLIC_KEY || '').trim();
}

function isEnabled() {
  return ensureConfigured();
}

/**
 * Sends a Web Push notification to all subscribed browsers/PWAs for the given user IDs.
 * Automatically prunes expired (404/410) endpoints from MongoDB.
 */
async function sendWebPushToUsers(userIds, payload) {
  if (!Array.isArray(userIds) || userIds.length === 0) return { sent: 0, failed: 0 };
  if (!ensureConfigured()) return { sent: 0, failed: 0, skipped: 'VAPID not configured' };

  const users = await User.find({
    _id: { $in: userIds },
    isActive: true,
    'webPushSubscriptions.0': { $exists: true }
  }).select('_id webPushSubscriptions');

  if (!users.length) return { sent: 0, failed: 0 };

  const jsonPayload = JSON.stringify({
    title: payload.title || 'New JesFi Order',
    body: payload.body || 'A new order has been placed.',
    orderId: payload.orderId || '',
    url: payload.url || '/shop/orders',
    tag: payload.tag || (payload.orderId ? `jesfi-order-${payload.orderId}` : 'jesfi-manager-alert'),
    timestamp: Date.now()
  });

  let sent = 0;
  let failed = 0;

  for (const user of users) {
    const expiredEndpoints = [];
    const subs = Array.isArray(user.webPushSubscriptions) ? user.webPushSubscriptions : [];

    await Promise.all(
      subs.map(async (sub) => {
        if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) return;
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              expirationTime: sub.expirationTime ?? null,
              keys: {
                p256dh: sub.keys.p256dh,
                auth: sub.keys.auth
              }
            },
            jsonPayload,
            {
              TTL: 120,
              urgency: 'high'
            }
          );
          sent += 1;
        } catch (err) {
          failed += 1;
          const status = err?.statusCode;
          if (status === 404 || status === 410) {
            expiredEndpoints.push(sub.endpoint);
          } else {
            console.warn(`[WebPush] Failed to send to user ${user._id}:`, err?.message || err);
          }
        }
      })
    );

    if (expiredEndpoints.length > 0) {
      await User.updateOne(
        { _id: user._id },
        { $pull: { webPushSubscriptions: { endpoint: { $in: expiredEndpoints } } } }
      ).catch(() => {});
    }
  }

  return { sent, failed };
}

module.exports = {
  getPublicKey,
  isEnabled,
  sendWebPushToUsers
};
