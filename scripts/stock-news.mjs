// Headlines per NSE company -> site/data/stock-news.json, read by the alerts function.
// Google News refuses the database host, but answers GitHub's runners, so the build fetches them.
// Companies are searched a few at a time and the list is refreshed at most every 25 minutes.
import { mkdir, writeFile } from 'node:fs/promises';
import { mergeNews, NEWS_WORDS, newsUrl, parseRss } from '../supabase/functions/alerts/rules.js';

const OUT = process.env.STOCK_NEWS_OUT || 'site/data/stock-news.json';
const PAGES_URL = (process.env.PAGES_URL || '').replace(/\/$/, '');
const get = async (url) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; MarketPulse news reader)' } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
};

export async function buildStockNews({ prev = null, now = Date.now(), getter = get, pause = 400 } = {}) {
  if (prev?.fetchedAt && now - Date.parse(prev.fetchedAt) < 25 * 60e3) return prev;
  const syms = Object.keys(NEWS_WORDS); const found = []; const errors = [];
  for (let i = 0; i < syms.length; i += 7) {
    try { found.push(...parseRss(await getter(newsUrl(syms.slice(i, i + 7))))); } catch (e) { errors.push(`${syms[i]}+: ${e.message}`); }
    if (pause) await new Promise((r) => setTimeout(r, pause));
  }
  const items = {};
  for (const s of syms) { const l = mergeNews(prev?.items?.[s], s, found, now); if (l.length) items[s] = l; }
  // If every search failed, keep the old time so that the next build tries again
  const failed = errors.length >= Math.ceil(syms.length / 7);
  return { fetchedAt: failed ? prev?.fetchedAt || null : new Date(now).toISOString(), items, errors };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let prev = null;
  if (PAGES_URL) { try { prev = JSON.parse(await get(`${PAGES_URL}/data/stock-news.json?ts=${Date.now()}`)); } catch {} }
  const out = await buildStockNews({ prev });
  await mkdir(OUT.replace(/\/[^/]*$/, ''), { recursive: true });
  await writeFile(OUT, JSON.stringify(out));
  const n = Object.values(out.items).reduce((a, l) => a + l.length, 0);
  console.log(`::notice title=Stock news::${n} headlines for ${Object.keys(out.items).length} companies (${out.fetchedAt || 'none yet'})${out.errors?.length ? ` | errors: ${out.errors.join('; ')}` : ''}`);
}
