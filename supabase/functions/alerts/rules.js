// Pure alert rules: market snapshot in, alerts out. No network, no database, so node can test it.

export const DEFAULTS = {
  auction: true,
  cbr: true,
  tbill: false,
  price: { on: true, at: 8, rise: false, all: false },   // % fall from the previous close (NSE limit is 10%)
  news: true,
  oil: { on: true, at: 3, fall: false },                 // Brent, % move on the day
  targets: {},                                           // { SCOM: { up: { at: 40, set: 'ISO time' }, down: {...} } }
  quiet: true,                                           // hold everything between 22:00 and 06:00 EAT
};

// Words that must appear in a headline for it to count as news about the company.
// Tickers whose plain name is ambiguous (BAT, Liberty, Jubilee, Standard) use the longer form only.
export const NEWS_WORDS = {
  ABSA: ['Absa Bank Kenya', 'Absa Kenya'], AMAC: ['Africa Mega Agricorp'], BAT: ['BAT Kenya', 'British American Tobacco Kenya'],
  BKG: ['BK Group', 'Bank of Kigali'], BOC: ['BOC Kenya', 'BOC Gases'], BRIT: ['Britam'], CARB: ['Carbacid'],
  CGEN: ['Car & General', 'Car and General'], CIC: ['CIC Insurance', 'CIC Group'], COOP: ['Co-op Bank', 'Co-operative Bank'],
  CRWN: ['Crown Paints'], CTUM: ['Centum'], DTK: ['Diamond Trust', 'DTB Kenya', 'DTB'], EABL: ['EABL', 'East African Breweries'],
  EGAD: ['Eaagads'], EQTY: ['Equity Group', 'Equity Bank'], EVRD: ['Eveready East Africa'], FMLY: ['Family Bank'],
  FTGH: ['Flame Tree'], GLD: ['NewGold ETF'], HAFR: ['Home Afrika'], HFCB: ['HF Group', 'HFCB', 'HFC'], IMH: ['I&M Group', 'I&M Bank', 'I&M'],
  JUB: ['Jubilee Holdings', 'Jubilee Insurance'], KAPC: ['Kapchorua'], KCB: ['KCB'], KEGN: ['KenGen'], KNRE: ['Kenya Re'],
  KPC: ['Kenya Pipeline', 'KPC'], KPLC: ['Kenya Power', 'KPLC'], KQ: ['Kenya Airways', 'KQ'], KUKZ: ['Kakuzi'], KURV: ['Kurwitu'],
  LBTY: ['Liberty Kenya'], LIMT: ['Limuru Tea'], LKL: ['Longhorn Publishers'], NBV: ['Nairobi Business Ventures'], NCBA: ['NCBA'],
  NMG: ['Nation Media'], NSE: ['Nairobi Securities Exchange'], OCH: ['Olympia Capital'], PORT: ['Portland Cement', 'EAPC'],
  QMRT: ['Quickmart', 'QuickMart'], SASN: ['Sasini'], SBIC: ['Stanbic Holdings', 'Stanbic Bank Kenya', 'Stanbic Kenya'], SCAN: ['Scangroup'],
  SCBK: ['Standard Chartered Kenya', 'StanChart Kenya', 'Standard Chartered Bank Kenya'], SCOM: ['Safaricom', 'M-Pesa', 'M-PESA'],
  SGL: ['Standard Group'], SKL: ['Shri Krishana'], SLAM: ['Sanlam Kenya', 'Sanlam Allianz'], SMER: ['Sameer Africa'],
  TOTL: ['TotalEnergies Marketing Kenya', 'TotalEnergies Kenya'], TPSE: ['TPS Eastern', 'Serena Hotels'], TRFC: ['TRIFIC'], TCL: ['TransCentury', 'Trans-Century'],
  UCHM: ['Uchumi'], UMME: ['Umeme'], UNGA: ['Unga Group'], WTK: ['Williamson Tea'], BAMB: ['Bamburi'], XPRS: ['Express Kenya'],
  HBE: ['Homeboyz Entertainment'], ILAM: ['ILAM Fahari', 'Fahari I-REIT'], LAPR: ['Laptrust Imara', 'Imara I-REIT'],
};

const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const n2 = (x) => x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const nice = (iso) => (/^\d{4}-\d\d-\d\d/.test(iso || '') ? `${+iso.slice(8, 10)} ${MON[+iso.slice(5, 7) - 1]}` : '');

