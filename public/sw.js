/* Itinera — service worker V6 (mode hors-ligne, fond partagé geodata).
 *
 * Stratégies :
 * - /basemap/*              → cache-first (assets vectoriels/glyphs/sprites immuables et versionnés)
 * - /api/*                  → network-first, fallback cache (données fraîches si réseau)
 * - assets Vite (JS/CSS)    → stale-while-revalidate (app shell)
 * - navigation              → network-first, fallback sur / (SPA offline)
 */
const CACHE_APP = 'itinera-app-v1';
const CACHE_API = 'itinera-api-v1';
const CACHE_TILES = 'itinera-basemap-v2';

const APP_SHELL = ['/', '/index.html', '/manifest.webmanifest', '/src/assets/itinera.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_APP).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => ![CACHE_APP, CACHE_API, CACHE_TILES].includes(key))
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;

  // Fond geodata hors-ligne : cache-first (les plages Range et assets versionnés sont immuables).
  if (url.pathname.startsWith('/basemap/')) {
    event.respondWith(
      caches.match(event.request, { cacheName: CACHE_TILES }).then(
        (cached) =>
          cached ??
          fetch(event.request).then((response) => {
            if (response.ok || response.status === 206) {
              const clone = response.clone();
              caches.open(CACHE_TILES).then((cache) => cache.put(event.request, clone));
            }
            return response;
          }),
      ),
    );
    return;
  }

  // API : network-first, fallback cache pour relire hors-ligne.
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response.ok) {
            const clone = response.clone();
            caches.open(CACHE_API).then((cache) => cache.put(event.request, clone));
          }
          return response;
        })
        .catch(() => caches.match(event.request, { cacheName: CACHE_API })),
    );
    return;
  }

  // Navigation SPA : network-first, fallback sur la coquille.
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request).catch(() => caches.match('/index.html', { cacheName: CACHE_APP })),
    );
    return;
  }

  // Assets statiques : stale-while-revalidate.
  event.respondWith(
    caches.match(event.request, { cacheName: CACHE_APP }).then(
      (cached) =>
        cached ??
        fetch(event.request).then((response) => {
          if (response.ok) {
            const clone = response.clone();
            caches.open(CACHE_APP).then((cache) => cache.put(event.request, clone));
          }
          return response;
        }),
    ),
  );
});
