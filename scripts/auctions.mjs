// Treasury bond auctions: primary offers, tap sales, switch auctions and buybacks.
//
// CBK lists every prospectus and every result notice in two tables served by the same public
// statistics endpoint as the rest of the CBK data (see cbk.mjs). Each row is a title and a PDF
// link; the numbers are only in the PDF, so new PDFs are read once with pdftotext and kept.
//   scripts/data/bond-docs.json   parsed notices committed with the code (the starting set)
//   site/data/bond-docs.json      the same plus anything new, republished with every build
// A build therefore downloads a PDF only when CBK posts a new one.
//
// `node scripts/auctions.mjs --seed` rebuilds scripts/data/bond-docs.json (needs pdftotext).

import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cbkRows, dmy } from './cbk.mjs';

export const DOC_VERSION = 1; // raise when the parsers change, so old cached notices are read again
const LISTS = { result: 16337, offer: 16333 };
const DAY = 864e5;
const SINCE = '2025-01-01';
const SEED = new URL('./data/bond-docs.json', import.meta.url);
const UA = 'Mozilla/5.0 (compatible; nse-market-site/1.0; +https://ericmkmarkets.github.io/nse-market-site/)';

// ---------- small parsers ----------
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MRE = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*';
const DATE_RE = new RegExp([
  '(\\d{1,2})[/.-](\\d{1,2})[/.-](\\d{4}|\\d{2})(?!\\d)', // 22/09/2025, 11-05-26 (day first)
  `(?<!\\d)(\\d{1,2})(?:st|nd|rd|th)?[-,\\s]+${MRE}\\.?[-,\\s]+(\\d{4}|\\d{2})(?!\\d)`, // 15-Dec-2026, 25th June 2026
  `${MRE}\\.?[\\s,]+(\\d{1,2})(?:st|nd|rd|th)?\\s*,?\\s*(\\d{4})(?!\\d)`, // January 11, 2027
].join('|'), 'gi');

/** Every date in a text, in reading order, as YYYY-MM-DD. */
export function findDates(text) {
  const out = [];
  for (const m of String(text).matchAll(DATE_RE)) {
    const [d, mo, y] = m[1] ? [m[1], +m[2], m[3]] : m[4] ? [m[4], MON.indexOf(m[5].toLowerCase()) + 1, m[6]] : [m[8], MON.indexOf(m[7].toLowerCase()) + 1, m[9]];
    if (+d < 1 || +d > 31 || mo < 1 || mo > 12) continue;
    out.push(`${y.length === 2 ? `20${y}` : y}-${String(mo).padStart(2, '0')}-${d.padStart(2, '0')}`);
  }
  return out;
}

/** "FXD1-2026-30" / "IFBI/2023/17" -> "FXD1/2026/030"; T-bills keep CBK's "2704/091". */
const issueName = (a, b, c) => `${a.toUpperCase().replace(/I$/, '1')}/${b}/${/^\d+$/.test(c) ? c.padStart(3, '0') : c}`;
export function findIssues(text, { bills = false } = {}) {
  const re = bills ? /\b((?:FXD|IFB|SDB)[\dI])\s*[/-]\s*(\d{4})\s*[/-]\s*(\d{1,3}(?:\.\d)?)|\b(\d{4})[/-](091|182|364)\b/gi : /\b((?:FXD|IFB|SDB)[\dI])\s*[/-]\s*(\d{4})\s*[/-]\s*(\d{1,3}(?:\.\d)?)/gi;
  return [...new Set([...String(text).matchAll(re)].map((m) => (m[1] ? issueName(m[1], m[2], m[3]) : `${m[4]}/${m[5]}`)))];
}

export const auctionType = (s) => (/switch/i.test(s) ? 'switch' : /buy\s*-?\s*back/i.test(s) ? 'buyback' : /\btap\s*-?(sales?)?\b/i.test(s) ? 'tap' : 'primary');
const isins = (s) => s.match(/KE\d{10}/g) || [];
const lines = (t) => t.split('\n').filter((l) => l.trim());
const between = (t, from, to) => { const m = from.exec(t); if (!m) return ''; const rest = t.slice(m.index); const e = to.exec(rest.slice(m[0].length)); return e ? rest.slice(0, m[0].length + e.index) : rest; };
const sum = (xs) => (xs.length && xs.every((x) => x !== null) ? +xs.reduce((a, b) => a + b, 0).toFixed(2) : null);