/** Nairobi clock (UTC+3, no daylight saving). */
export function eat(now) {
  const d = new Date(now + 3 * 3600e3).toISOString();
  return { date: d.slice(0, 10), min: +d.slice(11, 13) * 60 + +d.slice(14, 16), dow: new Date(now + 3 * 3600e3).getUTCDay() };
}
export const isQuiet = (now) => { const m = eat(now).min; return m >= 22 * 60 || m < 6 * 60; };

/** True while this person's quiet hours hold messages back. */
export const isHeld = (settings, now) => cleanSettings(settings).quiet && isQuiet(now);

const MAX_TRIES = 7;
/** Which parts of a logged alert failed and should be tried again now. Waits double: 5, 10, 20 ... minutes after the
 *  alert, about five hours in all. A price or oil move from an earlier day is old news, so it is dropped. */
export function retryDue(row, on, now) {
  const failed = (r) => r === null || r === undefined || r.startsWith('error');   // null: the run stopped before it could write the result
  const age = now - Date.parse(row.sent_at); const tries = row.tries || 1;
  const old = ['price', 'oil'].includes(row.kind) && eat(Date.parse(row.sent_at)).date !== eat(now).date;
  if (old || tries >= MAX_TRIES || age > 864e5 || age < (5 * 2 ** (tries - 1) - 0.5) * 60e3) return { push: false, email: false };
  return { push: !!on.push && failed(row.push_result), email: !!on.email && failed(row.email_result) };
}

/** Stored settings are partial and user-editable: merge over the defaults and keep only sane values. */
export function cleanSettings(a) {
  const o = a && typeof a === 'object' ? a : {};
  const bool = (v, d) => (typeof v === 'boolean' ? v : d);
  const pick = (v, lo, hi, d) => (num(+v) !== null && +v >= lo && +v <= hi ? +v : d);
  const targets = {};
  for (const [s, t] of Object.entries(o.targets && typeof o.targets === 'object' ? o.targets : {}).slice(0, 40)) {
    const ok = Object.fromEntries(['up', 'down'].filter((d) => num(t?.[d]?.at) > 0).map((d) => [d, { at: t[d].at, set: String(t[d].set || '').slice(0, 24) }]));
    if (Object.keys(ok).length) targets[s] = ok;
  }
  const D = DEFAULTS; const p = o.price || {}; const b = o.oil || {};
  return {
    auction: bool(o.auction, D.auction), cbr: bool(o.cbr, D.cbr), tbill: bool(o.tbill, D.tbill), news: bool(o.news, D.news), quiet: bool(o.quiet, D.quiet), targets,
    price: { on: bool(p.on, D.price.on), at: pick(p.at, 2, 10, D.price.at), rise: bool(p.rise, D.price.rise), all: bool(p.all, D.price.all) },
    oil: { on: bool(b.on, D.oil.on), at: pick(b.at, 1, 20, D.oil.at), fall: bool(b.fall, D.oil.fall) },
  };
}

const eqRows = (snap) => snap?.sections?.equities?.rows || [];
const eqDate = (snap) => String(snap?.sections?.equities?.asOf || '').slice(0, 10);

/**
 * Update the checker's memory from a snapshot.
 * open: before 09:30 the feed still shows yesterday's moves, so those price/% pairs are remembered and a
 *       stock only counts once it differs from them (that is, once it has actually traded today).
 * cbr / tbill: the newest announcement and when this checker first saw it (null = baseline, never alerted).
 */
export function updateMemory(mem, snap, now) {
  const t = eat(now); const out = { ...mem };
  if (t.min < 570) out.open = { date: t.date, rows: Object.fromEntries(eqRows(snap).map((r) => [r.s, `${r.p}|${r.pct}`])) };
  const cbr = (snap?.sections?.macro?.indicators || []).find((x) => x.key === 'cbr');
  if (cbr?.asOf && num(cbr.value) !== null && (!mem.cbr || cbr.asOf > mem.cbr.asOf)) {
    out.cbr = { asOf: cbr.asOf, value: cbr.value, prev: num(cbr.prev), seenAt: mem.cbr ? new Date(now).toISOString() : null };
  }
  const tb = snap?.sections?.fixedIncome?.tbills?.latest || [];
  const tDate = tb.map((x) => x.date).sort().at(-1);
  if (tDate && (!mem.tbill || tDate > mem.tbill.asOf)) {
    out.tbill = { asOf: tDate, rows: tb.filter((x) => x.date === tDate).map((x) => ({ tenor: x.tenor, rate: x.rate, prev: x.prev })), seenAt: mem.tbill ? new Date(now).toISOString() : null };
  }
  // Auction results: id -> when first seen (null for the ones already out when the checker started)
  const auctions = auctionList(snap); const done = auctions.filter((a) => a.status === 'result').map((a) => a.id);
  if (auctions.length) out.results = Object.fromEntries(done.map((id) => [id, mem.results ? (id in mem.results ? mem.results[id] : new Date(now).toISOString()) : null]));
  return out;
}

