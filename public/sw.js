'use strict';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(clients.claim()));

self.addEventListener('push', (e) => {
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    if (list.some((c) => c.visibilityState === 'visible')) return null;
    return registration.showNotification('Mithun84', {
      body: 'A friend wants to chat. Tap to open.',
      icon: '/icon.png', tag: 'friend-request', renotify: true, vibrate: [200, 100, 200]
    });
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true })
    .then((list) => (list.length ? list[0].focus() : clients.openWindow('/'))));
});
