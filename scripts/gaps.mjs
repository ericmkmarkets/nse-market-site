// Fills what the sheet's market tabs leave blank or out of date, in the cards and in the "full table" rows alike.
//
//   crypto        CoinGecko refuses Google's servers most of the time, so the sheet falls back to Yahoo with five days
//                 of prices and keeps old rows for coins Yahoo does not list under their plain ticker. This build server
//                 gets an answer, so CoinGecko's own row replaces the sheet's whenever it is newer.
//   global        TOPIX, TPEx and BSE 50 have no Yahoo symbol. TPEx publishes its closes, Eastmoney has BSE 50, and
//                 TOPIX shows the newest close in the price history. All changes count back from the price's own day.
//   everything    a missing 7-day, 30-day, year-to-date or 12-month change is worked out from data/assets history.

import '../site/assets/js/nse-days.js'; // MPDays: start of the year
const DAY = 864e5;
const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const back = (day, n) => new Date(Date.parse(day) - n * DAY).toISOString().slice(0, 10);
const eat = (t, len = 16) => new Date(new Date(t).getTime() + 3 * 36e5).toISOString().slice(0, len).replace('T', ' ');
const pctOf = (a, b) => (isNum(a) && b > 0 ? +((a / b - 1) * 100).toFixed(4) : null);
const num = (v, dp) => v.toLocaleString('en-US', { minimumFractionDigits: Math.min(2, dp), maximumFractionDigits: dp });
const money = (v) => (isNum(v) ? num(v, Math.abs(v) >= 1000 ? 2 : Math.abs(v) >= 0.01 ? 4 : 8) : '');
const signed = (v) => (isNum(v) ? `${v > 0 ? '+' : ''}${v.toFixed(2)}` : '');
const COL = { pct7d: /^(7d|1w) %$/i, m1: /^(30d|1m) %$/i, ytd: /^ytd %$/i, y1: /^1y %$/i };

/** Last close on or before `day`; none if the closest one is more than `slack` days older than that. */
export function closeAt(h, day, slack = 6) {
  let i = h.d.length - 1; while (i >= 0 && h.d[i] > day) i--;
  return i >= 0 && h.d[i] >= back(day, slack) ? h.c[i] : null;
}
/** Changes in percent of `price` on `day` against a history {d, c}. */
export function changes(h, price, day) {
  const at = (d, slack) => pctOf(price, closeAt(h, d, slack)); const year = globalThis.MPDays.yearStart(day); // none until the new year has a price
  return { pct7d: at(back(day, 7)), m1: at(back(day, 30)), ytd: year ? at(year) : null, y1: at(back(day, 365)) };
}

/** The table row behind a card, with setters by column name. */
function rowOf(section, q) {
  for (const t of section.tables || []) {
    const at = (re) => t.headers.findIndex((h) => re.test(h));
    const n = at(/^(index|name)$/i), s = at(/^symbol$/i);
    if (n < 0) continue;
    const r = t.rows.find((x) => x[n] === q.name && (s < 0 || !q.symbol || x[s] === q.symbol));
    if (r) return { set: (re, v) => { const i = at(re); if (i >= 0) r[i] = v; }, get: (re) => r[at(re)] || '' };
  }
  return { set() {}, get: () => '' };
}

// ---------- crypto ----------
export const coinGeckoUrl = 'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=50&page=1&sparkline=true&price_change_percentage=24h,7d,30d,1y';

