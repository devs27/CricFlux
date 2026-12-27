/* CricFlux service worker.
 * - Precaches the app shell.
 * - Caches ONLY public, unauthenticated GET snapshots (match, scorecard, stats) for the offline scorecard.
 *   Requests carrying an Authorization header, and every non-GET request, are never cached.
 * - Shows wicket push notifications. */
const SHELL = 'cricflux-shell-v1';
const DATA = 'cricflux-data-v1';
const PUBLIC_API = /\/api\/matches\/demo(\/scorecard|\/stats|\/commentary)?(\?.*)?$/;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(['/', '/icon.svg', '/manifest.webmanifest'])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => ![SHELL, DATA].includes(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.pathname.startsWith('/ws')) return;
  if (url.pathname.startsWith('/api/')) {
    if (req.headers.has('authorization') || !PUBLIC_API.test(url.pathname + url.search)) return; // never cache private data
    e.respondWith(
      fetch(req).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(DATA).then((c) => c.put(req, copy)); } return res; })
        .catch(() => caches.match(req).then((hit) => hit || new Response(JSON.stringify({ error: { code: 'OFFLINE', message: 'You are offline' } }), { status: 503, headers: { 'Content-Type': 'application/json' } }))),
    );
    return;
  }
  if (url.origin !== location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match('/')));
    return;
  }
  e.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => { if (res.ok && /\.(js|css|woff2?|svg|png)$/.test(url.pathname)) { const copy = res.clone(); caches.open(SHELL).then((c) => c.put(req, copy)); } return res; })),
  );
});

self.addEventListener('push', (e) => {
  let data = { title: 'Wicket!', body: 'A wicket has fallen.', url: '/app' };
  try { data = { ...data, ...e.data.json() }; } catch { /* default payload */ }
  e.waitUntil(self.registration.showNotification(data.title, { body: data.body, icon: '/icon-192.png', badge: '/icon-192.png', tag: 'cricflux-wicket', data: { url: data.url } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.openWindow((e.notification.data && e.notification.data.url) || '/app'));
});
