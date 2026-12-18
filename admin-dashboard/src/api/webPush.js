import { apiClient } from './client';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isWebPushSupported() {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export async function getWebPushStatus() {
  if (!isWebPushSupported()) {
    return { supported: false, permission: 'unsupported', subscribed: false };
  }
  const permission = Notification.permission;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/sw.js');
    if (!reg) return { supported: true, permission, subscribed: false };
    const sub = await reg.pushManager.getSubscription();
    return { supported: true, permission, subscribed: Boolean(sub) };
  } catch {
    return { supported: true, permission, subscribed: false };
  }
}

/**
 * Registers /sw.js, requests browser notification permission if needed,
 * subscribes to PushManager with the server's VAPID key, and saves to backend.
 */
export async function enableManagerWebPush({ requestPermission = true } = {}) {
  if (!isWebPushSupported()) {
    return { ok: false, reason: 'Browser does not support background Web Push.' };
  }

  let permission = Notification.permission;
  if (permission === 'default' && requestPermission) {
    permission = await Notification.requestPermission();
  }
  if (permission !== 'granted') {
    return { ok: false, reason: 'Notification permission was not granted.', permission };
  }

  const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;

  const keyRes = await apiClient('/notifications/web-push/vapid-public-key');
  if (!keyRes?.enabled || !keyRes?.publicKey) {
    return { ok: false, reason: 'Server Web Push (VAPID) is not configured.' };
  }

  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(keyRes.publicKey)
    });
  }

  await apiClient('/notifications/web-push/subscribe', {
    method: 'POST',
    body: JSON.stringify({ subscription: subscription.toJSON() })
  });

  return { ok: true, permission: 'granted', subscribed: true };
}

export async function sendTestWebPush() {
  return apiClient('/notifications/web-push/test', {
    method: 'POST'
  });
}