/** Stocks that have really traded today: right day, session started, and changed since the pre-open picture. */
function tradedToday(snap, mem, now) {
  const t = eat(now);
  if (t.dow === 0 || t.dow === 6 || t.min < 570 || t.min > 1050 || eqDate(snap) !== t.date) return [];
  const open = mem.open?.date === t.date ? mem.open.rows : null;
  if (!open && t.min < 600) return [];              // no pre-open picture today: wait until trading is well under way
  return eqRows(snap).filter((r) => num(r.p) !== null && !(open && open[r.s] === `${r.p}|${r.pct}`));
}

/** A target fires once. Its key carries the time it was set, so setting it again arms it again. */
function targetAlerts(targets, rows) {
  const out = [];
  for (const r of rows) for (const [dir, t] of Object.entries(targets[r.s] || {})) {
    if (dir === 'up' ? r.p < t.at : r.p > t.at) continue;
    out.push({ key: `target:${r.s}:${dir}:${t.at}:${t.set}`, kind: 'target', url: `./#equities/${encodeURIComponent(r.s)}`, title: `${r.s} reached your target of KES ${n2(t.at)}`, body: `It ${dir === 'up' ? 'rose' : 'fell'} to KES ${n2(r.p)}${num(r.pct) !== null ? `, ${r.pct >= 0 ? 'up' : 'down'} ${Math.abs(r.pct).toFixed(1)}% today` : ''}.` });
  }
  return out;
}

function priceAlerts(cfg, watch, rows, now) {
  if (!cfg.on) return [];
  const t = eat(now); const W = new Set(watch); const out = [];
  for (const r of rows) {
    const pct = num(r.pct); if (pct === null) continue;
    if (!cfg.all && !W.has(r.s)) continue;
    if (Math.abs(pct) > 10.6) continue;             // beyond the daily limit: a split, a first listing day or a bad tick
    const fall = pct < 0; if (!fall && !cfg.rise) continue;
    const size = Math.abs(pct); if (size < cfg.at) continue;
    const limit = size >= 9.5; const dir = fall ? 'down' : 'up';
    out.push({
      key: `price:${r.s}:${t.date}:${dir}:${limit ? 'limit' : 'near'}`, kind: 'price', url: `./#equities/${encodeURIComponent(r.s)}`,
      title: `${r.s} ${dir} ${size.toFixed(1)}%${limit ? ', at the daily limit' : ''}`,
      body: `KES ${n2(r.p)}${num(r.pc) !== null ? `, from ${n2(r.pc)} at the previous close` : ''}. NSE prices can move 10% a day at most.`,
    });
  }
  return out;
}

function oilAlerts(cfg, snap, now) {
  if (!cfg.on) return [];
  const q = (snap?.sections?.commodities?.quotes || []).find((x) => x.symbol === 'BZ=F' || /brent/i.test(x.name || ''));
  const pct = num(q?.pct); const m = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d)/.exec(q?.time || '');
  if (pct === null || !m) return [];
  const at = Date.parse(`${m[1]}T${m[2]}:00+03:00`);
  if (now - at > 6 * 3600e3) return [];             // market closed: the last move is old news
  if (Math.abs(pct) < cfg.at || (pct < 0 && !cfg.fall)) return [];
  const day = eat(at - 3 * 3600e3).date;            // Brent's trading day turns over around 01:00-02:00 in Nairobi
  const dir = pct > 0 ? 'up' : 'down';
  return [{ key: `oil:${day}:${dir}`, kind: 'oil', url: './#commodities', title: `Brent crude ${dir} ${Math.abs(pct).toFixed(1)}%`, body: `$${n2(q.price)} a barrel${num(q.pct7d) !== null ? `, ${q.pct7d >= 0 ? 'up' : 'down'} ${Math.abs(q.pct7d).toFixed(1)}% over the week` : ''}.` }];
}

