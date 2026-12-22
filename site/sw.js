// Market Pulse service worker: shows alerts sent by the server and opens the right page when tapped.
// It deliberately caches nothing, so prices on the page are never an old copy.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { d = { title: 'Market Pulse', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Market Pulse', {
    body: d.body || '', tag: d.tag || undefined, data: { url: d.url || './' },
    icon: 'assets/img/icon-192.png', badge: 'assets/img/badge-96.png',
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  // Links to the site open in the copy (GitHub Pages or Cloudflare) this phone installed
  const HOME = 'https://ericmkmarkets.github.io/nse-market-site/';
  let url = String(e.notification.data?.url || './');
  if (url.startsWith(HOME)) url = url.slice(HOME.length);
  const target = new URL(url || './', self.registration.scope);
  if (target.protocol !== 'https:' && target.origin !== self.location.origin) return;
  e.waitUntil((async () => {
    if (target.origin === self.location.origin) {
      const open = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).find((c) => c.url.startsWith(self.registration.scope));
      if (open) { try { await open.navigate(target.href); return await open.focus(); } catch { /* fall through to a new window */ } }
    }
    await self.clients.openWindow(target.href);
  })());
});
