// Central Bank of Kenya statistics, read from centralbank.go.ke's public data endpoint.
//
// The CBK pages are behind a firewall that answers cloud servers (GitHub runners included)
// with HTTP 307 and a "You are being redirected" JavaScript page, so the old home-page scrape
// never worked from Actions. The statistics tables on the site are served by a public
// WordPress AJAX endpoint (action=statistics_datatable, one post_id per table, no key), which
// answers runners normally, so the build reads that. Anything that only exists on the HTML
// pages (KESONIA box, indicative FX rates) comes from the Google Sheet instead, where
// apps-script/CbkFeeds.gs fetches it from Google's servers.

const BASE = 'https://centralbank.go.ke';
const UA = 'Mozilla/5.0 (compatible; nse-market-site/1.0; +https://ericmkmarkets.github.io/nse-market-site/)';

export const CBK_TABLES = {
  cbr: { id: 15360, cols: ['date', 'rate'] },
  tbills: { id: 16267, cols: ['date', 'issue', 'tenor', 'rate'] },
  bonds: { id: 15318, cols: ['date', 'issue', 'isin', 'tenor', 'amount', 'maturity', 'coupon', 'ytm'] },
  inflation: { id: 15329, cols: ['year', 'month', 'annualAvg', 'yoy'], monthly: true },
  bankRates: { id: 16369, cols: ['year', 'month', 'deposit', 'savings', 'lending', 'overdraft'], monthly: true },
  remittances: { id: 15312, cols: ['year', 'month', 'northAmerica', 'europe', 'rest', 'total'], monthly: true },
  gdpQuarterly: { id: 38909, cols: ['year', 'quarter', 'gdp', 'growth'] },
  trade: { id: 15357, cols: ['year', 'month', 'commercialImports', 'govImports', 'imports', 'domesticExports', 'reExports', 'exports', 'balance'], monthly: true },
};

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const strip = (s) => String(s ?? '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\u2014|&mdash;/g, '').trim();
export const num = (s) => { const t = strip(s).replace(/,/g, ''); if (!t || !/^-?\d*\.?\d+(e[+-]?\d+)?$/i.test(t)) return null; return parseFloat(t); };
/** "21/12/2026" (CBK writes day first) -> "2026-12-21" */
export const dmy = (s) => { const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(strip(s)); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : ''; };
const ym = (y, mon) => { const i = MONTHS.indexOf(String(mon).trim().toLowerCase()); return i < 0 ? '' : `${y}-${String(i + 1).padStart(2, '0')}`; };

async function post(fetchImpl, body, timeout = 20000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetchImpl(`${BASE}/wp-admin/admin-ajax.php`, {
      method: 'POST', body, signal: ctl.signal,
      headers: { 'user-agent': UA, accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8' },
    });
    const txt = await r.text();
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return txt;
  } catch (e) {
    if (e?.cause) e.message = `${e.message}: ${e.cause.code || ''} ${e.cause.message || ''}`.trim();
    throw e;
  } finally { clearTimeout(t); }
}

/** Raw rows of one statistics table, straight from the endpoint. order: true = first column, newest first, or [[column, 'asc'|'desc'], ...]. */
export async function cbkRows(id, { fetchImpl = fetch, length = 60, start = 0, order = true, thenBy = false } = {}) {
  const p = new URLSearchParams({ action: 'statistics_datatable', post_id: String(id), draw: '1', start: String(start), length: String(length) });
  const sort = Array.isArray(order) ? order : [...(order ? [[0, 'desc']] : []), ...(thenBy ? [[1, 'desc']] : [])];
  sort.forEach(([col, dir], i) => { p.set(`order[${i}][column]`, String(col)); p.set(`order[${i}][dir]`, dir); });
  const txt = await post(fetchImpl, p.toString());
  let j; try { j = JSON.parse(txt); } catch { throw new Error(`not JSON (${txt.slice(0, 60).replace(/\s+/g, ' ')})`); }
  if (!Array.isArray(j?.data)) throw new Error('no data');
  return j.data;
}

/** One statistics table, newest first. */
export async function cbkTable(key, { fetchImpl = fetch, length = 60 } = {}) {
  const T = CBK_TABLES[key];
  return parseTable(key, await cbkRows(T.id, { fetchImpl, length, thenBy: !!T.monthly || key === 'gdpQuarterly' }));
}

/** Raw DataTables rows -> objects with ISO dates and numbers, newest first. */
export function parseTable(key, data) {
  const T = CBK_TABLES[key];
  const rows = data.map((r) => {
    const o = {};
    T.cols.forEach((c, i) => { o[c] = r[i]; });
    if ('date' in o) o.date = dmy(o.date);
    if ('maturity' in o) o.maturity = dmy(o.maturity);
    if (T.monthly) o.date = ym(strip(o.year), strip(o.month));
    if (key === 'gdpQuarterly') o.date = `${strip(o.year)}-${strip(o.quarter)}`;
    for (const c of T.cols) if (!['date', 'issue', 'isin', 'maturity', 'year', 'month', 'quarter'].includes(c)) o[c] = num(o[c]);
    if ('issue' in o) o.issue = strip(o.issue);
    if ('isin' in o) o.isin = strip(o.isin);
    delete o.year; delete o.month; delete o.quarter;
    return o;
  }).filter((o) => o.date);
  return rows.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

const firstWith = (rows, k) => rows.find((r) => r[k] !== null && r[k] !== undefined);
const nextWith = (rows, r, k) => rows.slice(rows.indexOf(r) + 1).find((x) => x[k] !== null && x[k] !== undefined);

/** All CBK tables the site uses. A failed table is listed in errors; the rest still comes back. */
export async function buildCbk({ fetchImpl = fetch, log = () => {}, auctionRows = [], checkBills = null } = {}) {
  const errors = []; const T = {};
  for (const [key, length] of [['tbills', 240], ['bonds', 60], ['cbr', 30], ['inflation', 36], ['bankRates', 36], ['remittances', 24], ['gdpQuarterly', 12], ['trade', 24]]) {
    try { T[key] = await cbkTable(key, { fetchImpl, length }); log(`cbk ${key}: ${T[key].length} rows`); }
    catch (e) { errors.push(`${key}: ${e.message}`); }
  }
  const notices = await correctBills(T, checkBills);
  return { fetchedAt: new Date().toISOString(), errors, tables: Object.keys(T).length, ...shapeCbk(T, { auctionRows, notices }) };
}
/** Lets the weekly result notices (bills.mjs) correct the T-bill rows of T; returns the notices known. */
export async function correctBills(T, checkBills) {
  if (!checkBills || !T.tbills?.length) return null;
  const r = await checkBills(T.tbills); T.tbills = r.rows; return r.notices;
}

/** Pure: parsed tables -> {tbills, bonds, indicators}. Also used for the sheet's CBK_* tabs. */
export function shapeCbk(T, { today = new Date().toISOString().slice(0, 10), auctionRows = [], notices = null } = {}) {
  // CBK's bond table lags its own result notices by months, so rows from the notices (auctions.mjs) win
  if (auctionRows.length) {
    const have = new Set(auctionRows.map((b) => `${b.issue}|${b.date}`));
    T = { ...T, bonds: [...auctionRows, ...(T.bonds || []).filter((b) => !have.has(`${b.issue}|${b.date}`))].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)) };
  }
  const out = {};
  // ---- T-bills: latest auction per tenor + weekly history ----
  if (T.tbills?.length) {
    const tenors = [91, 182, 364];
    const latest = tenors.map((t) => {
      const rs = T.tbills.filter((r) => r.tenor === t && r.rate !== null);
      return rs[0] ? { tenor: t, rate: rs[0].rate, prev: rs[1]?.rate ?? null, prevDate: rs[1]?.date || '', chgBp: rs[1] ? Math.round((rs[0].rate - rs[1].rate) * 100) : null, date: rs[0].date, issue: rs[0].issue } : null;
    }).filter(Boolean);
    const dates = [...new Set(T.tbills.map((r) => r.date))].sort().slice(-60);
    const series = Object.fromEntries(tenors.map((t) => [`t${t}`, dates.map((d) => T.tbills.find((r) => r.date === d && r.tenor === t)?.rate ?? null)]));
    out.tbills = { latest, history: { dates, ...series }, ...(notices ? { notices } : {}) };
  }
  // ---- Treasury bonds: recent auctions + a yield curve ----
  if (T.bonds?.length) {
    const recent = T.bonds.slice(0, 40);
    // one point per bond (newest auction of each ISIN within 18 months of the latest bond auction),
    // placed at its remaining life: a reopened 25-year bond with 17 years left sits at 17
    const newest = T.bonds[0].date;
    const cutoff = new Date(Date.parse(newest) - 548 * 864e5).toISOString().slice(0, 10);
    const pts = new Map();
    for (const b of T.bonds) {
      if (b.ytm === null || !b.maturity || b.maturity <= today || b.date < cutoff) continue;
      const k = b.issue || b.isin; // CBK's table has a few wrong ISINs
      if (!pts.has(k) || pts.get(k).date < b.date) pts.set(k, { years: +((Date.parse(b.maturity) - Date.parse(b.date)) / (365.25 * 864e5)).toFixed(1), ytm: b.ytm, date: b.date, issue: b.issue, coupon: b.coupon });
    }
    const bills = (out.tbills?.latest || []).map((t) => ({ years: +(t.tenor / 364).toFixed(2), ytm: t.rate, date: t.date, issue: `${t.tenor}-day T-bill` }));
    out.bonds = { recent, latestAuction: newest, curve: [...bills, ...[...pts.values()].sort((a, b) => a.years - b.years)] };
  }
  // ---- headline indicators, each with up to 24 past values for a sparkline ----
  const ind = [];
  const add = (key, name, unit, group, rows, k) => {
    if (!rows?.length) return;
    const r = firstWith(rows, k); if (!r) return;
    const p = nextWith(rows, r, k);
    ind.push({ key, name, unit, group, value: r[k], prev: p ? p[k] : null, asOf: r.date, prevAsOf: p?.date || '', h: rows.filter((x) => x[k] !== null).slice(0, 24).reverse().map((x) => x[k]), src: 'CBK' });
  };
  const scale = (rows, k, d) => rows?.map((r) => ({ ...r, [k]: r[k] === null ? null : +(r[k] / d).toFixed(1) }));
  add('cbr', 'Central Bank Rate', '%', 'Policy & money market', T.cbr, 'rate');
  for (const t of out.tbills?.latest || []) ind.push({ key: `tbill${t.tenor}`, name: `${t.tenor}-Day T-Bill`, unit: '%', group: 'Policy & money market', value: t.rate, prev: t.prev, asOf: t.date, prevAsOf: t.prevDate || '', h: out.tbills.history[`t${t.tenor}`].filter((x) => x !== null).slice(-24), src: 'CBK' });
  add('inflation', 'Inflation (12-month)', '%', 'Prices & growth', T.inflation, 'yoy');
  add('inflationAvg', 'Inflation (annual average)', '%', 'Prices & growth', T.inflation, 'annualAvg');
  add('gdp', 'Real GDP growth (y/y)', '%', 'Prices & growth', T.gdpQuarterly, 'growth');
  add('lending', 'Average lending rate', '%', 'Commercial bank rates', T.bankRates, 'lending');
  add('deposit', 'Average deposit rate', '%', 'Commercial bank rates', T.bankRates, 'deposit');
  add('savings', 'Average savings rate', '%', 'Commercial bank rates', T.bankRates, 'savings');
  add('overdraft', 'Average overdraft rate', '%', 'Commercial bank rates', T.bankRates, 'overdraft');
  add('remittances', 'Diaspora remittances', 'USD m', 'External sector', scale(T.remittances, 'total', 1000), 'total');
  add('exports', 'Exports (FOB)', 'KES bn', 'External sector', scale(T.trade, 'exports', 1000), 'exports');
  add('imports', 'Imports', 'KES bn', 'External sector', scale(T.trade, 'imports', 1000), 'imports');
  add('tradeBalance', 'Trade balance', 'KES bn', 'External sector', scale(T.trade, 'balance', 1000), 'balance');
  for (const x of ind) x.chg = x.prev === null || x.prev === undefined ? null : +(x.value - x.prev).toFixed(4);
  out.indicators = ind;
  return out;
}

// `node scripts/cbk.mjs` prints what the site would get (handy on a runner)
if (import.meta.url === `file://${process.argv[1]}`) {
  const r = await buildCbk({ log: (m) => console.log(m) });
  console.log(JSON.stringify({ errors: r.errors, tbills: r.tbills?.latest, curve: r.bonds?.curve, indicators: r.indicators?.map((x) => [x.key, x.value, x.unit, x.asOf, x.chg]) }, null, 1));
}
