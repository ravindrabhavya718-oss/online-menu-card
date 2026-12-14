const CACHE_VERSION = 'rk-restaurant-static-v1';
const STATIC_ASSETS = [
  '/',
  '/offline.html',
  '/favicon.svg',
  '/manifest.webmanifest',
  '/icons/icon-192.svg',
  '/icons/icon-512.svg',
  '/icons/maskable-512.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(STATIC_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

/**
 * SECURITY & FINANCIAL INTEGRITY RULE:
 * Never cache or fake responses for Supabase REST, Auth, Realtime, Edge Functions,
 * or any mutating POST/PUT/PATCH/DELETE requests. Offline mode must NEVER confirm
 * orders, bills, or payments.
 */
function isFinancialOrDynamicEndpoint(url, method) {
  if (method !== 'GET') return true;
  const path = url.pathname;
  if (
    path.startsWith('/rest/') ||
    path.startsWith('/functions/') ||
    path.startsWith('/auth/') ||
    path.startsWith('/realtime/') ||
    path.startsWith('/storage/')
  ) {
    return true;
  }
  if (url.hostname.includes('supabase.co') || url.hostname.includes('razorpay.com')) {
    return true;
  }
  return false;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (isFinancialOrDynamicEndpoint(url, request.method)) {
    // Strictly network-only for all API, order, payment, and auth traffic
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const cachedOffline = await caches.match('/offline.html');
        return cachedOffline || new Response('Offline — connection required for live dining actions.', { status: 503 });
      })
    );
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            if (response && response.ok && response.type === 'basic') {
              const copy = response.clone();
              caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => cached);
        return cached || networkFetch;
      })
    );
  }
});
