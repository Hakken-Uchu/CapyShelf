/* CapyShelf PWA — service worker prudent : network-first partout,
   jamais de version périmée quand le réseau répond.
   Les 1 000 covers (/covers/) ne sont volontairement pas mises en cache. */
const CACHE = 'capyshelf-v1';
const SHELL = [
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Cross-origin (Supabase…) : on ne touche à rien.
  if (url.origin !== self.location.origin) return;
  // Covers de boîtes : réseau direct, aucun cache agressif.
  if (url.pathname.startsWith('/covers/')) return;

  // Network-first : le réseau d'abord, le cache seulement en secours hors-ligne.
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request, { ignoreSearch: true });
        if (cached) return cached;
        if (request.mode === 'navigate') return caches.match('/');
        return Response.error();
      })
  );
});