const TYPE = { primary: 'bond auction', tap: 'tap sale', switch: 'switch auction', buyback: 'bond buyback' };
const auctionList = (snap) => { const l = snap?.sections?.fixedIncome?.auctions; return Array.isArray(l) ? l.filter((a) => a?.id) : []; };
const names = (a) => (a.issues || []).filter((x) => typeof x === 'string').join(', ');
const bn = (m) => `KES ${m >= 1000 ? `${+(m / 1000).toFixed(1)} billion` : `${m} million`}`;
const auctionTitle = (a) => `CBK ${TYPE[a.type] || 'bond auction'}${names(a) ? `: ${names(a)}` : ''}`;
const https = (u) => (/^https:\/\//.test(u || '') ? u : './#fixed');

/** Open sales, by bid deadline (the snapshot's own status is only as fresh as the last build). */
function auctionAlerts(snap, now) {
  const today = eat(now).date;
  return auctionList(snap).filter((a) => (a.saleEnd || a.auctionDate || a.settlementDate || '') >= today && a.status !== 'result').map((a) => {
    const bits = [];
    if (num(a.offeredM)) bits.push(`${bn(a.offeredM)} on offer`);
    const cp = (a.bonds || []).map((b) => num(b?.coupon)).filter((x) => x);
    if (cp.length) bits.push(`coupon ${[...new Set(cp)].map((x) => `${x}%`).join(' / ')}`);
    if (a.saleEnd) bits.push(`bids close ${nice(a.saleEnd)}`); else if (a.auctionDate) bits.push(`auction on ${nice(a.auctionDate)}`);
    const b = bits.join(', ');
    return { key: `auction:${a.id}`, kind: 'auction', url: https(a.prospectusUrl), title: auctionTitle(a), body: b ? `${b[0].toUpperCase()}${b.slice(1)}.` : 'Details are on the site.' };
  });
}
function resultAlerts(snap, mem, since, now) {
  return auctionList(snap).filter((a) => a.status === 'result' && fresh(mem.results?.[a.id], since, now)).map((a) => ({
    key: `auction-result:${a.id}`, kind: 'auction', url: https(a.resultsUrl), title: `Results: ${auctionTitle(a)}`,
    body: num(a.acceptedM) ? `CBK accepted ${bn(a.acceptedM)}${num(a.offeredM) ? ` against ${bn(a.offeredM)} on offer` : ''}.` : 'Results are on the site.',
  }));
}

const fresh = (seenAt, since, now) => seenAt && Date.parse(seenAt) > since && now - Date.parse(seenAt) < 48 * 3600e3;

function cbrAlerts(mem, since, now) {
  const c = mem.cbr; if (!c || !fresh(c.seenAt, since, now)) return [];
  const d = c.prev === null ? 0 : +(c.value - c.prev).toFixed(4);
  return [{ key: `cbr:${c.asOf}`, kind: 'cbr', url: './#macro', title: d === 0 ? `CBK holds its rate at ${c.value}%` : `CBK ${d < 0 ? 'cuts' : 'raises'} its rate to ${c.value}%`, body: `${d === 0 ? 'No change' : `From ${c.prev}%`}. Central Bank Rate dated ${nice(c.asOf)}.` }];
}
function tbillAlerts(mem, since, now) {
  const c = mem.tbill; if (!c?.rows?.length || !fresh(c.seenAt, since, now)) return [];
  return [{ key: `tbill:${c.asOf}`, kind: 'tbill', url: './#fixed', title: 'New T-bill rates', body: c.rows.map((r) => `${r.tenor}-day ${r.rate.toFixed(2)}%`).join(', ') + '.' }];
}

// ---------- news ----------
const plain = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// Two headlines are one story when they share most of their words, or two telling words besides the company's name
const DULL = new Set(['kenya', 'kenyan', 'group', 'bank', 'shares', 'stock', 'market', 'with', 'from', 'after', 'over', 'into', 'more', 'than', 'this', 'that', 'will', 'year', '2026', '2027', '2028'].map((w) => w.slice(0, 6)));
const words = (sym, s) => { const own = new Set((NEWS_WORDS[sym] || []).flatMap((w) => plain(w).split(' '))); return new Set(plain(s).split(' ').filter((w) => w.length > 3 && !own.has(w)).map((w) => w.slice(0, 6)).filter((w) => !DULL.has(w))); };
const similar = (sym, a, b) => { const A = words(sym, a), B = words(sym, b); if (!A.size || !B.size) return false; let n = 0; for (const w of A) if (B.has(w)) n++; return n >= 2 || n / Math.min(A.size, B.size) >= 0.6; };
// Several companies lend their name to teams and tournaments
const SPORT = /\b(fc|football|soccer|league|coach|match|golf|golfers?|strokes|invitational|rugby|volleyball|basketball|handball|tournament|championships?|shabana|gor mahia|afc leopards|striker|midfielder|goalkeeper|goals?|kpl|harambee stars)\b/i;
const hash = (s) => { let h = 5381; for (const c of s) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0; return h.toString(36); };

export const isSport = (i) => SPORT.test(i.title) || /sport/i.test(i.source || '');
export const mentions = (sym, title) => !/\baland equity\b/i.test(title) && (NEWS_WORDS[sym] || []).some((w) => ` ${plain(title)} `.includes(` ${plain(w)} `));
export const newsUrl = (syms) => `https://news.google.com/rss/search?q=${encodeURIComponent(`(${[syms].flat().flatMap((s) => NEWS_WORDS[s]).map((w) => `"${w}"`).join(' OR ')}) Kenya when:1d`)}&hl=en-KE&gl=KE&ceid=KE:en`;

const unent = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').trim();
export function parseRss(xml) {
  return [...String(xml).matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, x]) => {
    const g = (t) => { const m = new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`).exec(x); return m ? unent(m[1]) : ''; };
    const source = g('source'); let title = g('title');
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -source.length - 3);
    return { title, source, link: g('link'), ts: Date.parse(g('pubDate')) || 0 };
  }).filter((i) => i.title && /^https:\/\//.test(i.link));
}

/** Merge fresh headlines into the per-stock list kept in memory: relevant, under 24 h old, one per story. */
export function mergeNews(old, sym, items, now) {
  const keep = (old || []).filter((x) => now - x.ts < 36 * 3600e3 && !isSport(x) && mentions(sym, x.title));
  for (const i of [...items].sort((a, b) => a.ts - b.ts)) {
    if (now - i.ts > 24 * 3600e3 || i.ts > now + 3600e3 || isSport(i) || !mentions(sym, i.title)) continue;
    if (keep.some((k) => similar(sym, k.title, i.title))) continue;
    keep.push({ id: hash(plain(i.title)), title: i.title.slice(0, 200), source: i.source.slice(0, 60), link: i.link.slice(0, 900), ts: i.ts });
  }
  return keep.slice(-12);
}
function newsAlerts(watch, news, since, now) {
  const out = []; const seen = new Set();
  for (const s of watch) for (const i of news?.[s] || []) {
    if (i.ts <= since || now - i.ts > 24 * 3600e3 || seen.has(i.id)) continue;
    seen.add(i.id);
    out.push({ key: `news:${i.id}`, kind: 'news', url: i.link, title: `${s}: ${i.title}`, body: i.source ? `Reported by ${i.source}.` : '' });
  }
  return out;
}

/** Every alert that currently applies to one person. The caller drops those already in alert_log. */
export function alertsFor({ settings, watch, since, snap, mem, news, now }) {
  const c = cleanSettings(settings); const w = [...new Set(watch || [])]; const s = Date.parse(since) || now;
  if (c.quiet && isQuiet(now)) return [];
  const rows = tradedToday(snap, mem, now);
  return [
    ...(c.cbr ? cbrAlerts(mem, s, now) : []), ...(c.auction ? [...auctionAlerts(snap, now), ...resultAlerts(snap, mem, s, now)] : []), ...(c.tbill ? tbillAlerts(mem, s, now) : []),
    ...targetAlerts(c.targets, rows), ...priceAlerts(c.price, w, rows, now), ...oilAlerts(c.oil, snap, now), ...(c.news ? newsAlerts(w, news, s, now) : []),
  ];
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const absolute = (url, site) => { try { const u = new URL(url || './', site); return u.protocol === 'https:' ? u.href : site; } catch { return site; } };

/** One email for everything found in a check. */
export function emailFor(list, site) {
  const subject = list.length === 1 ? list[0].title : `${list.length} market alerts: ${list[0].title}`;
  const rows = list.map((a) => `<tr><td style="padding:14px 0;border-bottom:1px solid #ddd"><a href="${esc(absolute(a.url, site))}" style="color:#002060;font-weight:bold;text-decoration:none">${esc(a.title)}</a><br><span style="color:#444">${esc(a.body)}</span></td></tr>`).join('');
  const manage = `${site}?alerts=1`;
  return {
    subject: subject.slice(0, 180),
    html: `<div style="font:15px/1.5 Georgia,serif;color:#111;max-width:560px"><table role="presentation" width="100%" cellspacing="0">${rows}</table><p style="font-size:12px;color:#666">You turned on these alerts in Market Pulse. <a href="${esc(manage)}" style="color:#666">Change or turn off alerts</a>. Prices may be delayed; this is not investment advice.</p></div>`,
    text: `${list.map((a) => `${a.title}\n${a.body}\n${absolute(a.url, site)}`).join('\n\n')}\n\nChange or turn off alerts: ${manage}`,
  };
}