/** One row of a results table: a value per bond, plus the total column when there is one. */
function row(text, label, n) {
  const l = lines(text).find((x) => label.test(x)); if (!l) return { each: Array(n).fill(null), total: null };
  const v = (l.replace(label, ' ').match(/(?<![\d.,])\d[\d,]*(?:\.\d+)?/g) || []).map((x) => parseFloat(x.replace(/,/g, '')));
  if (v.length === n + 1) return { each: v.slice(0, n), total: v[n] };
  if (v.length === n) return { each: v, total: n === 1 ? v[0] : null };
  return { each: Array(n).fill(null), total: v.length === 1 ? v[0] : null };
}

// ---------- PDF text -> facts ----------
export function parseResult(title, text) {
  const head = text.split(/FORTHCOMING/i)[0];
  const type = auctionType(`${title} ${lines(head).slice(0, 4).join(' ')}`);
  const table = lines(head).find((l) => /^\s*(TENOR|ISSUE\s+NUMBER)/i.test(l) && findIssues(l).length) || '';
  const issues = findIssues(table); const n = issues.length;
  const settlementDate = findDates(/DATED\s+([^\n]*)/i.exec(head)?.[1] || '')[0] || findDates(title)[0] || null;
  if (!n || !settlementDate) throw new Error('no issue or date in the result notice');
  const R = {
    offered: row(head, /Total (?:Advertised )?Amount(?: Offered)?\s*\([^)]*\)/i, n), bids: row(head, /Total Bids Received[^(]*\([^)]*\)/i, n),
    accepted: row(head, /(?:Amount Accepted|Total Bids Accepted at Cost)\s*\([^)]*\)/i, n), perf: row(head, /Performance Rate\s*\(%\)/i, n),
    cover: row(head, /Bid-to-Cover Ratio/i, n), market: row(head, /Market Weighted Average Rate\s*\(%\)/i, n),
    avg: row(head, /(?:Weighted Average Rate of Accepted Bids|Allocated average rate for accepted bids)\s*\(%\)/i, n),
    price: row(head, /(?:Price per Kshs 100 at average yield|Adjusted Average Price\s*\([^)]*\))/i, n), coupon: row(head, /Coupon Rate\s*\(%\)/i, n),
  };
  const total = (r) => r.total ?? sum(r.each);
  const dest = lines(head).find((l) => /DESTINATION BOND/i.test(l));
  const ids = isins(dest || lines(head).find((l) => /^\s*ISINS?\b/i.test(l)) || '');
  const due = findDates(lines(head).find((l) => /^\s*Due Dates?/i.test(l)) || '');
  const offeredM = R.offered.total, acceptedM = total(R.accepted), bidsM = total(R.bids);
  if (acceptedM === null || R.avg.each.some((x) => x === null)) throw new Error('result table not recognised');
  return {
    kind: 'result', type, settlementDate, offeredM, bidsM, acceptedM,
    performance: total({ total: R.perf.total, each: [] }) ?? (offeredM && bidsM ? +(bidsM / offeredM * 100).toFixed(2) : null),
    bidCover: R.cover.total, ...(type === 'switch' ? { sources: findIssues(lines(head).filter((l) => /SOURCE SECURIT/i.test(l)).join(' '), { bills: true }) } : {}),
    bonds: issues.map((issue, i) => ({
      issue, isin: ids.length === n ? ids[i] : null, maturity: due.length === n ? due[i] : null, coupon: R.coupon.each[i],
      bidsM: R.bids.each[i], acceptedM: R.accepted.each[i], bidCover: R.cover.each[i], marketRate: R.market.each[i], avgRate: R.avg.each[i], price: R.price.each[i],
    })),
  };
}

