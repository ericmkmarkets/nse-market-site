// Market Pulse service worker: shows alerts sent by the server and opens the right page when tapped, and keeps a copy of the page
// and its newest prices for when there is no connection. The network is always asked first, so a saved price is only ever shown
// offline; it then carries the header x-offline, and the page says which day's prices they are.
const SHELL = 'mp-shell-1'; const DATA = 'https://ericmkmarkets.github.io/nse-market-site/data/'; // the Cloudflare copy reads GitHub's files
/** the name a file is saved under, or '' for everything that is left alone */
function savedAs(r) {
  if (r.method !== 'GET') return ''; const u = new URL(r.url), home = self.registration.scope; const at = u.origin + u.pathname;
  if (r.mode === 'navigate') return at === home || at === `${home}index.html` ? home : '';
  if (at === `${home}data/latest.json` || at === `${home}data/news.json` || at === `${DATA}latest.json` || at === `${DATA}news.json`) return at;
  return at === `${home}config.js` || at === `${home}manifest.webmanifest` || (at.startsWith(`${home}assets/`) && !at.startsWith(`${home}assets/vendor/`)) ? at : '';
}
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('mp-shell-') && k !== SHELL) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', (e) => {
  const key = savedAs(e.request); if (!key) return;
  const asked = fetch(e.request).then((r) => ({ r, copy: r.status === 200 && r.type !== 'opaque' ? r.clone() : null }));
  e.waitUntil(asked.then(async ({ copy }) => { if (copy) await (await caches.open(SHELL)).put(key, copy); }).catch(() => { /* no connection, or no room */ }));
  e.respondWith(asked.then(({ r }) => r, async (err) => {
    const old = await (await caches.open(SHELL)).match(key).catch(() => null); if (!old) throw err;
    const headers = new Headers(old.headers); headers.set('x-offline', '1'); return new Response(old.body, { status: 200, headers });
  }));
});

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
