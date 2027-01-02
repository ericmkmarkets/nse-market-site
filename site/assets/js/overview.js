/* Data overview: right-click (mouse), press and hold (touch) or Enter (keyboard) on anything marked
   data-ov="<ref>" opens a popup with its chart, highs and lows, key figures and past values.
   "Full screen" opens the same item over the whole page; the browser's back button steps back out.
   A plain click or tap opens it as well. Shift + right-click keeps the browser's own menu.

   Refs: stock:SCOM  index:NASI  q:^GSPC (indices, world stocks, commodities, currency pairs)  crypto:BTC
         fx:USD (against the shilling)  cbk:cbr  sector:Banking  breadth:NSE  bond:<ISIN or issue>|<auction date>  trade:<issue>
   Numbers come from window.MP_LAST (the snapshot app.js shows); daily history from data/history/<SYMBOL>.json
   for NSE stocks and data/assets/<file>.json for the rest (scripts/assets.mjs). */
(() => {
  'use strict';
  const BASE = /^https:\/\//.test((window.MP_CONFIG || {}).dataBase || '') ? window.MP_CONFIG.dataBase.replace(/\/?$/, '/') : '';
  const HOLD_MS = 450, MOVE_PX = 10;

  // ---------- small helpers ----------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
  const nf = (x, d) => (isNum(x) ? x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—');
  const auto = (x) => { const a = Math.abs(x); return a >= 1 || a === 0 ? 2 : a >= 0.01 ? 4 : 6; };
  const signed = (x, d) => { const v = +x.toFixed(d) || 0; return `${v > 0 ? '+' : ''}${nf(v, d)}`; };
  const pct = (x) => (isNum(x) ? `${x > 0 ? '+' : ''}${nf(x, 2)}%` : '—');
  const cls = (x) => (!isNum(x) || Math.abs(x) < 1e-9 ? 'flat' : x > 0 ? 'up' : 'down');
  const arrow = (x) => (!isNum(x) || Math.abs(x) < 1e-9 ? '■' : x > 0 ? '▲' : '▼');
  const big = (x, cur = '') => { if (!isNum(x)) return '—'; const a = Math.abs(x); const [u, k] = a >= 1e12 ? [' tn', 1e12] : a >= 1e9 ? [' bn', 1e9] : a >= 1e6 ? [' m', 1e6] : ['', 1]; return `${cur}${nf(x / k, u ? 1 : 0)}${u}`; };
  const toNum = (s) => { if (isNum(s)) return s; const v = parseFloat(String(s ?? '').replace(/[^0-9.+-]/g, '')); return Number.isFinite(v) ? v : null; };
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function day(x) {
    const s = String(x || ''); let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); if (m) return `${+m[3]} ${MON[m[2] - 1]} ${m[1]}`;
    m = /^(\d{4})-(\d{2})$/.exec(s); if (m) return `${MON[m[2] - 1]} ${m[1]}`;
    m = /^(\d{4})-Q(\d)$/.exec(s); return m ? `Q${m[2]} ${m[1]}` : s;
  }
  const ms = (d) => { const q = /^(\d{4})-Q(\d)$/.exec(d); return q ? Date.UTC(+q[1], (q[2] - 1) * 3, 1) : Date.parse(d.length === 7 ? `${d}-01` : d); };
  const isoOf = (t) => new Date(t).toISOString().slice(0, 10);
  const todayEAT = () => isoOf(Date.now() + 3 * 3600e3);
  const back = (iso, months) => { const t = new Date(ms(iso)); const dd = t.getUTCDate(); t.setUTCDate(1); t.setUTCMonth(t.getUTCMonth() - months); t.setUTCDate(Math.min(dd, new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate())); return isoOf(t); };
  const mean = (a) => { const v = a.filter(isNum); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; };
  const data = () => window.MP_LAST || { sections: {} };
  const name = (s) => window.MPLogos?.name(s) || s;
  const logo = (s, n) => window.MPLogos?.logo(s, n) || '';
  const fileOf = (id) => `${id.replace(/[^A-Za-z0-9.-]/g, '_')}.json`; // same rule as scripts/assets.mjs

  // ---------- history ----------
  const cache = new Map();
  function getFile(url, v) {
    const key = `${url}?v=${encodeURIComponent(v || '')}`;
    if (!cache.has(key)) {
      const p = fetch(`${BASE}${key}`).then((r) => { if (r.status === 404) return null; if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });
      p.catch(() => cache.delete(key)); cache.set(key, p);
    }
    return cache.get(key);
  }
  /** daily values for a ref; the NSE Banking index is index:NSEBANKING here and NSEBANK.json with the stock files */
  function history(ref) {
    const D = data(); const stocks = (s) => getFile(`data/history/${encodeURIComponent(s)}.json`, D.historyIndex?.last);
    if (ref.startsWith('stock:')) return stocks(ref.slice(6));
    const own = getFile(`data/assets/${encodeURIComponent(fileOf(ref))}`, D.assetsIndex?.updatedAt);
    return ref.startsWith('index:') ? nseIndex(own, stocks(ref.slice(6).replace('BANKING', 'BANK'))) : own;
  }
  /** NSE indices are kept in two places (official closes with the stock files, daily levels with the rest): one line from both */
  async function nseIndex(a, b) {
    const got = (await Promise.allSettled([a, b])); const files = got.map((x) => x.value).filter(Boolean);
    if (!files.length) { const bad = got.find((x) => x.status === 'rejected'); if (bad) throw bad.reason; return null; }
    const by = {}; for (const f of files) f.d.forEach((d, i) => { if (isNum(f.c[i])) by[d] = f.c[i]; });
    const d = Object.keys(by).sort(); return { d, c: d.map((k) => by[k]) };
  }

  // ---------- one-line notes on what each instrument is ----------
  const ABOUT = {
    'index:NASI': 'NSE All Share Index: every listed share, weighted by market value.',
    'index:NSE20': 'Twenty large, actively traded NSE companies, with a price-based weighting.',
    'index:NSE25': 'Twenty-five of the most liquid NSE companies, weighted by market value.',
    'index:NSE10': 'Ten of the most liquid NSE companies.',
    'index:NSEBANKING': 'The banks listed on the NSE.',
    'q:^GSPC': 'About 500 large US companies, weighted by market value.', 'q:^DJI': 'Thirty large US companies, weighted by share price.',
    'q:^IXIC': 'Nearly every share listed on Nasdaq, weighted by market value.', 'q:^NDX': 'The 100 largest non-financial companies on Nasdaq.',
    'q:^RUT': 'About 2,000 smaller US companies.', 'q:^VIX': 'Expected 30-day swings in the S&P 500, taken from option prices. It usually rises when shares fall.',
    'q:000300.SS': 'The 300 largest shares in Shanghai and Shenzhen.', 'q:^N225': '225 large Japanese companies, weighted by share price.',
    'q:^HSI': 'The main Hong Kong index of large listed companies.', 'q:^NSEI': 'Fifty large companies on the National Stock Exchange of India.', 'q:^BSESN': 'Thirty large companies on the BSE in Mumbai.',
    'q:^TWII': 'All shares listed on the Taiwan Stock Exchange, weighted by market value.', 'q:^FTSE': 'The 100 largest companies on the London Stock Exchange.', 'q:^GDAXI': 'Forty large German companies, with dividends reinvested.',
    'q:BZ=F': 'Front-month futures. Brent is the price most of the world’s seaborne oil is set against.', 'q:CL=F': 'Front-month futures on West Texas Intermediate, the main US oil price.',
    'q:GC=F': 'Front-month COMEX futures, per troy ounce.', 'q:SI=F': 'Front-month COMEX futures, per troy ounce.', 'q:KC=F': 'Front-month arabica futures, in US cents per pound.',
    'cbk:cbr': 'The rate the Monetary Policy Committee sets to steer other shilling interest rates.', 'cbk:kesonia': 'Kenya Shilling Overnight Interbank Average: what banks pay each other for overnight money.',
    'cbk:slf': 'The rate at which banks can borrow overnight from the Central Bank as a last resort.', 'cbk:crr': 'The share of deposits that banks must keep at the Central Bank.',
    'cbk:inflation': 'Change in consumer prices against the same month a year earlier.', 'cbk:inflationAvg': 'Average of the last 12 months of consumer prices against the 12 months before.',
    'cbk:gdp': 'Growth in real output against the same quarter a year earlier.', 'cbk:tradeBalance': 'Exports minus imports of goods. Negative means Kenya imported more.',
    'cbk:remittances': 'Money sent home by Kenyans abroad during the month.',
    'breadth:NSE': 'How many NSE stocks are rising and falling, and their average move. Each stock counts once, whatever its size.',
  };
  for (const n of [91, 182, 364]) ABOUT[`cbk:tbill${n}`] = `Average accepted rate at the weekly ${n}-day Treasury bill auction.`;

  // ---------- what a ref means right now ----------
  const findRow = (list, f) => (list || []).find(f);
  /** a row of a "full table" as {header: text} */
  function tableRow(section, sym, nm) {
    for (const t of section?.tables || []) {
      const i = t.headers.findIndex((x) => /^(symbol|ric)$/i.test(x)), k = t.headers.findIndex((x) => /^(index|name)$/i.test(x));
      const r = t.rows.find((x) => (i >= 0 && sym && x[i] === sym) || (k >= 0 && nm && x[k] === nm));
      if (r) return Object.fromEntries(t.headers.map((x, j) => [x, r[j]]));
    }
    return {};
  }
  const isoDay = (t) => { const s = String(t || ''); if (/T\d/.test(s)) { const d = new Date(s); return isNaN(d) ? '' : isoOf(d.getTime()); } return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : ''; };
  const stat = (k, v, c) => (v === null || v === undefined || v === '' || v === '—' ? null : { k, v, c });

  /** value of the NSE's own companies: funds and foreign receipts (DNTE carries its whole company's value) stay out */
  const apart = (r) => /^(Exchange Traded Funds|Global Deposit(o|a)ry Receipts)$/.test(r.sec);
  const nseValue = (rows) => rows.reduce((a, x) => a + (apart(x) ? 0 : x.mc || 0), 0);
  function model(ref) {
    const i = ref.indexOf(':'); const kind = ref.slice(0, i), id = ref.slice(i + 1); const S = data().sections || {};
    const M = { ref, kind, id, title: id, sub: [], unit: '', rate: false, about: ABOUT[ref] || '', stats: [], peers: null, chart: true };
    if (kind === 'stock') {
      const r = findRow(S.equities?.rows, (x) => x.s === id); if (!r) return null;
      const peers = S.equities.rows.filter((x) => x.sec === r.sec && x.s !== id && r.sec !== 'Unclassified').sort((a, b) => (b.mc || 0) - (a.mc || 0));
      const total = nseValue(S.equities.rows);
      return Object.assign(M, { title: name(id), logo: logo(id, 34), sub: [id, r.sec === 'Unclassified' ? 'NSE' : r.sec], unit: /^(TRFC|ALP)$/.test(id) ? 'USD' : 'KES', price: r.p, chg: r.c, pct: r.pct, d: 2, at: isoDay(S.equities.asOf), when: S.equities.asOf,
        stats: [stat('Previous close', nf(r.pc, 2)), stat('Last trade', S.equities.official && isNum(r.last) ? nf(r.last, 2) : ''), stat('Market value', isNum(r.mc) ? big(r.mc, 'KES ') : ''), stat('Share of NSE value', isNum(r.mc) && total && !apart(r) ? `${nf(r.mc / total * 100, 1)}%` : ''), stat('P/E ratio', isNum(r.pe) ? nf(r.pe, 1) : ''), stat('Price to book', isNum(r.pb) ? nf(r.pb, 2) : ''), stat('Dividend yield', r.dy > 0 ? `${nf(r.dy, 1)}%` : '')],
        peers: peers.length ? { title: `Others in ${r.sec}`, rows: peers.map((x) => ({ ref: `stock:${x.s}`, n: x.s, full: name(x.s), logo: logo(x.s, 20), v: nf(x.p, 2), pct: x.pct })) } : null });
    }
    if (kind === 'index') {
      const key = (n) => String(n).toUpperCase().replace(/\s+/g, ''); const r = findRow(S.indices?.rows, (x) => key(x.name) === id); if (!r) return null;
      const others = S.indices.rows.filter((x) => x !== r);
      return Object.assign(M, { title: r.name, sub: ['Nairobi Securities Exchange'], unit: 'points', price: r.level, chg: isNum(r.chg) ? r.chg : isNum(r.pct) ? r.level - r.level / (1 + r.pct / 100) : null, pct: r.pct, d: 2, at: isoDay(r.asOf), when: r.asOf, daily: true,
        stats: [stat('Previous close', isNum(r.chg) ? nf(r.level - r.chg, 2) : '')], peers: { title: 'Other NSE indices', rows: others.map((x) => ({ ref: `index:${key(x.name)}`, n: x.name, v: nf(x.level, 2), pct: x.pct })) } });
    }
    if (kind === 'crypto') {
      const q = findRow(S.crypto?.quotes, (x) => x.symbol === id); if (!q) return null; const t = tableRow(S.crypto, id); const p = (k) => toNum(t[k]);
      const ath = p('ATH (USD)');
      return Object.assign(M, { title: q.name, sub: [id, 'Crypto'], unit: 'USD', price: q.price, pct: q.pct, pctNote: 'in 24 hours', d: auto(q.price), at: isoDay(q.time) || todayEAT(), when: q.time, year: 365,
        stats: [stat('In shillings', isNum(q.kes) ? `KES ${nf(q.kes, q.kes >= 1000 ? 0 : 2)}` : ''), stat('24-hour high', isNum(p('High 24h')) ? nf(p('High 24h'), auto(q.price)) : ''), stat('24-hour low', isNum(p('Low 24h')) ? nf(p('Low 24h'), auto(q.price)) : ''), stat('Market value', isNum(q.mcap) ? big(q.mcap, 'USD ') : ''), stat('Rank by value', t.Rank), stat('24-hour volume', isNum(p('Volume 24h (USD)')) ? big(p('Volume 24h (USD)'), 'USD ') : ''), stat('Coins in circulation', isNum(p('Circulating Supply')) ? big(p('Circulating Supply')) : ''), stat('Record high', ath ? nf(ath, auto(ath)) : ''), stat('Below record high', ath && q.price < ath ? `${nf((1 - q.price / ath) * 100, 1)}%` : '')],
        peers: { title: 'Other coins', rows: S.crypto.quotes.filter((x) => x !== q && x.symbol).map((x) => ({ ref: `crypto:${x.symbol}`, n: x.name, v: nf(x.price, auto(x.price)), pct: x.pct })) } });
    }
    if (kind === 'q') return quote(M, id, S);
    if (kind === 'fx') {
      const r = findRow(S.macro?.cbkFx?.rows, (x) => x.code === id); if (!r) return null;
      const inverse = /^(UGX|TZS|RWF|BIF)$/.test(id); const per = id === 'JPY' ? 100 : 1;
      return Object.assign(M, { title: inverse ? `KES/${id}` : `${id}${per > 1 ? '(100)' : ''}/KES`, sub: [r.name.replace(/\s*\(100\)/, '').replace(/^Ae /, 'UAE ')], unit: inverse ? id : 'KES', price: r.rate, chg: r.rate - r.prev, pct: r.pct, d: 2, at: r.date, when: r.date, daily: true,
        about: inverse ? `How many ${id} one Kenya shilling buys. A rising line means a stronger shilling.` : `Kenya shillings for ${per} ${id}. A rising line means a weaker shilling.`,
        stats: [stat('Previous rate', nf(r.prev, 2)), stat(inverse ? `KES 1,000 buys` : `KES 1,000 buys`, inverse ? `${id} ${nf(1000 * r.rate, 0)}` : `${id} ${nf((1000 * per) / r.rate, 2)}`)],
        peers: { title: 'Other currencies', rows: S.macro.cbkFx.rows.filter((x) => x !== r).map((x) => ({ ref: `fx:${x.code}`, n: x.name, v: nf(x.rate, 2), pct: x.pct })) } });
    }
    if (kind === 'cbk') {
      const RE = { kesonia: /kesonia/i, slf: /discount window/i, crr: /reserve ratio/i };
      let r = findRow(S.macro?.indicators, (x) => x.key === id);
      const x0 = RE[id] && findRow(S.macro?.rows, (x) => RE[id].test(x.name));
      if (!r && x0) r = { name: x0.name.replace(/\s*\(%\)/, ''), unit: '%', value: x0.value, asOf: x0.asOf, group: 'Policy & money market' };
      if (!r) return null; const rate = r.unit === '%'; const d = rate ? 2 : 1;
      const step = /^(cbr|slf|crr)$/.test(id);
      return Object.assign(M, { title: r.name, sub: [String(r.group || '').replace('&', 'and'), 'Kenya'], unit: r.unit, rate: true, pts: rate ? ' pts' : ` ${r.unit}`, price: r.value, chg: r.chg, d, step, at: r.asOf, when: r.asOf, daily: true,
        stats: [stat('Previous', isNum(r.prev) ? `${nf(r.prev, d)}${rate ? '%' : ''}` : ''), stat('Previous date', day(r.prevAsOf))],
        peers: { title: 'Related figures', rows: (S.macro?.indicators || []).filter((x) => x.group === r.group && x.key !== id).map((x) => ({ ref: `cbk:${x.key}`, n: x.name, v: `${nf(x.value, x.unit === '%' ? 2 : 1)}${x.unit === '%' ? '%' : ` ${x.unit}`}`, chg: x.chg })) } });
    }
    if (kind === 'sector') {
      const rows = (S.equities?.rows || []).filter((x) => x.sec === id); if (!rows.length) return null;
      const v = rows.filter((x) => isNum(x.pct)); const mc = rows.reduce((a, x) => a + (x.mc || 0), 0); const total = nseValue(S.equities.rows);
      return Object.assign(M, { title: id, sub: ['NSE sector', `${rows.length} stock${rows.length === 1 ? '' : 's'}`], price: null, pct: mean(v.map((x) => x.pct)), pctNote: 'average move today', when: S.equities.asOf, group: rows.map((x) => x.s), rate: false,
        stats: [stat('Rising', String(v.filter((x) => x.pct > 0).length)), stat('Falling', String(v.filter((x) => x.pct < 0).length)), stat('Market value', mc ? big(mc, 'KES ') : ''), stat('Share of NSE value', mc && total && !apart(rows[0]) ? `${nf(mc / total * 100, 1)}%` : ''), stat('Average P/E', isNum(mean(rows.map((x) => x.pe))) ? nf(mean(rows.map((x) => x.pe)), 1) : ''), stat('Average dividend yield', isNum(mean(rows.map((x) => x.dy))) ? `${nf(mean(rows.map((x) => x.dy)), 1)}%` : '')],
        peers: { title: 'Stocks in this sector', always: true, rows: [...rows].sort((a, b) => (b.pct ?? -99) - (a.pct ?? -99)).map((x) => ({ ref: `stock:${x.s}`, n: x.s, full: name(x.s), logo: logo(x.s, 20), v: nf(x.p, 2), pct: x.pct })) } });
    }
    if (kind === 'breadth') {
      const rows = (S.equities?.rows || []).filter((x) => isNum(x.pct)); if (!rows.length) return null; const by = [...rows].sort((a, b) => b.pct - a.pct);
      const up = rows.filter((x) => x.pct > 0).length, down = rows.filter((x) => x.pct < 0).length; const v = by.map((x) => x.pct);
      const pts = data().intraday?.points || [];
      return Object.assign(M, { title: 'NSE breadth', sub: [`${rows.length} stocks`], price: null, pct: mean(v), pctNote: 'average move', when: S.equities.asOf, chart: pts.length > 1, intraday: pts, rate: true, pts: '%', d: 2,
        stats: [stat('Rising', String(up)), stat('Falling', String(down)), stat('Unchanged', String(rows.length - up - down)), stat('Middle move', pct(v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2)), stat('Risers per faller', down ? nf(up / down, 2) : '')],
        peers: { title: 'Largest moves', always: true, rows: [...by].sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct)).slice(0, 10).map((x) => ({ ref: `stock:${x.s}`, n: x.s, full: name(x.s), logo: logo(x.s, 20), v: nf(x.p, 2), pct: x.pct })) } });
    }
    if (kind === 'trade') {
      const T = S.fixedIncome?.trades; const r = findRow(T?.rows, (x) => x.issue === id); if (!r) return null;
      const auctions = bondRows(S.fixedIncome).filter((x) => x.issue === id && isNum(x.ytm)); const a = auctions[0];
      const near = T.rows.filter((x) => x !== r && /^IFB/.test(x.issue) === /^IFB/.test(id)).sort((x, y) => Math.abs(x.years - r.years) - Math.abs(y.years - r.years)).slice(0, 8);
      return Object.assign(M, { title: r.issue, sub: ['Treasury bond', /^IFB/.test(id) ? 'Infrastructure, tax free' : '', r.isin].filter(Boolean), price: r.ytm, unit: '%', rate: true, d: 2, priceNote: 'average traded yield', when: r.last, chart: false,
        stats: [stat('Lowest yield', `${nf(r.low, 2)}%`), stat('Highest yield', `${nf(r.high, 2)}%`), stat('Average price', `${nf(r.price, 2)} per 100`), stat('Traded', `KES ${nf(r.valueM, 1)} m`), stat('Trades', String(r.trades)), stat('Trading period', window.MPTrades.span(T)), stat('Coupon', isNum(a?.coupon) ? `${nf(a.coupon, 3)}%` : ''), stat('Matures', day(r.maturity)), stat('Time left', `${nf(r.years, 1)} years`), stat('Last auction', a ? `${nf(a.ytm, 3)}% on ${day(a.date)}` : ''), stat('Traded minus auction', a ? `${signed(r.ytm - a.ytm, 2)} pts` : '')],
        peers: near.length ? { title: 'Traded bonds with a similar time left', always: true, rows: near.map((x) => ({ ref: `trade:${x.issue}`, n: x.issue, full: `${nf(x.years, 1)} years left`, v: `${nf(x.ytm, 2)}%` })) } : null });
    }
    if (kind === 'bond') {
      const cut = id.lastIndexOf('|'), code = id.slice(0, cut), date = id.slice(cut + 1); const all = bondRows(S.fixedIncome); const b = findRow(all, (x) => (x.isin === code || x.issue === code) && x.date === date); if (!b) return null;
      const left = b.maturity ? (Date.parse(b.maturity) - Date.now()) / (365.25 * 864e5) : null; const kb = (x) => (isNum(x) ? `KES ${nf(x / 1000, 1)} bn` : '');
      const same = all.filter((x) => x !== b && isNum(x.ytm) && (b.isin && x.isin ? x.isin === b.isin : x.issue === b.issue));
      const near = all.filter((x) => x !== b && !same.includes(x) && isNum(x.ytm) && isNum(b.tenor) && Math.abs(x.tenor - b.tenor) <= 5).slice(0, 8);
      const row = (x) => ({ ref: `bond:${x.isin || x.issue}|${x.date}`, n: x.issue, full: day(x.date), v: isNum(x.ytm) ? `${nf(x.ytm, 3)}%` : '—' });
      const priced = isNum(b.ytm) && isNum(b.coupon) && b.type !== 'buyback';
      return Object.assign(M, { title: b.issue, sub: ['Treasury bond', { primary: 'Primary auction', switch: 'Switch auction', tap: 'Tap sale', buyback: 'Buyback' }[b.type], b.isin], price: b.ytm, unit: '%', rate: true, d: 3, priceNote: isNum(b.ytm) ? 'average yield' : 'no result yet', when: b.date, chart: false,
        stats: [stat(b.type ? 'Settlement' : 'Auction date', day(b.date)), stat('Coupon', isNum(b.coupon) ? `${nf(b.coupon, 3)}%` : ''), stat('Original term', isNum(b.tenor) ? `${nf(b.tenor, b.tenor % 1 ? 1 : 0)} years` : ''), stat('Matures', b.maturity ? day(b.maturity) : ''), stat('Time left', left > 0 ? `${nf(left, 1)} years` : ''), stat('Amount accepted', kb(b.amount)), stat(b.shared ? 'Offered, all bonds' : 'Offered', kb(b.offered)), stat(b.shared ? 'Bids, all bonds' : 'Bids', kb(b.bids)), stat('Yield minus coupon', priced ? `${signed(b.ytm - b.coupon, 2)} pts` : ''), stat('Sold', priced ? (b.ytm > b.coupon + 0.005 ? 'Below face value' : b.ytm < b.coupon - 0.005 ? 'Above face value' : 'At face value') : '')],
        peers: same.length || near.length ? { title: same.length ? 'Other auctions of this bond' : 'Bonds with a similar term', always: true, rows: (same.length ? same : near).map(row) } : null });
    }
    return null;
  }

  /** every bond in every auction notice (auctions.js), then the rows only CBK's older table has; newest first */
  function bondRows(F) {
    const out = (F?.auctions || []).flatMap((a) => (a.bonds || []).map((b) => ({ date: a.settlementDate, issue: b.issue, isin: b.isin || '', tenor: +String(b.issue).split('/')[2] || null, maturity: b.maturity || '', coupon: b.coupon, ytm: b.avgRate, amount: b.acceptedM, type: a.type, offered: a.offeredM, bids: a.bidsM, shared: a.bonds.length > 1 })));
    const seen = new Set(out.map((x) => `${x.issue}|${x.date}`));
    return [...out, ...(F?.bonds?.recent || []).filter((x) => !seen.has(`${x.issue}|${x.date}`))].sort((a, b) => (a.date < b.date ? 1 : -1));
  }

  function quote(M, id, S) {
    const by = (x) => (x.symbol || x.name) === id;
    const com = findRow(S.commodities?.quotes, by), glo = findRow(S.global?.quotes, by), fx = findRow(S.fx?.quotes, by);
    let country = null, stock = null, wi = null;
    for (const c of S.world?.countries || []) { const s = findRow(c.stocks, by), x = findRow(c.indices, by); if (s || x) { country = c; stock = s; wi = x; break; } }
    const q = com || glo || stock || wi || fx; if (!q || !isNum(q.price)) return null;
    const sec = com ? S.commodities : glo ? S.global : null; const t = sec ? tableRow(sec, q.symbol, q.name) : {}; const p = (...k) => { for (const x of k) { const v = toNum(t[x]); if (isNum(v)) return v; } return null; };
    const d = fx ? 4 : auto(q.price); const unit = com ? q.unit || q.currency : fx ? String(q.name).split('/')[1] || '' : stock ? country.currency : 'points';
    const prev = isNum(q.prev) ? q.prev : p('Prev close', 'Prev Close');
    const chg = isNum(prev) ? q.price - prev : isNum(q.pct) ? q.price - q.price / (1 + q.pct / 100) : null;
    const group = com ? S.commodities.quotes.filter((x) => x.group === q.group) : stock ? country.stocks.filter((x) => !x.missing) : fx ? S.fx.quotes : glo ? S.global.quotes : country.indices.filter((x) => !x.missing);
    return Object.assign(M, { title: q.name, sub: com ? [q.group, q.symbol] : fx ? ['Currency pair'] : stock ? [q.symbol, q.sector, country.name] : [t.Market || country?.name, t.Exchange || country?.exchange], unit, price: q.price, chg, pct: q.pct, d,
      at: isoDay(t['Price date']) || isoDay(q.time) || '', when: q.time || t['Price date'], year: 252,
      stats: [stat('Previous close', isNum(prev) ? nf(prev, d) : ''), stat('Open', isNum(p('Open')) ? nf(p('Open'), d) : ''), stat('Day high', isNum(p('High', 'Day High')) ? nf(p('High', 'Day High'), d) : ''), stat('Day low', isNum(p('Low', 'Day Low')) ? nf(p('Low', 'Day Low'), d) : ''), stat('In shillings', isNum(q.kes) ? `KES ${nf(q.kes, 2)}` : ''), stat('Exchange', stock ? country.exchange : ''), stat('Market now', t['Market status'])],
      peers: group.length > 1 ? { title: com ? `Other ${String(q.group || 'commodities').toLowerCase()}` : stock ? `Other large companies in ${country.name}` : fx ? 'Other pairs' : 'Other indices', rows: group.filter((x) => x !== q && isNum(x.price)).map((x) => ({ ref: `q:${x.symbol || x.name}`, n: x.name, v: nf(x.price, fx ? 4 : auto(x.price)), pct: x.pct })) } : null });
  }

  // ---------- series and the figures worked out from it ----------
  /** history file + today's price -> {rows:[{d,t,c,v,p}], splits:[day]} */
  async function load(M) {
    if (M.intraday) return { rows: M.intraday.map((x) => { const s = String(x.t); const t = Date.parse(`${s.slice(0, 10)}T${(/\d{1,2}:\d{2}/.exec(s) || ['00:00'])[0].padStart(5, '0')}:00+03:00`); return { d: s, t, c: x.ew }; }).filter((x) => isNum(x.t)), splits: [] };
    if (M.group) {
      const L = window.MPSectors && await getFile('data/history/levels.json', data().historyIndex?.last).catch(() => null); const X = L && MPSectors.build(L, data().sections.equities, M.id);
      return X?.periods.length ? { rows: [], splits: [], sector: X } : sectorSeries(M.group);
    }
    if (!M.chart) return { rows: [], splits: [] };
    const j = await history(M.ref); const rows = []; const splits = [];
    (j?.d || []).forEach((d, i) => {
      if (!isNum(j.c[i])) return; const p = j.p?.[i];
      const last = rows[rows.length - 1];
      // the build lists share-count changes (j.k); a file from before that: a large gap between the sheet's adjusted change and the plain move marks one
      if (j.k ? j.k.some((x) => x[0] === d) : last && isNum(p) && Math.abs((j.c[i] / last.c - 1) * 100 - p) > 12) splits.push(d);
      rows.push({ d, t: ms(d), c: j.c[i], v: j.v?.[i] ?? null, p: isNum(p) ? p : last ? (j.c[i] / last.c - 1) * 100 : null });
    });
    if (isNum(M.price) && M.at) { // the price on screen is newer than the file
      const last = rows[rows.length - 1];
      if (last && last.d === M.at) Object.assign(last, { c: M.price, p: isNum(M.pct) && !M.pctNote ? M.pct : last.p });
      else if (!last || ms(M.at) > last.t) rows.push({ d: M.at, t: ms(M.at), c: M.price, v: null, p: isNum(M.pct) && !M.pctNote ? M.pct : last ? (M.price / last.c - 1) * 100 : null, live: !M.daily });
    }
    return { rows, splits, k: j?.k, bad: j?.bad || [] };
  }
  /** equal-weighted sector line: 100 at the start, moved by the average daily change of its stocks */
  async function sectorSeries(syms) {
    const files = (await Promise.all(syms.map((s) => history(`stock:${s}`).catch(() => null)))).filter(Boolean); const by = new Map();
    for (const j of files) j.d.forEach((d, i) => { const p = j.p[i]; if (isNum(p) && Math.abs(p) <= 30) { const a = by.get(d) || [0, 0]; a[0] += p; a[1]++; by.set(d, a); } });
    let v = 100; const rows = [...by.keys()].sort().map((d) => { const [s, n] = by.get(d); v *= 1 + s / n / 100; return { d, t: ms(d), c: v, v: null, p: s / n }; });
    return { rows, splits: [], indexed: true };
  }

  const RANGES = [['1M', 1], ['6M', 6], ['1Y', 12], ['5Y', 60], ['All', 0]];
  function rangeStart(rows, key) {
    const last = rows[rows.length - 1].d; const m = Object.fromEntries(RANGES)[key];
    return m ? ms(back(isoOf(ms(last)), m)) : rows[0].t;
  }
  const inRange = (H, key) => (H.day ? H.rows : H.rows.filter((r) => r.t >= rangeStart(H.rows, key)));
  /** short histories only offer the ranges they can fill; monthly figures start at 1Y */
  function rangesFor(H) {
    if (H.rows.length < 2) return []; const span = (H.rows[H.rows.length - 1].t - H.rows[0].t) / 864e5;
    const list = RANGES.filter(([k, m]) => { if (!m) return true; const n = inRange(H, k).length; return n >= 4 && span > (m / 12) * 365 * 0.6; }).map(([k]) => k);
    return list;
  }
  const atOrBefore = (rows, t) => { let hit = null; for (const r of rows) { if (r.t <= t) hit = r; else break; } return hit; };
  function returns(M, H) {
    const rows = H.rows; if (rows.length < 2) return []; const z = rows[rows.length - 1]; const end = isoOf(z.t); const out = [];
    const list = [['1 week', isoOf(z.t - 7 * 864e5)], ['1 month', back(end, 1)], ['3 months', back(end, 3)], ['6 months', back(end, 6)], ['This year', window.MPDays.yearStart(end)], ['1 year', back(end, 12)], ['3 years', back(end, 36)], ['5 years', back(end, 60)], ['10 years', back(end, 120)]];
    for (const [k, d] of list) {
      if (!d) continue; // the new year has no price yet
      const a = atOrBefore(rows, ms(d)); if (!a || a === z || ms(d) - a.t > 45 * 864e5 && !M.rate) continue;
      out.push({ k, x: M.rate ? z.c - a.c : (z.c / a.c - 1) * 100, split: H.splits.some((s) => ms(s) > a.t) });
    }
    return out;
  }
  function volatility(rows, perYear) {
    const z = rows[rows.length - 1]; const v = rows.filter((r) => r.t > z.t - 365 * 864e5 && isNum(r.p) && Math.abs(r.p) < 60).map((r) => r.p); if (v.length < 100) return null;
    const m = mean(v); return Math.sqrt(v.reduce((a, x) => a + (x - m) ** 2, 0) / (v.length - 1)) * Math.sqrt(perYear);
  }
  function drawdown(rows) { let top = -Infinity, w = 0; for (const r of rows) { top = Math.max(top, r.c); w = Math.min(w, r.c / top - 1); } return w * 100; }

  // ---------- chart ----------
  function ticks(lo, hi, n) {
    const raw = (hi - lo) / n; const p = 10 ** Math.floor(Math.log10(raw)); const step = [1, 2, 2.5, 5, 10].map((f) => f * p).find((s) => s >= raw) || raw;
    const out = []; for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(+v.toFixed(10));
    const dec = Math.max(0, Math.min(6, -Math.floor(Math.log10(step) + 1e-9) + (step / p === 2.5 ? 1 : 0))); return { out, dec };
  }
  function drawChart(box, M, H, rows, tall) {
    if (rows.length < 2) { box.innerHTML = `<p class="ov-none">${H.rows.length ? 'Not enough past values in this period for a chart.' : 'No past values are stored for this yet. They are added day by day.'}</p>`; return; }
    const W = Math.max(280, Math.round(box.clientWidth || 380)), Ht = tall ? Math.max(260, Math.min(420, Math.round(W * 0.46))) : 190, T = 18, B = 24, R = 10;
    let lo = Infinity, hi = -Infinity, iLo = 0, iHi = 0; rows.forEach((r, i) => { if (r.c < lo) { lo = r.c; iLo = i; } if (r.c > hi) { hi = r.c; iHi = i; } });
    const pad = (hi - lo) * 0.1 || Math.abs(hi) * 0.02 || 1; const y0 = lo - pad, y1 = hi + pad;
    const { out, dec } = ticks(y0, y1, tall ? 6 : 4); const suf = M.unit === '%' || M.intraday ? '%' : '';
    const L = Math.max(34, Math.max(...out.map((v) => nf(v, dec).length + suf.length)) * 6.3 + 10);
    const t0 = rows[0].t, t1 = rows[rows.length - 1].t || t0 + 1; const xs = (t) => L + ((t - t0) / (t1 - t0 || 1)) * (W - L - R), ys = (v) => T + (1 - (v - y0) / (y1 - y0)) * (Ht - T - B);
    const skip = Math.max(1, Math.floor(rows.length / (W * 1.5))); let d = '';
    rows.forEach((r, i) => { if (i % skip && i !== rows.length - 1 && i !== iLo && i !== iHi) return; const x = xs(r.t).toFixed(1), y = ys(r.c).toFixed(1); d += !d ? `M${x},${y}` : M.step ? `H${x}V${y}` : `L${x},${y}`; });
    const grid = out.map((v) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${ys(v).toFixed(1)}" y2="${ys(v).toFixed(1)}"/><text x="${L - 6}" y="${(ys(v) + 3.5).toFixed(1)}" text-anchor="end">${nf(v, dec)}${suf}</text>`).join('');
    const span = (t1 - t0) / 864e5; const lab = (t) => { if (H.day) return new Date(t + 3 * 3600e3).toISOString().slice(11, 16); const [y, m, dd] = isoOf(t).split('-'); return span > 1500 ? y : span > 200 ? `${MON[m - 1]} ${y}` : `${+dd} ${MON[m - 1]}`; };
    const n = W > 560 ? 5 : 3; const xl = Array.from({ length: n }, (_, i) => t0 + ((t1 - t0) * i) / (n - 1)).map((t, i) => `<text x="${xs(t).toFixed(1)}" y="${Ht - 6}" text-anchor="${i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}">${lab(t)}</text>`).join('');
    const mark = (i, up) => { const r = rows[i]; const x = xs(r.t); const a = x < L + 44 ? 'start' : x > W - R - 44 ? 'end' : 'middle'; return `<circle class="ov-mark" cx="${x.toFixed(1)}" cy="${ys(r.c).toFixed(1)}" r="3.5"/><text class="ov-mk" x="${x.toFixed(1)}" y="${(ys(r.c) + (up ? -8 : 16)).toFixed(1)}" text-anchor="${a}">${up ? 'High' : 'Low'} ${nf(r.c, H.indexed ? 1 : M.d)}</text>`; };
    const zero = y0 < 0 && y1 > 0 ? `<line class="zero" x1="${L}" x2="${W - R}" y1="${ys(0)}" y2="${ys(0)}"/>` : '';
    box.innerHTML = `<svg class="chart hist-svg ov-svg" viewBox="0 0 ${W} ${Ht}" width="${W}" height="${Ht}" role="img" tabindex="0" aria-label="${esc(M.title)}, ${esc(day(rows[0].d))} to ${esc(day(rows[rows.length - 1].d))}. Lowest ${nf(lo, M.d ?? 2)}, highest ${nf(hi, M.d ?? 2)}. Arrow keys read single days.">${grid}${zero}<path class="hl" d="${d}" stroke="var(--c1)"/>${xl}${hi > lo ? mark(iHi, true) + mark(iLo, false) : ''}<g class="hx" style="display:none"><line class="hx-line" y1="${T}" y2="${Ht - B}"/><circle class="hx-dot" r="4" fill="var(--c1)"/></g></svg><div class="htip ov-tip" hidden></div>`;
    const svg = box.firstElementChild, tip = box.lastElementChild, gx = svg.querySelector('.hx'), ln = gx.firstElementChild, dot = gx.lastElementChild; let cur = -1;
    const show = (i) => {
      cur = Math.max(0, Math.min(rows.length - 1, i)); const r = rows[cur]; const x = xs(r.t); gx.style.display = '';
      ln.setAttribute('x1', x); ln.setAttribute('x2', x); dot.setAttribute('cx', x); dot.setAttribute('cy', ys(r.c));
      const chg = M.rate ? r.c - rows[0].c : (r.c / rows[0].c - 1) * 100;
      tip.innerHTML = `<div class="htip-date">${H.day ? `${new Date(r.t + 3 * 3600e3).toISOString().slice(11, 16)} EAT` : esc(day(r.d))}</div><b>${val(M, r.c, H)}</b>${H.day ? '' : `<div class="${cls(chg)}">${M.rate ? `${signed(chg, M.d)}${M.pts || ' pts'}` : pct(chg)} since ${esc(day(rows[0].d))}</div>`}${isNum(r.v) ? `<div class="muted">${nf(r.v, 0)} shares</div>` : ''}`;
      tip.hidden = false; const k = box.clientWidth / W; const w = tip.offsetWidth; let left = x * k + 12; if (left + w > box.clientWidth) left = x * k - w - 12; tip.style.transform = `translate(${Math.max(0, left).toFixed(0)}px, 6px)`;
    };
    const hide = () => { cur = -1; gx.style.display = 'none'; tip.hidden = true; };
    const at = (e) => { const b = svg.getBoundingClientRect(); const t = t0 + (((e.clientX - b.left) * (W / b.width) - L) / (W - L - R)) * (t1 - t0); let a = 0, z = rows.length - 1; while (z - a > 1) { const m = (a + z) >> 1; if (rows[m].t <= t) a = m; else z = m; } show(t - rows[a].t < rows[z].t - t ? a : z); };
    svg.addEventListener('pointermove', at); svg.addEventListener('pointerdown', at); svg.addEventListener('pointerleave', hide); svg.addEventListener('blur', hide);
    svg.addEventListener('keydown', (e) => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); show((cur < 0 ? rows.length : cur) + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 20 : 1)); });
  }
  const val = (M, x, H) => (H?.indexed ? nf(x, 1) : `${/^(KES|USD)$/.test(M.unit) ? `${M.unit} ` : ''}${nf(x, M.d ?? 2)}${M.unit === '%' || M.intraday ? '%' : M.rate ? ` ${M.unit}` : ''}`);

  // ---------- the dialog ----------
  const root = document.createElement('div'); root.className = 'ov'; root.hidden = true;
  root.innerHTML = '<div class="ov-back"></div><div class="ov-box" role="dialog" aria-modal="true" aria-labelledby="ovTitle" tabindex="-1"></div>';
  document.body.append(root); const box = root.lastElementChild;
  const ICON = { star: '<path d="M12 4l2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z"/>', full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', small: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>', link: '<path d="M10 14a4 4 0 005.700 0l3-3a4 4 0 00-5.700-5.700l-1 1M14 10a4 4 0 00-5.700 0l-3 3a4 4 0 005.700 5.700l1-1"/>', share: '<path d="M12 15V4M8 7.5L12 3.500l4 4M5 12v7.500h14V12"/>' };
  const btn = (act, ic, label, text) => `<button type="button" class="ov-btn" data-ov-act="${act}" aria-label="${label}" title="${label}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[ic]}</svg>${text ? `<span>${text}</span>` : ''}</button>`;
  let st = null; // { ref, M, H, range, full, x, y, from: element focus returns to }
  let depth = 0; // history entries this dialog has added (1 = popup, 2 = full screen)

  const phone = () => matchMedia('(max-width: 720px)').matches;
  function place() {
    if (st.full || phone()) { box.style.left = box.style.top = ''; return; }
    const w = box.offsetWidth, h = box.offsetHeight, m = 12; const x = st.x ?? innerWidth / 2 - w / 2, y = st.y ?? innerHeight / 2 - h / 2;
    let left = x + 8; if (left + w > innerWidth - m) left = x - w - 8; box.style.left = `${Math.max(m, Math.min(innerWidth - w - m, left))}px`;
    box.style.top = `${Math.max(m, Math.min(innerHeight - h - m, y - 60))}px`;
  }

  function priceHtml(M) {
    const when = M.when ? (M.daily || /^\d{4}-\d{2}(-\d{2})?$/.test(M.when) || /Q/.test(M.when) ? day(M.when) : stamp(M.when)) : '';
    const ch = M.rate && !M.intraday ? (isNum(M.chg) ? `${arrow(M.chg)} ${signed(M.chg, M.d)}${M.pts || ' pts'}` : '') : isNum(M.pct) ? `${arrow(M.pct)} ${isNum(M.chg) ? `${signed(M.chg, M.d)} (${pct(M.pct)})` : pct(M.pct)}` : '';
    const c = M.rate ? '' : cls(M.pct); // a higher rate is neither good nor bad
    return `${isNum(M.price) ? `<span class="ov-price">${nf(M.price, M.d)}<small>${esc(M.unit)}</small></span>` : ''}<span class="ov-chg ${c}">${ch}${M.pctNote ? ` <small>${esc(M.pctNote)}</small>` : ''}</span><span class="ov-when">${esc([M.priceNote, when].filter(Boolean).join(', '))}</span>`;
  }
  function stamp(t) {
    const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})/.exec(t); if (!m) return day(t);
    if (/Z$|[+-]\d{2}:\d{2}$/.test(t)) { const e = new Date(Date.parse(t) + 3 * 3600e3).toISOString(); return `${day(e)}, ${e.slice(11, 16)} EAT`; }
    return `${day(m[1])}, ${m[2].padStart(2, '0')}:${m[3]} EAT`;
  }
  const dl = (list) => `<dl class="ov-stats">${list.filter(Boolean).map((s) => `<div><dt>${esc(s.k)}</dt><dd class="${s.c || ''}">${esc(s.v)}</dd></div>`).join('')}</dl>`;

  function periodHtml(M, H, rows) {
    if (rows.length < 2) return '';
    let lo = rows[0], hi = rows[0]; for (const r of rows) { if (r.c < lo.c) lo = r; if (r.c > hi.c) hi = r; }
    const z = rows[rows.length - 1]; const pos = hi.c > lo.c ? ((z.c - lo.c) / (hi.c - lo.c)) * 100 : 50; const f = (r) => val(M, r.c, H); const dd = (r) => (H.day ? new Date(r.t + 3 * 3600e3).toISOString().slice(11, 16) : day(r.d));
    return `<div class="ov-hl"><div><span>Period low</span><b>${f(lo)}</b><small>${esc(dd(lo))}</small></div><div class="ov-pos" role="img" aria-label="Now ${nf(pos, 0)}% of the way from the low to the high"><i style="left:${pos.toFixed(1)}%"></i></div><div><span>Period high</span><b>${f(hi)}</b><small>${esc(dd(hi))}</small></div></div>`;
  }
  function pastHtml(M, H, rows, limit) {
    if (!rows.length || H.day) return ''; const vol = !!limit && limit > 10 && rows.some((r) => isNum(r.v)); const list = [];
    const all = H.rows; let i = all.length - 1; const first = rows[0].t;
    for (; i >= 0 && all[i].t >= first && list.length < limit; i--) { const r = all[i], b = all[i - 1]; list.push({ r, x: !b ? null : M.rate ? r.c - b.c : H.splits.includes(r.d) || H.indexed || r.live ? r.p : (r.c / b.c - 1) * 100 }); }
    return `<table class="data ${limit <= 10 ? 'no-tx' : ''}" data-tkey="ov-past" data-tx-limit="15"><thead><tr><th class="l">Date</th><th>${H.indexed ? 'Level' : M.kind === 'stock' ? `Close (${M.unit})` : M.unit === '%' ? 'Rate' : 'Value'}</th><th>Change</th>${vol ? '<th>Volume</th>' : ''}</tr></thead><tbody>${list.map(({ r, x }) => `<tr><td class="l" data-sort="${esc(r.d)}">${esc(day(r.d))}${r.live ? ' <small class="muted">latest</small>' : ''}</td><td>${nf(r.c, H.indexed ? 1 : M.d)}${M.unit === '%' ? '%' : ''}</td><td class="${M.rate ? '' : cls(x)}">${x === null ? '—' : M.rate ? `${signed(x, M.d)}` : pct(x)}</td>${vol ? `<td>${isNum(r.v) ? nf(r.v, 0) : '—'}</td>` : ''}</tr>`).join('')}</tbody></table>`;
  }
  function peersHtml(P, limit) {
    if (!P?.rows.length) return '';
    return `<h3>${esc(P.title)}</h3><table class="data no-tx ov-peers"><tbody>${P.rows.slice(0, limit).map((r) => `<tr data-ov="${esc(r.ref)}" tabindex="0"><td class="l"><span class="symcell">${r.logo || ''}<span><b>${esc(r.n)}</b>${r.full && r.full !== r.n ? ` <small class="muted">${esc(r.full)}</small>` : ''}</span></span></td><td>${esc(r.v)}</td>${'pct' in r ? `<td class="${cls(r.pct)}">${pct(r.pct)}</td>` : 'chg' in r ? `<td class="${cls(r.chg)}">${isNum(r.chg) ? signed(r.chg, 2) : ''}</td>` : ''}</tr>`).join('')}</tbody></table>`;
  }

  /** figures from the chosen period and the last year */
  function derived(M, H, rows, full) {
    if (H.day || H.rows.length < 2) return []; const out = []; const z = H.rows[H.rows.length - 1]; const yr = H.rows.filter((r) => r.t >= ms(back(isoOf(z.t), 12))); const hasYear = z.t - H.rows[0].t > 350 * 864e5;
    if (hasYear && !H.indexed) { const c = yr.map((r) => r.c); out.push(stat('52-week high', val(M, Math.max(...c))), stat('52-week low', val(M, Math.min(...c)))); }
    const v = H.rows.filter((r) => isNum(r.v)).slice(-30); if (v.length >= 20 && z.t - v[0].t < 120 * 864e5) { out.push(stat('Average daily volume', big(mean(v.map((r) => r.v))))); if (full) out.push(stat('Average daily value', big(mean(v.map((r) => r.v * r.c)), 'KES '))); }
    if (M.kind === 'stock' && window.MPMarket) { const tv = (data().sections?.equities?.rows || []).find((r) => `stock:${r.s}` === M.ref || r.s === M.id)?.tv; const t = MPMarket.sellText(MPMarket.sellDays(1e5, tv)); if (t) out.push(stat('To sell KES 100,000', t)); }
    if (full && !M.rate) {
      // shares: from weekly moves, as in the Risk section (many do not trade every day)
      const s = M.kind === 'stock' && window.MPMetrics ? ((R) => MPMetrics.volatility(R.map((r) => r.d), R.map((r) => r.c), H.k))(H.rows.filter((r) => !H.bad?.includes(r.d))) : volatility(H.rows, M.year || 252); if (isNum(s)) out.push(stat('Volatility, 1 year', `${nf(s, 1)}%`));
      if (!H.splits.some((x) => ms(x) > rows[0].t)) out.push(stat('Largest fall in period', `${nf(drawdown(rows), 1)}%`));
    }
    if (full && rows.length > 2 && !H.indexed) out.push(stat('Period average', val(M, mean(rows.map((r) => r.c)))));
    return out;
  }

  const U = { figureDates: () => data().sections?.equities?.fundamentalsDates, esc, nf, pct, cls, day, big, logo, name, ticks, MON, pct1: (x) => (isNum(x) ? `${signed(x, 1)}%` : '—'), priceHtml: (M) => priceHtml(M) };
  const starBtn = (s) => { const on = MPWatch.has(s); return btn('star', 'star', on ? 'On my watchlist' : 'Add to my watchlist').replace('<button ', `<button aria-pressed="${on}" `); };
  function headHtml(M, full) { return `<header class="ov-head">${M.logo || ''}<div class="ov-id"><h2 id="ovTitle">${esc(M.title)}</h2><p>${M.sub.filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join('')}</p></div><div class="ov-acts">${M.kind === 'stock' && window.MPWatch ? starBtn(M.id) : ''}${M.kind === 'stock' && window.MPExtra && isNum(data().sections?.equities?.rows?.find((r) => r.s === M.id)?.p) ? btn('share', 'share', 'Share a picture of the last 12 months') : ''}${full && M.kind === 'stock' ? btn('link', 'link', 'Copy a link to this share') : ''}${full ? btn('small', 'small', 'Back to the small view') : btn('full', 'full', 'Full screen')}${btn('close', 'close', 'Close')}</div><span class="sr ov-said" role="status"></span></header>`; }
  /** the sector page has its own layout (sectors.js) */
  function drawSector() {
    const { M, H, full } = st; const keep = box.querySelector('.ov-scroll')?.scrollTop || 0; const V = st.V = MPSectors.view(H.sector, { ...st.V, range: st.range }); st.range = V.range;
    box.innerHTML = `${headHtml(M, full)}${MPSectors.body(M, H.sector, V, U, full)}${full ? '' : `<footer class="ov-foot">${btn('full', 'full', 'Open full screen', 'Full screen')}</footer>`}`;
    if (full || phone()) box.style.left = box.style.top = '';
    const c = box.querySelector('.ov-chart'); MPSectors.draw(c, M, H.sector, V, U, full); if (!st.drawn || window.MPMotion?.recent()) window.MPMotion?.draw(c.querySelector('svg')); st.drawn = true;
    box.querySelector('.ov-scroll').scrollTop = keep; place();
  }
  function draw() {
    if (st.H?.sector) { root.classList.toggle('full', st.full); box.dataset.kind = 'sector'; return drawSector(); }
    const { M, H, full } = st; root.classList.toggle('full', full); box.dataset.kind = M.kind;
    const ranges = H && !H.day ? rangesFor(H) : [];
    if (ranges.length && !ranges.includes(st.range)) st.range = ranges.includes('1Y') ? '1Y' : ranges[ranges.length - 1];
    const rows = H?.rows.length ? inRange(H, st.range || 'All') : [];
    const seg = ranges.length > 1 ? `<div class="seg ov-seg" role="group" aria-label="Period">${ranges.map((r) => `<button type="button" data-ov-range="${r}" class="${r === st.range ? 'on' : ''}" aria-pressed="${r === st.range}">${r}</button>`).join('')}</div>` : '';
    const chg = rows.length > 1 && !H.day ? (M.rate ? rows[rows.length - 1].c - rows[0].c : (rows[rows.length - 1].c / rows[0].c - 1) * 100) : null;
    const split = H?.splits.filter((s) => rows.length && ms(s) > rows[0].t) || [];
    const splitNote = split.length ? `<p class="ov-note">The share count appears to have changed (split, bonus issue or consolidation) around ${esc(split.slice(-3).map(day).join(', '))}. Prices are as traded, so levels before and after are not comparable.</p>` : '';
    const chart = M.chart ? `<div class="ov-ctl">${seg}${isNum(chg) ? `<span class="${cls(chg)}">${M.rate ? `${signed(chg, M.d)}${M.pts || ' pts'}` : pct(chg)} <small class="muted">over the period</small></span>` : ''}</div><div class="ov-chart">${H ? '' : '<p class="ov-none">Loading the chart…</p>'}</div>${H?.error ? '<p class="ov-none">Could not load past values. Close this and try again.</p>' : ''}${H ? periodHtml(M, H, rows) : ''}${H?.indexed && rows.length ? `<p class="ov-note">The line was 100 on ${esc(day(H.rows[0].d))} and follows the average daily move of the stocks now in this sector.</p>` : ''}${splitNote}` : '';
    const figs = /^(stock|sector)$/.test(M.kind) ? window.MPMetrics?.figuresAsOf(data().sections?.equities?.fundamentalsDates, ['mc', 'pe', 'pb', 'dy'], day) : '';
    const stats = dl([...M.stats, ...(H ? derived(M, H, rows, full) : [])]) + (figs ? `<p class="ov-note">${esc(figs)}</p>` : '');
    const rets = H && !H.day ? returns(M, H) : [];
    const head = headHtml(M, full);
    const top = `<div class="ov-now">${priceHtml(M)}</div>${M.about ? `<p class="ov-about">${esc(M.about)}</p>` : ''}${M.kind === 'stock' && window.MPWatch ? MPWatch.popup(M.id) : ''}`;
    const retHtml = rets.length ? `<h3>${M.rate ? 'Change over time' : 'Price change'}</h3>${dl(rets.map((r) => stat(r.k, r.split ? 'Not comparable' : M.rate ? `${signed(r.x, M.d)}${M.pts || ' pts'}` : pct(r.x), r.split ? 'flat' : cls(r.x))))}` : '';
    const keep = box.querySelector('.ov-scroll')?.scrollTop || 0; const pen = document.activeElement?.id === 'wlNote' ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
    if (full) {
      const past = H ? pastHtml(M, H, rows, 5000) : '';
      box.innerHTML = `${head}<div class="ov-scroll"><div class="ov-grid"><div class="ov-main">${top}${chart}${H && M.kind === 'stock' && window.MPResults ? MPResults.full(M.id) : ''}${past ? `<div class="ov-h3"><h3>Past values</h3><button type="button" class="pill-btn" data-ov-act="csv">Download CSV</button></div><div class="table-wrap">${past}</div>` : ''}</div><aside class="ov-side"><h3>Key figures</h3>${stats}${retHtml}${peersHtml(M.peers, 12)}</aside></div></div>`;
    } else {
      const past = H ? pastHtml(M, H, rows, 5) : '';
      box.innerHTML = `${head}<div class="ov-scroll">${top}${chart}${stats}${H && M.kind === 'stock' && window.MPResults ? MPResults.small(M.id) : ''}${M.peers?.always ? peersHtml(M.peers, 6) : past ? `<h3>Latest values</h3>${past}` : ''}</div><footer class="ov-foot">${M.kind === 'stock' ? btn('link', 'link', 'Copy a link to this share', 'Copy link') : ''}${btn('full', 'full', 'Open full screen', 'Full screen')}</footer>`;
    }
    if (full && H && M.kind === 'stock') window.MPResults?.links(box);
    if (full || phone()) box.style.left = box.style.top = ''; // the chart is measured next: let the box take its full width first
    const c = box.querySelector('.ov-chart'); if (c && H && !H.error) { drawChart(c, M, H, rows, full); if (!st.drawn || window.MPMotion?.recent()) window.MPMotion?.draw(c.querySelector('svg')); st.drawn = true; }
    box.querySelector('.ov-scroll').scrollTop = keep; place();
    if (pen) { const n = box.querySelector('#wlNote'); n?.focus({ preventScroll: true }); n?.setSelectionRange(...pen); } // drawn again while a note is being typed
  }

  async function show(ref, at = {}) {
    const M = model(ref); if (!M) return false;
    const first = !st; const from = first ? document.activeElement : st.from;
    st = { ref, M, H: null, range: '1Y', full: st?.full || at.depth === 2, x: at.x ?? st?.x, y: at.y ?? st?.y, from };
    if (first) { root.classList.remove('full', 'closing'); [root, box].forEach((e) => e.getAnimations?.().forEach((a) => a.cancel())); root.hidden = false; document.documentElement.classList.add('ov-on'); depth = at.depth || 1; if (!at.depth) { base = bare(); window.history.pushState({ mpov: 1 }, '', address()); } } else window.history.replaceState({ mpov: depth }, '', address());
    box.querySelector('.ov-scroll')?.scrollTo(0, 0); draw(); if (first) window.MPMotion?.pop(box, { x: st.x, y: st.y, sheet: phone() }); box.focus({ preventScroll: true });
    const me = st; let H;
    try { [H] = await Promise.all([load(M), M.kind === 'stock' ? window.MPResults?.ready() : null]); } catch (e) { console.warn('overview', ref, e); H = { rows: [], splits: [], error: true }; }
    if (st !== me) return true;
    if (M.intraday) H.day = true;
    st.H = H; draw(); return true;
  }
  function setFull(on) {
    if (!st || st.full === on) return;
    if (on) { const was = box.getBoundingClientRect(); st.full = true; depth = 2; window.history.pushState({ mpov: 2 }, '', address()); draw(); window.MPMotion?.expand(box, was); box.focus({ preventScroll: true }); } else window.history.back();
  }
  const close = () => { if (st) window.history.go(-depth); };
  function hideNow() {
    const f = st?.from; const sheet = phone() && !st?.full; st = null; depth = 0; document.documentElement.classList.remove('ov-on'); root.classList.add('closing');
    const gone = () => { if (st) return; root.hidden = true; root.classList.remove('full', 'closing'); box.innerHTML = ''; };
    if (window.MPMotion) window.MPMotion.leave(root, box, { sheet }, gone); else gone();
    if (f?.isConnected) f.focus?.({ preventScroll: true }); }
  window.addEventListener('popstate', (e) => {
    const d = e.state?.mpov || 0; if (!st) return fromLink(d);
    if (d === 0) { hideNow(); fromLink(0); } else if (d === 1) { depth = 1; window.history.replaceState({ mpov: 1 }, '', address()); st.full = false; draw(); window.MPMotion?.pop(box, { x: st.x, y: st.y, sheet: phone() }); } else { depth = 2; st.full = true; draw(); }
  });

  // ---------- every share has an address of its own: #equities/SCOM opens its popup ----------
  let base = ''; let wanted = false; // base: the address under the popup; wanted: a link is waiting for the first prices
  const LINK = /^#equities\/([^/]+)$/;
  const bare = () => (LINK.test(location.hash) ? '#equities' : location.hash) || location.pathname + location.search;
  const address = () => (st.M.kind === 'stock' ? `#equities/${encodeURIComponent(st.M.id)}` : base || bare());
  /** open the share the address names; d: the history entry already belongs to a popup (the Forward button) */
  function fromLink(d = 0) {
    const m = LINK.exec(location.hash); wanted = false; if (!m) return;
    const rows = data().sections?.equities?.rows; if (!rows?.length) { wanted = true; return; }
    let s = m[1]; try { s = decodeURIComponent(s); } catch { /* a damaged link */ } s = s.trim().toUpperCase();
    if (!d) window.history.replaceState(null, '', '#equities'); // closing the popup leaves the page of all shares
    if (rows.some((r) => r.s === s)) show(`stock:${s}`, d ? { depth: d } : {});
  }
  async function copyLink(b) {
    const url = new URL(address(), location.href).href; let ok = true;
    try { await navigator.clipboard.writeText(url); } catch {
      const t = document.createElement('textarea'); t.value = url; t.style.cssText = 'position:fixed;opacity:0'; box.append(t); t.select(); try { ok = document.execCommand('copy'); } catch { ok = false; } t.remove(); b.focus({ preventScroll: true });
    }
    const say = ok ? 'Link copied' : 'Could not copy'; const was = b.getAttribute('aria-label'); const text = b.querySelector('span'); const live = box.querySelector('.ov-said'); if (live) live.textContent = say;
    b.classList.add('said'); b.title = say; if (text) text.textContent = say;
    setTimeout(() => { b.classList.remove('said'); b.title = was; if (text) text.textContent = 'Copy link'; if (live) live.textContent = ''; }, 2000);
  }

  function csv() {
    const { M, H, range } = st; const rows = inRange(H, range || 'All'); const vol = rows.some((r) => isNum(r.v));
    const text = [['Date', M.unit && !H.indexed ? `Value (${M.unit})` : 'Value', ...(vol ? ['Volume'] : [])].join(','), ...rows.map((r) => [r.d, H.indexed ? r.c.toFixed(4) : r.c, ...(vol ? [r.v ?? ''] : [])].join(','))].join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([`\ufeff${text}\r\n`], { type: 'text/csv;charset=utf-8' })); a.download = `${M.title}_${rows[0].d}_to_${rows[rows.length - 1].d}.csv`.replace(/[^\w.-]+/g, '-'); document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  function share(b) {
    const { M, H } = st; const r = data().sections.equities.rows.find((x) => x.s === M.id); if (!H || H.error) return;
    const year = inRange(H, '1Y'), cut = H.splits.filter((s) => ms(s) > year[0]?.t).pop(); // prices before a bonus issue are not comparable
    window.MPShare(b, () => window.MPExtra.shareStock({ s: M.id, name: M.title, price: r.p, pct: r.pct, day: String(data().sections.equities.asOf || '').slice(0, 10), when: day(String(data().sections.equities.asOf || '').slice(0, 10)), rows: cut ? year.filter((x) => x.t >= ms(cut)) : year }));
  }

  root.addEventListener('click', (e) => {
    if (e.target === root.firstElementChild) return close();
    const b = e.target.closest('button'); const row = e.target.closest('tr[data-ov]');
    if (b?.dataset.scMode || b?.dataset.scPick) {
      const sel = b.dataset.scMode ? `[data-sc-mode="${b.dataset.scMode}"]` : `[data-sc-pick="${b.dataset.scPick}"]`;
      if (b.dataset.scMode) st.V.mode = b.dataset.scMode; else MPSectors.toggle(st.V, b.dataset.scPick);
      draw(); box.querySelector(sel)?.focus({ preventScroll: true }); return;
    }
    if (b?.dataset.ovRange) { st.range = b.dataset.ovRange; draw(); box.querySelector(`[data-ov-range="${st.range}"]`)?.focus({ preventScroll: true }); }
    else if (b?.dataset.ovAct === 'close') close(); else if (b?.dataset.ovAct === 'full') setFull(true); else if (b?.dataset.ovAct === 'small') setFull(false); else if (b?.dataset.ovAct === 'csv') csv(); else if (b?.dataset.ovAct === 'share') share(b); else if (b?.dataset.ovAct === 'link') copyLink(b);
    else if (b?.dataset.ovAct === 'star') { MPWatch.toggle(st.M.id); draw(); box.querySelector(MPWatch.has(st.M.id) ? '#wlNote' : '[data-ov-act=star]')?.focus({ preventScroll: true }); }
    else if (row) show(row.dataset.ov);
  });
  document.addEventListener('keydown', (e) => {
    if (!st) { if (e.key === 'Enter' && e.target.matches?.('[data-ov]:not(a, button)')) { const r = e.target.getBoundingClientRect(); e.preventDefault(); show(e.target.dataset.ov, { x: r.left + 40, y: r.bottom }); } return; }
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); if (st.full) setFull(false); else close(); }
    else if (e.key === 'Enter' && e.target.matches?.('tr[data-ov]')) show(e.target.dataset.ov);
    else if (e.key === 'Tab') { const f = [...box.querySelectorAll('button, textarea, [tabindex="0"], a[href]')].filter((x) => x.offsetParent !== null || x.tagName === 'svg'); if (!f.length) return; const a = document.activeElement; if (e.shiftKey && (a === f[0] || a === box)) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && a === f[f.length - 1]) { e.preventDefault(); f[0].focus(); } }
  }, true);

  // ---------- opening: right-click and press-and-hold ----------
  /** ref under an element: data-ov, or an NSE ticker in a table row that carries none (history table, portfolio) */
  function refAt(t) {
    if (!t?.closest || t.closest('input, select, textarea')) return null;
    const a = t.closest('[data-ov]'); const link = t.closest('a[href]'); if (link && a !== link && a?.contains(link)) return null; // links keep their own menu
    if (a) return a.dataset.ov;
    const tr = t.closest('tr'); const s = (tr?.querySelector('td.sym[data-sort]')?.dataset.sort || tr?.querySelector('.pf-stock b')?.textContent || '').trim();
    return s && (data().sections?.equities?.rows || []).some((r) => r.s === s) ? `stock:${s}` : null;
  }
  // a plain click or tap opens it too, unless it landed on something with a job of its own
  document.addEventListener('click', (e) => {
    if (st || !e.target.closest?.('#sections, .tape') || e.target.closest('a, button, input, select, label, summary, th, svg.hist-svg') || String(getSelection() || '')) return;
    const ref = refAt(e.target); if (ref) show(ref, { x: e.clientX, y: e.clientY });
  });
  let hold = null, heldAt = 0, swallow = false, touch = false;
  const drop = () => { if (hold) { clearTimeout(hold.timer); hold = null; } };
  document.addEventListener('pointerdown', (e) => {
    drop(); swallow = false; touch = e.pointerType !== 'mouse'; if (!touch || !e.isPrimary) return;
    const ref = refAt(e.target); if (!ref || e.target.closest('svg.hist-svg')) return;
    const p = { x: e.clientX, y: e.clientY, ref };
    p.timer = setTimeout(() => { hold = null; fire(p); }, HOLD_MS); hold = p;
  }, true);
  function fire(p) { heldAt = Date.now(); swallow = true; navigator.vibrate?.(12); getSelection()?.removeAllRanges(); show(p.ref, { x: p.x, y: p.y }); }
  document.addEventListener('pointermove', (e) => { if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > MOVE_PX) drop(); }, true);
  for (const ev of ['pointerup', 'pointercancel']) document.addEventListener(ev, drop, true);
  document.addEventListener('scroll', drop, true);
  // the finger lifts over the popup that just opened: that tap must not press or close anything
  document.addEventListener('click', (e) => { if (!swallow) return; swallow = false; if (Date.now() - heldAt < 8000) { e.preventDefault(); e.stopPropagation(); } }, true);
  document.addEventListener('contextmenu', (e) => {
    if (e.shiftKey) return; const ref = refAt(e.target);
    if (touch && (swallow || root.contains(e.target))) { e.preventDefault(); return; } // the hold timer has already opened it
    if (!ref) return; e.preventDefault(); drop();
    let { clientX: x, clientY: y } = e; if (!x && !y) { const r = e.target.getBoundingClientRect(); x = r.left + 40; y = r.bottom; } // menu key
    if (touch) fire({ ref, x, y }); else show(ref, st ? {} : { x, y });
  });

  // new prices while it is open: refresh the header, and the chart's last point, without losing the period or place
  window.addEventListener('mp:data', async () => {
    if (!st) { if (wanted) fromLink(); return; } const M = model(st.ref); if (!M || (M.price === st.M.price && M.pct === st.M.pct) || !st.H) return;
    const me = st; let H; try { H = await load(M); } catch { return; } if (st !== me) return;
    if (M.intraday) H.day = true; const act = document.activeElement; const inside = box.contains(act) && act !== box ? act.dataset?.ovRange || act.dataset?.ovAct : null; const kind = act?.dataset?.ovRange ? 'range' : 'act';
    st.M = M; st.H = H; draw(); if (inside) box.querySelector(`[data-ov-${kind}="${inside}"]`)?.focus({ preventScroll: true });
  });
  let rz = 0; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (st) draw(); }, 150); });

  window.MPOverview = { open: show, close };
  fromLink();
})();