const billions = (s) => [...s.matchAll(/([\d.]+)\s*billion/gi)].map((m) => parseFloat(m[1]) * 1000);
const plainDates = (o) => ({ saleStart: null, saleEnd: null, auctionDate: null, settlementDate: null, ...o });

/** A prospectus can sell bonds on two dates, so it gives one part per settlement date. */
export function parseOffer(title, text) {
  const type = auctionType(`${title} ${lines(text).slice(0, 4).join(' ')}`);
  if (type === 'tap') {
    const issues = findIssues(lines(text).slice(0, 2).join(' '));
    const seg = (label, next) => between(text, label, next);
    const sale = findDates(seg(/Period of Sale/i, /Amount on offer/i));
    const coupons = seg(/Coupon Rate/i, /Director/i);
    const settlementDate = findDates(seg(/Settlement Date/i, /Closing date/i))[0] || null;
    if (!issues.length || !settlementDate) throw new Error('tap sale notice not recognised');
    const coupon = (iss) => { const m = new RegExp(`${iss.replace(/\//g, '\\/')}\\s*-\\s*([\\d.]+)`).exec(coupons); return m ? parseFloat(m[1]) : null; };
    return { kind: 'offer', type, parts: [{ ...plainDates({ saleStart: sale[0], saleEnd: findDates(seg(/Closing date/i, /Auction Results/i))[0] || sale[1] || null, settlementDate }), offeredM: billions(seg(/Amount on offer/i, /Pricing/i))[0] ?? null, bonds: issues.map((issue) => ({ issue, isin: null, coupon: coupon(issue), maturity: null })) }] };
  }
  const body = between(text, /as follows/i, /(?:Issuance method|Switch method|Buyback method|Payments|Bids submission)/i);
  const top = between(body, /as follows/i, /PERIOD\s+OF/i);
  let issues = findIssues(top.split('\n').find((l) => findIssues(l).length) || '', { bills: type === 'switch' });
  // names split over two lines (one old buyback notice): take them all
  const allTop = findIssues(top, { bills: type === 'switch' }); if (allTop.length > issues.length) issues = allTop;
  const n = issues.length;
  const D = findDates(between(body, /PERIOD\s+OF/i, /NON-?\s*COMPET|NON-\s/i));
  if (!n || D.length < 3) throw new Error(`prospectus not recognised (${n} issues, ${D.length} dates)`);
  // Normal order: sale from, to, deadline, auction, settlement (each twice when there are two sale dates).
  // Some notices repeat or drop a row; then the last date is the settlement and the one before it the deadline.
  const k = D.length === 10 ? 2 : 1; const odd = D.length !== 5 && k === 1;
  const before = [...new Set(D.slice(0, -1))].filter((x) => x < D[D.length - 1]).sort();
  if (odd && before.length < 2) throw new Error('prospectus dates not recognised');
  const [period, ends, auc, settle] = odd ? [[before[0]], before.slice(-1), before.slice(-1), D.slice(-1)] : [D.slice(0, 2 * k), D.slice(2 * k, 3 * k), D.slice(3 * k, 4 * k), D.slice(4 * k)];
  const latest = (xs, before) => xs.filter((x) => x <= before).sort().pop() || null;
  const ids = isins(top);
  const coupons = (between(top, /COUPON/i, /WITHHOLDING|REDEMPTION|MATURITY DATE|AMOUNT/i).match(/\d{1,2}\.\d{3,4}/g) || []).map(Number);
  const mat = findDates(between(top, /MATURITY\s+(?:DATES?)?|REDEMPTION/i, /PREVAILING|YIELD|AMOUNT|PURPOSE|PERIOD/i));
  const amounts = billions(body);
  const info = issues.map((issue, i) => ({ issue, isin: ids.length === n ? ids[i] : null, coupon: coupons.length === n ? coupons[i] : null, maturity: mat.length === n ? mat[i] : null }));
  let bonds = info, sources;
  if (type === 'switch') { // the last column is the bond investors move into
    bonds = [{ issue: issues[n - 1], isin: ids[n - 1] || null, coupon: coupons[coupons.length - 1] ?? null, maturity: mat[mat.length - 1] || null }];
    sources = issues.slice(0, -1);
  }
  const groups = settle.map(() => bonds);
  if (k === 2) {
    // "commence on Monday, 8th September 2025 for SDB1/2011/030 and Monday, May 12, for FXD1/2012/020":
    // the bonds after each date settle on it (the year is sometimes left out)
    const st = between(text, /Secondary Trading/i, /Rediscounting/i);
    const marks = [...st.matchAll(new RegExp(`(\\d{1,2})(?:st|nd|rd|th)?\\s+${MRE}|${MRE}\\s+(\\d{1,2})`, 'gi'))];
    settle.forEach((date, at) => {
      const i = marks.findIndex((m) => +(m[1] || m[4]) === +date.slice(8) && MON.indexOf((m[2] || m[3]).toLowerCase()) + 1 === +date.slice(5, 7));
      const named = i < 0 ? [] : findIssues(st.slice(marks[i].index, marks[i + 1]?.index));
      groups[at] = bonds.filter((b) => named.includes(b.issue));
      if (!groups[at].length) throw new Error('two-date prospectus not recognised');
    });
  }
  // a garbled PDF can still yield dates: only accept an order and a length a real sale has
  settle.forEach((d, i) => { const e = latest(ends, d); const from = [...period].sort()[0]; if (!e || from > e || Date.parse(d) - Date.parse(from) > 90 * DAY) throw new Error(`prospectus dates do not fit together (${from}, ${e}, ${d}, part ${i + 1})`); });
  return {
    kind: 'offer', type, ...(sources ? { sources } : {}),
    parts: settle.map((settlementDate, i) => ({ saleStart: [...period].sort()[0], saleEnd: latest(ends, settlementDate), auctionDate: latest(auc, settlementDate), settlementDate, offeredM: amounts.length === k ? amounts[i] : null, bonds: groups[i] })),
  };
}

