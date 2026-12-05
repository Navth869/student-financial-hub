// Task 5.4: offline caching for the static export.
// Pages: network first, fall back to cache when offline. Static assets: cache first.
const CACHE = 'finhub-v1';
const PRECACHE = ['/', '/manifest.webmanifest', '/icon-192x192.png', '/icon-512x512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;

  const save = (response) => {
    if (response.ok) {
      const copy = response.clone();
      caches.open(CACHE).then((c) => c.put(request, copy));
    }
    return response;
  };

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then(save).catch(() => caches.match(request).then((r) => r || caches.match('/'))));
  } else {
    event.respondWith(caches.match(request).then((cached) => cached || fetch(request).then(save)));
  }
});

// Clicking a payment alert opens the app
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window' }).then((wins) => (wins[0] ? wins[0].focus() : self.clients.openWindow('/'))));
});