/** Puts CoinGecko's rows over older ones. Returns how many coins were replaced. */
export function applyCoins(section, coins, now = Date.now()) {
  const live = section.quotes.find((q) => q.kes > 0 && q.price > 1000) || section.quotes.find((q) => q.kes > 0 && q.price > 0);
  const usdKes = live ? live.kes / live.price : null; let n = 0;
  for (const q of section.quotes) {
    const c = coins.find((x) => String(x.symbol).toUpperCase() === q.symbol); const stale = /stale/i.test(q.status || '');
    if (!c || !(c.current_price > 0) || !Number.isFinite(Date.parse(c.last_updated))) continue;
    // the same ticker can belong to another coin: the price must fit, loosely if the sheet's is a day or more old
    if (q.price > 0 && Math.abs(c.current_price / q.price - 1) > (stale ? 0.4 : 0.1)) continue;
    const time = eat(c.last_updated); if (q.time && time < q.time) continue;
    const row = rowOf(section, q); const g = (k) => (isNum(c[k]) ? c[k] : null);
    const p = c.current_price; const ch = (k) => g(`price_change_percentage_${k}_in_currency`);
    const all = c.sparkline_in_7d?.price || []; const spark = all.filter((v, i) => isNum(v) && (i % 4 === 0 || i === all.length - 1)).map((v) => +v.toPrecision(7));
    const status = now - Date.parse(c.last_updated) <= 45 * 6e4 ? 'Live' : 'Stale';
    const put = (k, v) => { if (isNum(v)) q[k] = v; else delete q[k]; };
    Object.assign(q, { price: p, time, status });
    put('pct', ch('24h') ?? g('price_change_percentage_24h')); put('pct7d', ch('7d')); delete q.ytd; // the year to date comes from the history
    if (g('market_cap') > 0) q.mcap = c.market_cap;
    if (usdKes) q.kes = +(p * usdKes).toFixed(2);
    if (spark.length > 1) q.spark = spark;
    row.set(/^price \(usd\)$/i, money(p)); row.set(/^change % 24h$/i, signed(q.pct)); row.set(COL.pct7d, signed(q.pct7d)); row.set(COL.m1, signed(ch('30d'))); row.set(COL.y1, signed(ch('1y'))); row.set(COL.ytd, '');
    for (const [re, k] of [[/^market cap/i, 'market_cap'], [/^volume 24h/i, 'total_volume'], [/^circulating/i, 'circulating_supply']]) if (g(k) > 0) row.set(re, num(c[k], 0));
    for (const [re, k] of [[/^high 24h$/i, 'high_24h'], [/^low 24h$/i, 'low_24h'], [/^ath \(usd\)$/i, 'ath']]) if (g(k) > 0) row.set(re, money(c[k]));
    row.set(/^from ath %$/i, signed(g('ath_change_percentage')));
    if (usdKes) row.set(/^price \(kes\)$/i, num(q.kes, 2));
    row.set(/^market time/i, time); row.set(/^status$/i, status); row.set(/^source$/i, 'CoinGecko'); row.set(/^last updated/i, eat(now, 19)); row.set(/^spark/i, (q.spark || []).join(','));
    n++;
  }
  return n;
}

/** CoinGecko did not answer: a row this site already showed beats an older one from the sheet, for up to a day. */
export function keepNewer(section, prev, now = Date.now()) {
  let n = 0;
  section.quotes.forEach((q, i) => {
    const o = prev?.quotes?.find((x) => x.symbol === q.symbol && x.name === q.name);
    if (!o?.time || !(o.time > (q.time || '')) || o.time < eat(now - DAY)) return;
    const stale = o.time < eat(now - 45 * 6e4); section.quotes[i] = { ...o, status: stale ? 'Stale' : o.status };
    for (const t of section.tables || []) {
      const old = prev.tables?.find((x) => x.name === t.name && x.headers.join() === t.headers.join()); const s = t.headers.indexOf('Symbol'), st = t.headers.indexOf('Status');
      const was = old?.rows.find((r) => r[s] === q.symbol); const k = t.rows.findIndex((r) => r[s] === q.symbol);
      if (s >= 0 && was && k >= 0) { t.rows[k] = [...was]; if (stale && st >= 0) t.rows[k][st] = 'Stale'; }
    }
    n++;
  });
  return n;
}