/** When a PDF cannot be read, the title still says what is sold and when it settles. */
export function fromTitle(kind, title, listed) {
  const type = auctionType(title); const t = title.replace(/\(.*?\)/g, ' ');
  const [from, to] = type === 'switch' && /\bTO\b/i.test(t) ? t.split(/\bTO\b/i) : ['', t];
  const settlementDate = findDates(/DATED(.*)$/i.exec(t)?.[1] || '')[0] || listed || null;
  const bonds = findIssues(to).map((issue) => ({ issue, isin: null, coupon: null, maturity: null }));
  if (kind === 'result' || !bonds.length || !settlementDate) return null;
  return { kind, type, partial: true, ...(from ? { sources: findIssues(from, { bills: true }) } : {}), parts: [{ ...plainDates({ settlementDate }), offeredM: null, bonds }] };
}

// ---------- facts -> one list of auctions ----------
const yearsLeft = (maturity, at) => (maturity && at ? +((Date.parse(maturity) - Date.parse(at)) / (365.25 * DAY)).toFixed(1) : null);
/** Never changes once an auction is announced: a revised prospectus keeps the bonds and the month. */
export const auctionId = (type, bonds, settlementDate) => `${type}:${bonds.map((b) => b.issue).sort().join('+')}:${settlementDate.slice(0, 7)}`;

