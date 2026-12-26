/**
 * Service Worker - PWA Offline Capabilities & Fast Static Caching
 */

const CACHE_NAME = 'todo-list-v15';
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './css/style.css?v=20261226_perf',
  './js/api.js?v=20261226_perf',
  './js/auth.js?v=20261226_perf',
  './js/sound.js?v=20261226_perf',
  './js/confetti.js?v=20261226_perf',
  './js/app.js?v=20261226_perf',
  './manifest.json',
  './icons/logo_sm.jpg',
  './icons/logo_v3.jpg',
  './icons/clean_avatar_boy.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS_TO_CACHE);
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;

  const url = new URL(e.request.url);

  // Never intercept API calls or cross-origin requests (Google Fonts/GSI/etc.)
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) {
    return;
  }

  // HTML navigations: Network-First so new deployments appear immediately, fallback to cache offline
  if (e.request.mode === 'navigate' || url.pathname === '/' || url.pathname.endsWith('.html')) {
    e.respondWith(
      fetch(e.request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.ok) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(e.request, copy));
          }
          return networkResponse;
        })
        .catch(() => caches.match(e.request).then((res) => res || caches.match('./index.html')))
    );
    return;
  }

  // Static assets (CSS/JS/Icons): Stale-While-Revalidate for instant load + background freshness
  e.respondWith(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.match(e.request).then((cachedResponse) => {
        const networkPromise = fetch(e.request)
          .then((networkResponse) => {
            if (networkResponse && networkResponse.ok) {
              cache.put(e.request, networkResponse.clone());
            }
            return networkResponse;
          })
          .catch(() => cachedResponse);

        return cachedResponse || networkPromise;
      });
    })
  );
});
