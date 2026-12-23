/*
 * Offline support. Fast mode runs entirely in the browser, so once the pages
 * and their chunks are cached the solver works with no network at all.
 *
 *  - /_next/static/* is content-hashed, so cache-first is always correct.
 *  - Everything else (pages, and the prefetch payloads Next fetches for links)
 *    is network-first, falling back to the cached copy offline. A cached
 *    payload from an old deploy names old chunks, and loading those into a
 *    newer page mixes two builds and crashes it.
 *  - The solver API is never cached: it is cross-origin in production, and a
 *    same-origin /api is skipped explicitly.
 *
 * shortcut: one fixed cache name, so chunks from old deploys accumulate until
 * the user clears site data. Bump CACHE when that starts to matter, or switch
 * to a build-time precache manifest.
 */
const CACHE = 'kubrick-v2';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// The first visit loads its chunks before this worker exists, so the page
// sends the URLs it already fetched and they are cached here.
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'cache-urls') return;
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      Promise.all(event.data.urls.map((url) => cache.add(url).catch(() => {})))
    )
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(caches.match(request).then((cached) => cached || fetchAndCache(request, request)));
    return;
  }

  const page = request.mode === 'navigate';
  event.respondWith(
    fetchAndCache(request, page ? url.pathname : request)
      // ignoreSearch so a shared /solve?s=... link still opens offline.
      .catch(async () => (await caches.match(request, { ignoreSearch: page })) || Response.error())
  );
});

async function fetchAndCache(request, key) {
  const response = await fetch(request);
  // An error page must not replace the working offline copy.
  if (response.ok) {
    const copy = response.clone();
    caches.open(CACHE).then((cache) => cache.put(key, copy));
  }
  return response;
}
