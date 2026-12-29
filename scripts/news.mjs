// Market headlines for site/data/news.json.
//
// The feed list and the RSS parser live in apps-script/SiteFeed.gs (so the
// Apps Script feed and this build share one definition); this module loads
// those pure functions with node:vm and does the fetching asynchronously.

import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const UA = 'Mozilla/5.0 (compatible; MarketPulse news reader)';

export async function loadSiteFeed() {
  const src = await readFile(new URL('../apps-script/SiteFeed.gs', import.meta.url), 'utf8');
  const ctx = vm.createContext({});
  vm.runInContext(`${src}\n;this.__api = { SITEFEED, sfParseFeed_, sfDecode_, sfIsNews_, sfOrder_ };`, ctx);
  return ctx.__api;
}

async function getText(url, timeout = 15000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(url, { headers: { 'user-agent': UA, accept: '*/*' }, signal: ctl.signal, redirect: 'follow' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.text();
  } finally { clearTimeout(t); }
}

const titleKey = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 70);

/** Fetch every feed, de-duplicate, add og:image where missing. getter(url) -> Promise<string>. */
export async function buildNews({ getter = getText, api, now = Date.now() } = {}) {
  api ||= await loadSiteFeed();
  const { SITEFEED, sfParseFeed_, sfDecode_, sfIsNews_, sfOrder_ } = api;
  const feeds = SITEFEED.FEEDS;
  const res = await Promise.allSettled(feeds.map((f) => getter(f.url)));
  const all = []; const spare = []; const seen = new Set(); const errors = [];
  res.forEach((r, i) => {
    const f = feeds[i];
    if (r.status !== 'fulfilled') { errors.push(`${f.name || f.cat}: ${r.reason?.message || r.reason}`); return; }
    const items = sfParseFeed_(r.value, f).filter((x) => sfIsNews_(x, now));
    if (!items.length) errors.push(`${f.name || f.cat}: no items`);
    let n = 0;
    for (const it of items) {
      const k = titleKey(it.title);
      if (seen.has(k)) continue;
      const x = JSON.parse(JSON.stringify(it));
      if (n < (f.max || 3)) { seen.add(k); all.push(x); n++; } else spare.push([k, x]);
    }
  });
  // If some feeds failed, top up from the others' extra stories (newest first)
  spare.sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0));
  for (const [k, x] of spare) { if (all.length >= SITEFEED.NEWS_MIN) break; if (!seen.has(k)) { seen.add(k); all.push(x); } }
  // Pictures: direct article links that came without one get their og:image
  const need = all.filter((x) => !x.image && !/news\.google\.com/.test(x.link)).slice(0, 10);
  await Promise.allSettled(need.map(async (x) => {
    const html = (await getter(x.link)).slice(0, 300000);
    const og = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
    if (og) x.image = sfDecode_(og[1]);
  }));
  sfOrder_(all);
  return { ok: true, v: 'news', fetchedAt: new Date().toISOString(), items: all.slice(0, SITEFEED.NEWS_MAX), errors };
}