/** Pure: [{url, listed, ...parsed}] -> auctions, newest first. */
export function shapeAuctions(docs, { today = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10) } = {}) {
  const byId = new Map();
  for (const d of docs.filter((x) => x.kind === 'offer')) for (const p of d.parts) {
    if (!p.settlementDate || !p.bonds.length) continue;
    const id = auctionId(d.type, p.bonds, p.settlementDate);
    const have = byId.get(id); if (have && !(have.partial && !d.partial)) continue; // lists are newest first
    byId.set(id, { id, type: d.type, ...p, issues: p.bonds.map((b) => b.issue), bidsM: null, acceptedM: null, performance: null, bidCover: null, ...(d.sources ? { sources: d.sources } : {}), prospectusUrl: d.url, resultsUrl: null, ...(d.partial ? { partial: true } : {}) });
  }
  for (const r of docs.filter((x) => x.kind === 'result')) {
    const names = r.bonds.map((b) => b.issue);
    const near = (a) => a.type === r.type && names.every((x) => a.issues.includes(x)) && Math.abs(Date.parse(a.settlementDate) - Date.parse(r.settlementDate)) <= 5 * DAY;
    let id = auctionId(r.type, r.bonds, r.settlementDate);
    const offer = byId.get(id) || [...byId.values()].find(near); if (offer) id = offer.id;
    if (offer?.resultsUrl) continue;
    const { kind, url, v, title, bonds, sources, ...facts } = r;
    const offeredM = r.offeredM ?? offer?.offeredM ?? null;
    byId.set(id, {
      ...(offer || { ...plainDates({}), prospectusUrl: null }), id, ...facts, offeredM, performance: r.performance ?? (offeredM && r.bidsM ? +(r.bidsM / offeredM * 100).toFixed(2) : null), issues: names, resultsUrl: url,
      ...(r.type === 'switch' ? { sources: sources?.length ? sources : offer?.sources || [] } : {}),
      bonds: bonds.map((b) => { const o = offer?.bonds.find((x) => x.issue === b.issue); return { ...b, isin: b.isin || o?.isin || null, coupon: b.coupon ?? o?.coupon ?? null, maturity: b.maturity || o?.maturity || null }; }),
    });
  }
  // tap notices do not repeat ISINs and maturities: take them from any other auction of the same bond
  const known = {};
  for (const a of byId.values()) for (const b of a.bonds) { const k = (known[b.issue] ||= {}); k.isin ||= b.isin; k.maturity ||= b.maturity; k.coupon ??= b.coupon; }
  return [...byId.values()].map((a) => {
    const closes = a.saleEnd || a.auctionDate || a.settlementDate;
    const status = a.resultsUrl ? 'result' : a.saleStart && a.saleStart > today ? 'upcoming' : closes >= today ? 'open' : Date.parse(today) - Date.parse(a.settlementDate) < 21 * DAY ? 'awaiting' : 'closed';
    const bonds = a.bonds.map((b) => { const k = known[b.issue]; const m = b.maturity || k.maturity || null; return { ...b, isin: b.isin || k.isin || null, coupon: b.coupon ?? k.coupon ?? null, maturity: m, yearsLeft: yearsLeft(m, a.settlementDate) }; });
    return { ...a, status, bonds };
  }).filter((a) => a.settlementDate >= SINCE).sort((a, b) => (a.settlementDate < b.settlementDate ? 1 : a.settlementDate > b.settlementDate ? -1 : a.id < b.id ? -1 : 1));
}

/** Auction results as rows of CBK's "Issue of Treasury Bonds" table, which can lag by months. */
export function auctionBondRows(auctions) {
  return (auctions || []).filter((a) => a.status === 'result' && a.type !== 'buyback').flatMap((a) => a.bonds.map((b) => ({
    date: a.settlementDate, issue: b.issue, isin: b.isin || '', tenor: +b.issue.split('/')[2] || null, amount: b.acceptedM, maturity: b.maturity || '', coupon: b.coupon, ytm: b.avgRate,
  })));
}

// ---------- fetching ----------
const run = (cmd, args, timeout) => new Promise((res, rej) => execFile(cmd, args, { timeout, maxBuffer: 16e6 }, (e, out) => (e ? rej(e) : res(out))));
let haveTool = null;
/** pdftotext ships with poppler-utils; a GitHub runner installs it the first time a new PDF appears. */
const needPdfTool = () => (haveTool ||= run('pdftotext', ['-v'], 5000).catch(async (e) => {
  if (e.code !== 'ENOENT') return; // some versions exit non-zero for -v
  if (!process.env.GITHUB_ACTIONS) throw new Error('pdftotext is not installed (poppler-utils)');
  await run('sudo', ['apt-get', 'update', '-qq'], 60000);
  await run('sudo', ['apt-get', 'install', '-y', '-qq', '--no-install-recommends', 'poppler-utils'], 90000);
}));

