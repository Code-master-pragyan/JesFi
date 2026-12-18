/* JesFi Manager Dashboard Service Worker — Background & Closed-Tab Order Alerts */

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    try {
      data = { body: event.data ? event.data.text() : 'New order received.' };
    } catch {
      data = {};
    }
  }

  const title = data.title || 'New JesFi Order';
  const options = {
    body: data.body || 'A customer placed a new order.',
    icon: '/branding/jesfi-logo.png',
    badge: '/branding/jesfi-logo.png',
    tag: data.tag || (data.orderId ? `jesfi-order-${data.orderId}` : 'jesfi-manager-alert'),
    renotify: true,
    requireInteraction: true,
    silent: false,
    vibrate: [300, 120, 300, 120, 400],
    data: {
      url: data.url || '/shop/orders',
      orderId: data.orderId || ''
    }
  };

  event.waitUntil(
    (async () => {
      await self.registration.showNotification(title, options);
      // Notify any open manager tabs so they can refresh / chime if needed
      const clientList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of clientList) {
        client.postMessage({
          type: 'JESFI_PUSH_ORDER',
          orderId: data.orderId || '',
          title,
          body: options.body
        });
      }
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = event.notification?.data?.url || '/shop/orders';

  event.waitUntil(
    (async () => {
      const clientList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of clientList) {
        if ('focus' in client) {
          await client.focus();
          if ('navigate' in client && !client.url.includes('/shop/orders')) {
            await client.navigate(targetUrl);
          }
          return;
        }
      }
      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })()
  );
});
