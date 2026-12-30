// The offline copy (site/sw.js): the network always comes first; the saved copy is used only when there is no connection, and says so.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const code = readFileSync(new URL('../site/sw.js', import.meta.url), 'utf8');
const SCOPE = 'https://site.example/app/';
function worker() {
  const on = {}, stores = new Map(); const net = { up: true, calls: [], reply: (u) => new Response(`net ${u}`, { headers: { 'content-type': 'text/plain' } }) };
  const caches = { open: async (n) => { if (!stores.has(n)) stores.set(n, new Map()); const m = stores.get(n); return { put: async (k, r) => { m.set(String(k.url || k), new Response(await r.arrayBuffer(), { status: r.status, headers: r.headers })); }, match: async (k) => m.get(String(k.url || k))?.clone(), keys: async () => [...m.keys()] }; }, keys: async () => [...stores.keys()], delete: async (n) => stores.delete(n) };
  const self = { addEventListener: (t, f) => { on[t] = f; }, skipWaiting: () => {}, clients: { claim: async () => {} }, registration: { scope: SCOPE, showNotification: async () => {} }, location: new URL(`${SCOPE}sw.js`) };
  vm.runInNewContext(code, { self, caches, URL, Response, Headers, Date, console, fetch: async (r) => { net.calls.push(r.url); if (!net.up) throw new TypeError('no network'); return net.reply(r.url); } });
  const ask = async (url, o = {}) => { let out; const waits = []; on.fetch({ request: { url, method: 'GET', mode: 'cors', ...o }, respondWith: (p) => { out = p; }, waitUntil: (p) => waits.push(p) }); if (!out) return null; const r = await Promise.resolve(out).catch((e) => e); await Promise.all(waits); return r; };
  return { on, net, stores, ask };
}
{ // online: always the network's answer, never the stored one
  const w = worker(); let n = 0; w.net.reply = () => new Response(`v${++n}`);
  assert.equal(await (await w.ask(`${SCOPE}assets/js/app.js`)).text(), 'v1'); assert.equal(await (await w.ask(`${SCOPE}assets/js/app.js`)).text(), 'v2');
  w.net.up = false; assert.equal(await (await w.ask(`${SCOPE}assets/js/app.js`)).text(), 'v2');
}
{ // the prices: asked for with a new number each time, found again without it, and marked as a saved copy
  const w = worker(); w.net.reply = () => new Response('{"a":1}', { headers: { 'content-type': 'application/json' } });
  const r = await w.ask(`${SCOPE}data/latest.json?t=1`); assert.equal(r.headers.get('x-offline'), null);
  w.net.up = false; const s = await w.ask(`${SCOPE}data/latest.json?t=2`); assert.equal(s.headers.get('x-offline'), '1'); assert.deepEqual(await s.json(), { a: 1 });
  const g = worker(); await g.ask('https://ericmkmarkets.github.io/nse-market-site/data/latest.json?t=1'); g.net.up = false; assert.equal((await g.ask('https://ericmkmarkets.github.io/nse-market-site/data/latest.json?t=9')).status, 200); // the Cloudflare copy reads GitHub's file
}
{ // the page itself, whatever is behind the question mark
  const w = worker(); await w.ask(SCOPE, { mode: 'navigate' }); w.net.up = false; assert.equal((await w.ask(`${SCOPE}?source=pwa`, { mode: 'navigate' })).status, 200);
}
{ // an error page is passed on but not kept; nothing saved means the failure is passed on too
  const w = worker(); w.net.reply = () => new Response('gone', { status: 503 }); assert.equal((await w.ask(`${SCOPE}data/latest.json?t=1`)).status, 503); w.net.up = false; assert.ok((await w.ask(`${SCOPE}data/latest.json?t=2`)) instanceof TypeError);
}
{ // left alone: other sites, history files, accounts, anything that is not a plain read
  const w = worker(); for (const [u, o] of [['https://gxevlmvpeydjoxwcyxuk.supabase.co/rest/v1/x'], [`${SCOPE}data/history/SCOM.json?v=1`], [`${SCOPE}assets/vendor/big.js`], [`${SCOPE}assets/js/app.js`, { method: 'POST' }], ['https://script.google.com/macros/s/x/exec']]) assert.equal(await w.ask(u, o), null, u);
}
{ // older copies are cleared, other caches on the same address are not touched
  const w = worker(); w.stores.set('mp-shell-0', new Map()); w.stores.set('someone-else', new Map()); let p; w.on.activate({ waitUntil: (x) => { p = x; } }); await p; assert.ok(!w.stores.has('mp-shell-0') && w.stores.has('someone-else'));
}
console.log('offline copy: ok');