// ---------- indices without a Yahoo symbol ----------
export const INDEX_FEEDS = {
  'TPEx Index': { source: 'Taipei Exchange', url: 'https://www.tpex.org.tw/openapi/v1/tpex_index',
    parse: (j) => j.map((r) => [String(r.Date).replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3'), Number(r.Close)]) },
  'BSE 50 (Beijing)': { source: 'Eastmoney', url: 'https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=0.899050&fields1=f1,f2,f3&fields2=f51,f52,f53,f54,f55&klt=101&fqt=0&end=20500101&lmt=30',
    parse: (j) => (j.data?.code === '899050' ? j.data.klines : []).map((k) => k.split(',')).map((k) => [k[0], Number(k[2])]) },
};
/** Recent closes {series id: {day: close}} of the indices the sheet has no live source for. */
export async function indexCloses(section, { getJSON, warn = () => {} }) {
  const out = {};
  await Promise.all((section?.quotes || []).filter((q) => !q.symbol && INDEX_FEEDS[q.name]).map(async (q) => {
    const f = INDEX_FEEDS[q.name];
    try {
      const rows = f.parse(await getJSON(f.url, { timeout: 15000 })).filter(([d, c]) => /^\d{4}-\d\d-\d\d$/.test(d) && c > 0 && (!(q.price > 0) || Math.abs(c / q.price - 1) < 0.4));
      if (rows.length) out[`q:${q.name}`] = Object.fromEntries(rows); else warn(`${q.name}: no closes from ${f.source}`);
    } catch (e) { warn(`${q.name}: ${e.message}`); }
  }));
  return out;
}

/** Newest close of the history for an index without a live source, with its changes counted from that day. */
export function applyClose(section, q, h) {
  const i = h.d.length - 1; const day = h.d[i], price = h.c[i];
  if (i < 1 || (q.day && day < q.day)) return false;
  const row = rowOf(section, q); const prev = h.c[i - 1]; const newer = day !== q.day; const r2 = (v) => String(+v.toFixed(2));
  const ch = changes(h, price, day);
  Object.assign(q, { price: +price.toFixed(2), day, pct: +pctOf(price, prev).toFixed(2) });
  for (const k of ['pct7d', 'ytd']) if (isNum(ch[k])) q[k] = +ch[k].toFixed(2); else delete q[k];
  row.set(/^last$/i, r2(price)); row.set(/^change$/i, r2(price - prev)); row.set(/^change %$/i, String(q.pct)); row.set(/^prev close$/i, r2(prev)); row.set(/^price date$/i, day);
  for (const k of Object.keys(COL)) row.set(COL[k], isNum(ch[k]) ? r2(ch[k]) : '');
  const year = h.c.filter((_, k) => h.d[k] >= back(day, 365)); row.set(/^52w high$/i, r2(Math.max(...year))); row.set(/^52w low$/i, r2(Math.min(...year)));
  if (newer) { for (const re of [/^open$/i, /^high$/i, /^low$/i]) row.set(re, ''); }
  row.set(/^note$/i, INDEX_FEEDS[q.name] ? `daily close, ${INDEX_FEEDS[q.name].source}` : 'last stored close (no free live source found)');
  return true;
}

// ---------- blanks ----------
/** Fills only what is missing. `h` = {d, c} oldest first. Returns true if anything was filled. */
export function fillBlanks(section, q, h) {
  const day = q.day || String(q.time || '').slice(0, 10);
  if (!h?.d?.length || !isNum(q.price) || !/^\d{4}-\d\d-\d\d$/.test(day)) return false;
  const row = rowOf(section, q); const ch = changes(h, q.price, day); let hit = false;
  for (const k of Object.keys(COL)) {
    if (!isNum(ch[k])) continue;
    if ((k === 'pct7d' || k === 'ytd') && !isNum(q[k])) { q[k] = ch[k]; hit = true; }
    if (row.get(COL[k]) === '') { row.set(COL[k], signed(ch[k])); hit = true; }
  }
  // a line of a handful of points says little: a month of closes for commodities, a week for coins
  const want = section.tables?.some((t) => /crypto/i.test(t.name)) ? 8 : 30;
  if (q.spark && q.spark.length < 8) {
    const past = h.c.filter((_, i) => h.d[i] < day && h.d[i] >= back(day, 60)).slice(1 - want);
    if (past.length >= q.spark.length) { q.spark = [...past, q.price]; row.set(/^spark/i, q.spark.join(',')); hit = true; }
  }
  return hit;
}

/** After the history is built. history(id) -> {d, c} or null. */
export async function fillFromHistory(S, history) {
  const n = { closes: 0, filled: 0 };
  for (const q of S.global?.quotes || []) if (!q.symbol) { const h = await history(`q:${q.name}`); if (h && applyClose(S.global, q, h)) n.closes++; }
  for (const [k, pre] of [['commodities', 'q'], ['crypto', 'crypto']]) for (const q of S[k]?.quotes || []) {
    if (isNum(q.pct7d) && isNum(q.ytd) && !(q.spark?.length < 8)) continue;
    const h = await history(`${pre}:${q.symbol || q.name}`); if (h && fillBlanks(S[k], q, h)) n.filled++;
  }
  return n;
}