export async function pdfText(url, fetchImpl = fetch) {
  await needPdfTool();
  const r = await fetchImpl(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.subarray(0, 4).toString() !== '%PDF') throw new Error('not a PDF');
  const dir = await mkdtemp(join(tmpdir(), 'cbk-'));
  try { const f = join(dir, 'n.pdf'); await writeFile(f, buf); return await run('pdftotext', ['-layout', f, '-'], 20000); }
  finally { await rm(dir, { recursive: true, force: true }); }
}

const unescape = (s) => String(s ?? '').replace(/<[^>]+>/g, '').replace(/&amp;|&#0?38;/g, '&').replace(/&#8211;/g, '-').trim();
/** CBK's list rows -> [{kind, title, url, listed}] */
export function parseList(kind, data) {
  return data.map((r) => ({ kind, title: unescape(r[r.length - 2]), listed: r.length > 2 ? dmy(r[0]) : '', url: (/href="([^"]+)"/.exec(r[r.length - 1])?.[1] || '').replace(/&amp;/g, '&') }))
    .filter((x) => /^https:\/\/(www\.)?centralbank\.go\.ke\/.+\.pdf$/i.test(x.url) && (x.listed || findDates(x.title.replace(/^.*DATED/i, '')).pop() || '') >= SINCE);
}

export async function readSeed() { try { return JSON.parse(await readFile(SEED, 'utf8')).docs || []; } catch { return []; } }

/** Lists -> parsed notices, reading only PDFs that are not in `cached`. */
export async function buildAuctions({ cached = [], fetchImpl = fetch, maxNew = 8, log = () => {}, warn = () => {} } = {}) {
  const recent = new Date(Date.now() - 30 * DAY).toISOString().slice(0, 10);
  // a notice that could not be read is tried again while it is still news
  const good = new Map(cached.filter((d) => d.v === DOC_VERSION && !(d.partial && d.parts[0].settlementDate >= recent)).map((d) => [d.url, d]));
  const listed = [];
  for (const [kind, id] of Object.entries(LISTS)) {
    try { listed.push(...parseList(kind, await cbkRows(id, { fetchImpl, length: 400, order: false }))); }
    catch (e) { warn(`bond auctions, ${kind} list: ${e.message}`); }
  }
  if (!listed.length && !good.size) throw new Error('CBK auction lists unavailable');
  const docs = []; let fresh = 0;
  for (const x of listed) {
    const hit = good.get(x.url); if (hit) { docs.push(hit); good.delete(x.url); continue; }
    try {
      if (fresh >= maxNew) throw new Error('left for the next build');
      fresh++;
      const text = await pdfText(x.url, fetchImpl);
      docs.push({ url: x.url, v: DOC_VERSION, title: x.title, ...(x.kind === 'result' ? parseResult : parseOffer)(x.title, text) });
      log(`read ${x.title}`);
    } catch (e) {
      warn(`bond auction notice "${x.title}": ${e.message}`);
      const t = fromTitle(x.kind, x.title, x.listed); if (t) docs.push({ url: x.url, v: DOC_VERSION, title: x.title, ...t });
    }
  }
  docs.push(...good.values()); // notices CBK's list no longer shows (or a list that failed this time)
  return { fetchedAt: new Date().toISOString(), complete: listed.length > 0, docs, auctions: shapeAuctions(docs) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const seed = process.argv.includes('--seed');
  const r = await buildAuctions({ cached: seed ? [] : await readSeed(), maxNew: seed ? 500 : 8, warn: (m) => console.log('WARN', m) });
  for (const a of r.auctions) console.log(a.status.padEnd(8), a.id, '|', a.saleStart, a.saleEnd, a.auctionDate, a.settlementDate, '|', a.offeredM, a.bidsM, a.acceptedM, a.performance, a.bidCover, '|', a.bonds.map((b) => `${b.coupon}/${b.maturity}/${b.avgRate ?? '-'}`).join(' '), a.sources ? `<- ${a.sources}` : '');
  if (seed) { await writeFile(SEED, `{"docs":[\n${r.docs.map((d) => JSON.stringify(d)).join(',\n')}\n]}\n`); console.log(`${r.docs.length} notices`); }
}
