// Company disclosures: the corporate calendar (dividends, bonus and rights issues) and the document library
// (annual reports, results, notices), grouped by listed company.
//
// Sources, both public and official:
//   1. nse.co.ke/corporate-actions: the page fills itself from admin-ajax.php (action nse_act_grid, 8 per page).
//   2. nse.co.ke media library (wp-json/wp/v2/media): every PDF the NSE has posted, with its title and date.
//   3. annualreport.cma.or.ke: the Capital Markets Authority's annual report library, one page per company.
// scripts/data/disclosures.json holds everything read so far (node scripts/disclosures.mjs --seed rebuilds it);
// a build only asks for what is newer and writes site/data/company-actions.json and site/data/documents.json. Files are linked, never copied.

import { readFile, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { LISTED, nameFits } from './pricelist.mjs';

const FIXES = JSON.parse(await readFile(new URL('./data/action-fixes.json', import.meta.url), 'utf8'));
const SEED = new URL('./data/disclosures.json', import.meta.url);
const NSE = 'https://www.nse.co.ke'; const CMA = 'https://annualreport.cma.or.ke';
const UA = 'Mozilla/5.0 (compatible; MarketPulse)';
const HOURS = 3;

// Node's strict HTTP parser rejects some nse.co.ke answers, curl does not
const curl = (url, args = []) => new Promise((ok, no) => execFile('curl', ['-sSfL', '--max-time', '40', '-A', UA, ...args, url], { maxBuffer: 32e6 }, (e, out) => (e ? no(new Error(`${new URL(url).pathname}: ${e.code || e.message}`)) : ok(out))));

/** Runs jobs a few at a time and returns their results in order. */
async function pool(items, fn, n = 4) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

// ---------- which company ----------
// Tested in order against the lower-case text with punctuation turned into spaces
const CO = [
  [null, /investment bank|securities (africa|ltd|limited|k )|stock ?brokers|kenya mortgage|real people|nse training/],
  ['SCBK', /standard chartered|^scbk/], ['SBIC', /stanbic|^cfc /], ['ABSA', /^(kenya )?(absa|barclays) bank|^absa(?! new)|^barclays/], ['EQTY', /^equity (group|bank)/], ['KCB', /^kcb (group|bank)|^kcb |kenya commercial bank/], ['COOP', /co ?operative bank|^co ?op bank/],
  ['NCBA', /^ncba (group|bank)|^ncba |^nic (bank|group)/], ['DTK', /diamond trust|^dtb/], ['IMH', /^i ?(and )?m (group|holdings|bank)|^i ?m (group|holdings|bank)/], ['HFCB', /^hf(cb|ck)? |housing finance/], ['FMLY', /^family bank/], ['BKG', /^bk group|bank of kigali/],
  ['SCOM', /^safaricom/], ['EABL', /east african breweries|^eabl/], ['BAT', /british american tobacco|^b ?a ?t( |$)/], ['BOC', /^b ?o ?c( kenya| ltd| plc|$| )/], ['CARB', /^carbacid/], ['FTGH', /flame ?tree/], ['UNGA', /^unga/], ['MSC', /^mumias/], ['AMAC', /africa mega|^kenya orchards/], ['SKL', /shri kris?hana/],
  ['KEGN', /^kengen|kenya electricity generating/], ['KPLC', /kenya power|^kplc/], ['KPC', /kenya pipeline/], ['TOTL', /^total ?energies|^total kenya|^total /], ['UMME', /^umeme/],
  ['BRIT', /^britam|british american investments/], ['CIC', /^cic insurance|^cic /], ['JUB', /^jubilee/], ['KNRE', /kenya re( |$|insurance)|^kenya reinsurance/], ['LBTY', /^liberty kenya|^liberty/], ['SLAM', /^sanlam|pan africa insurance/],
  ['CTUM', /^centum/], ['HAFR', /^home afrika/], ['KURV', /^kurwitu/], ['OCH', /^olympia|^ochl/], ['TCL', /^trans ?century/],
  ['PORT', /portland/], ['BAMB', /^bamburi/], ['CRWN', /^crown (paints|berger)/], ['CABL', /(east african|^e a|^ea) cables/], ['ARM', /^arm cement|athi river/],
  ['EGAD', /^eaagads/], ['KUKZ', /^kakuzi/], ['KAPC', /^kapchorua/], ['WTK', /^williamson/], ['LIMT', /limuru/], ['SASN', /^sasini/],
  ['CGEN', /^car (and )?(general)/], ['DCON', /^deacons/], ['EVRD', /^eveready/], ['XPRS', /^express kenya/], ['HBE', /^home ?boyz/], ['KQ', /^kenya airways/], ['LKL', /^longhorn/], ['NBV', /nairobi business ventures/], ['NMG', /^nation media/], ['QMRT', /^quick ?mart/], ['SMER', /^sameer/], ['SGL', /^(the )?standard group/], ['TPSE', /^tps |^serena/], ['UCHM', /^uchumi/], ['SCAN', /scangroup/],
  ['NSE', /^nairobi securities exchange|^nse plc|^nse \d{4} (integrated|annual)|^\d{4} nse (integrated |annual )+report/],
  ['LAPR', /laptrust/], ['ALP', /^alp (industrial|reit)/], ['TRFC', /^trific/], ['GLD', /new ?gold/], ['SMWF', /^satrix/], ['WSAB', /wall street africa/], ['DNTE', /^dangote/],
];
const plain = (s) => String(s).toLowerCase().replace(/&amp;|&#0?38;/g, '&').replace(/i\s*&\s*m\b/g, 'i m').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
/** Ticker of the company a title starts with, or null. */
export function companyOf(text) {
  const t = plain(text);
  for (const [s, re] of CO) if (re.test(t)) return s;
  return null;
}

// ---------- dates ----------
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const iso = (y, m, d) => { const t = new Date(Date.UTC(+y, m - 1, +d)); return +y > 1950 && +y < 2100 && t.getUTCMonth() === m - 1 && t.getUTCDate() === +d ? t.toISOString().slice(0, 10) : null; };
const DATE = /(\d{1,2})(?:st|nd|rd|th)?[\s.-]*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s.,-]*(\d{4})|(\d{1,2})[-./](\d{1,2})[-./](\d{4})/i;
/** First date written in a text ("15-Dec-2026", "30th June 2026", "29-10-2026"), as yyyy-mm-dd. */
export function dateIn(text) {
  const m = DATE.exec(text || ''); if (!m) return null;
  return m[1] ? iso(m[3], MON.indexOf(m[2].toLowerCase()) + 1, m[1]) : iso(m[6], +m[5], m[4]);
}
const daysApart = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;

// ---------- corporate actions ----------
const NUM = '([\\d,]*\\.?\\d+)';
const CUR = [[/ushs?/i, 'UGX'], [/f?rw?f?/i, 'RWF'], [/usd/i, 'USD'], [/kes|ksh/i, 'KES']];
/** One entry of the NSE's corporate actions page -> rows of the calendar. An entry with a final and a special dividend gives two. */
export function parseAction(name, text) {
  const t = String(text).replace(/\s+/g, ' ').trim(); const s = companyOf(name) || companyOf(t.split(/;|announced/i)[0]); if (!s) return [];
  const part = (re, to) => { const m = re.exec(t); if (!m) return ''; const rest = t.slice(m.index + m[0].length); const e = to ? rest.search(to) : -1; return e >= 0 ? rest.slice(0, e) : rest; };
  const PAY = /payment|credit(?:ing)?\s+date|crediting/i; const BOOKS = /books?\s*closure/i;
  const announced = dateIn(part(/\bon\s+(?=\d)/i, BOOKS.test(t) ? BOOKS : PAY)); const booksText = part(BOOKS, PAY); const payText = part(PAY);
  let books = dateIn(booksText); let pay = dateIn(payText); const flags = [];
  const ref = books || announced; // the page has a few wrong years: a payment is never long before, or years after, the books close
  if (ref && pay && (daysApart(ref, pay) < 0 || daysApart(ref, pay) > 400)) { const y = +ref.slice(0, 4); const fix = [y, y + 1].map((k) => `${k}${pay.slice(4)}`).find((x) => daysApart(ref, x) >= 0); if (fix && daysApart(ref, fix) < 330) { pay = fix; flags.push('pay'); } else pay = null; }
  const base = { s, announced, books, pay, ...(!books && /subject/i.test(booksText) ? { booksTba: 1 } : {}), ...(!pay && /subject/i.test(payText || booksText) ? { payTba: 1 } : {}), ...(flags.length ? { fixed: flags } : {}), text: t };
  const ratio = /(\d+)\s*:\s*(\d+)/.exec(t);
  if (/bonus/i.test(t) && ratio) return [{ ...base, k: 'bonus', ratio: `${ratio[1]}:${ratio[2]}` }];
  if (/rights/i.test(t) && ratio) return [{ ...base, k: 'rights', ratio: `${ratio[1]}:${ratio[2]}` }];
  if (/split/i.test(t) && ratio) return [{ ...base, k: 'split', ratio: `${ratio[1]}:${ratio[2]}` }];
  const both = /final\s*(?:&|and)\s*special\s+dividend\s+of\s+(?:kes|ksh)[\s.]*([\d.]+)\s+and\s+(?:kes|ksh)[\s.]*([\d.]+)\s+respectively/i.exec(t);
  if (both) return [['Final', +both[1]], ['Special', +both[2]]].map(([type, amt]) => ({ ...base, k: 'dividend', type, amt, cur: 'KES' }));
  const out = []; const re = new RegExp(`((?:first|final|interim|lnterim|special|full year|combined|&|and|\\s)*)\\s*(?:dividend|distribution)[^\\d]{0,12}?((?:kes|ksh|usd|ushs?|frw|rwf)[\\s.]*(?:ushs[\\s.]*)?)${NUM}`, 'gi');
  for (const m of t.matchAll(re)) {
    const w = m[1].toLowerCase(); const type = /first/.test(w) && /special/.test(w) ? 'First, final and special' : /first/.test(w) ? 'First and final' : /interim|lnterim/.test(w) ? (/special/.test(w) ? 'Interim and special' : 'Interim') : /special/.test(w) ? 'Special' : /full year/.test(w) ? 'Full year' : 'Final';
    const amt = Number(m[3].replace(/,/g, '').replace(/^\./, '0.')); if (!(amt > 0)) continue;
    out.push({ ...base, k: 'dividend', type, amt, cur: (CUR.find(([r]) => r.test(m[2])) || [0, 'KES'])[1] });
  }
  return out;
}
const SAME_DAYS = 100; const whenOf = (a) => a.announced || a.books || a.pay;
const newestFirst = (rows) => { const w = (a) => a.books || a.announced || a.pay || ''; return [...rows].sort((a, b) => (w(a) < w(b) ? 1 : w(a) > w(b) ? -1 : a.s < b.s ? -1 : a.s > b.s ? 1 : 0)); };
const setDates = (row, a) => { const r = { ...row }; for (const k of ['announced', 'books', 'pay']) if (a[k] && (k !== 'announced' || !r[k])) { r[k] = a[k]; delete r[`${k}Tba`]; } return r; };
/** The NSE's daily price list repeats every open corporate action, with dates as they are approved or moved. days = official.json days
 *  ({ day: { acts: [{ s, text }] } }). OCR can misread a digit, so an entry counts once two lists say exactly the same.
 *  Where the list and the company's notice give different dates, the list needs MOVED days of saying so: some of its dates are misprints. */
const MOVED = 8;
export function mergeListActions(rows, days) {
  const seen = new Map();
  for (const day of Object.keys(days || {}).sort()) for (const x of days[day].acts || []) { const who = companyOf(x.n || ''); if (x.n && (who ? who !== x.s : !nameFits(x.s, x.n))) continue; for (const a of parseAction(LISTED[x.s]?.[1] || x.s, x.text)) {
    if (a.s !== x.s) continue;
    if (a.books && a.announced && daysApart(a.announced, a.books) > 300) a.announced = iso(+a.announced.slice(0, 4) + 1, +a.announced.slice(5, 7), a.announced.slice(8)); // the list has a few wrong years
    const k = [a.s, a.k, a.type || '', a.amt ?? a.ratio, a.announced, a.books, a.pay].join('|');
    const e = seen.get(k) || { a, days: new Set() }; e.days.add(day); e.last = day; seen.set(k, e);
  } }
  const out = [...rows]; const size = (a) => a.amt ?? a.ratio; const final = (a) => /final|full/i.test(a.type || '');
  for (const e of [...seen.values()].filter((e) => e.days.size > 1).sort((x, y) => (x.last < y.last ? -1 : 1))) {
    const { a } = e; const near = (b) => b.s === a.s && b.k === a.k && ['books', 'announced'].some((k) => a[k] && b[k] && Math.abs(daysApart(b[k], a[k])) < SAME_DAYS);
    const i = out.findIndex((b) => near(b) && size(b) === size(a)); if (i >= 0) { if (e.days.size >= MOVED || !['books', 'pay'].some((k) => a[k] && out[i][k] && a[k] !== out[i][k])) out[i] = setDates(out[i], a); continue; }
    if (out.some((b) => near(b) && final(b) === final(a) && (b.type === 'Special') === (a.type === 'Special') && b.books === a.books)) continue; // another amount for a dividend we have: the company's notice stays
    out.push(a);
  }
  return newestFirst(out);
}
/** Entries checked by hand against the price lists (scripts/data/action-fixes.json): { s, k, amt | ratio, announced,
 *  books, pay, ... }. Fills or corrects the entry it fits, or adds it. was = the wrong amount on the NSE's page. */
export function applyFixes(rows, fixes = FIXES) {
  const out = [...rows]; const fits = (b, f, size) => b.s === f.s && b.k === f.k && (b.amt ?? b.ratio) === size && Math.abs(daysApart(whenOf(b), whenOf(f))) < SAME_DAYS;
  for (const f of fixes) {
    if (f.was && out.some((b) => fits(b, f, f.amt))) for (let i = out.length; i--;) if (fits(out[i], f, f.was)) out.splice(i, 1); // the wrong entry read again beside the corrected one
    const i = out.findIndex((b) => fits(b, f, f.amt ?? f.ratio) || (f.was && fits(b, f, f.was)));
    const { was, ...row } = f;
    if (i >= 0) { out[i] = setDates(out[i], { books: f.books, pay: f.pay }); if (was) out[i].amt = f.amt; } else out.push(row);
  }
  return newestFirst(out);
}
const actKey = (a) => [a.s, a.k, a.type || '', a.amt ?? a.ratio, (a.books || a.announced || a.pay || '').slice(0, 7)].join('|');
/** Page HTML -> [[company, text]] */
export function actionCards(html) {
  const clean = (x) => x.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#0?38;/g, '&').replace(/&#8217;|&rsquo;/g, "'").replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  return [...String(html).matchAll(/<h3>([\s\S]*?)<\/h3>\s*<p>([\s\S]*?)<\/p>/g)].map((m) => [clean(m[1]), clean(m[2])]);
}
/** Newest first; a later entry for the same dividend (dates now approved) replaces the earlier one, and repeats go. */
export function mergeActions(list) {
  const by = new Map();
  for (const a of list) {
    const same = [...by.values()].find((b) => b.s === a.s && b.k === a.k && (b.amt ?? b.ratio) === (a.amt ?? a.ratio) && (b.type === a.type || /final/i.test(b.type || '') === /final/i.test(a.type || ''))
      && Math.abs(daysApart(b.announced || b.books || b.pay, a.announced || a.books || a.pay)) < 100);
    if (!same) { by.set(actKey(a), a); continue; }
    for (const k of ['announced', 'books', 'pay']) if (!same[k] && a[k]) { same[k] = a[k]; delete same[`${k}Tba`]; }
  }
  const when = (a) => a.books || a.announced || a.pay || '';
  return [...by.values()].sort((a, b) => (when(a) < when(b) ? 1 : when(a) > when(b) ? -1 : a.s < b.s ? -1 : 1));
}
async function fetchActions(known, all) {
  const page = await curl(`${NSE}/corporate-actions/`);
  const nonce = /"ajaxnonce":"([^"]+)","limit"/.exec(page)?.[1]; if (!nonce) throw new Error('corporate actions: page layout changed');
  const rows = []; let last = 1; const seen = new Set(known.map((a) => a.text));
  for (let p = 1; p <= last && p <= 60; p++) {
    const html = await curl(`${NSE}/wp-admin/admin-ajax.php`, ['--data', `action=nse_act_grid&page=${p}&security=${nonce}&limit=`]);
    const cards = actionCards(html); if (!cards.length) { if (p === 1) throw new Error('corporate actions: no entries'); break; }
    last = Math.max(last, ...[...html.matchAll(/id="(\d+)"/g)].map((m) => +m[1]));
    rows.push(...cards.flatMap(([n, t]) => parseAction(n, t)));
    if (!all && p >= 4 && cards.every(([, t]) => seen.has(t))) break;
  }
  return rows;
}

// ---------- documents ----------
// k: ar annual report, fy full-year results, h1 half-year, q1 / q3 quarter, rs results without a period, dv dividend notice, ag meeting, pw profit warning, cl events calendar, an other announcement
const PERIOD = { fy: 'Full-year results', h1: 'Half-year results', q1: 'First-quarter results', q3: 'Nine-month results', rs: 'Results' };
const pretty = (d) => { const [y, m, x] = d.split('-'); return `${+x} ${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m - 1]} ${y}`; };
/** One PDF of the NSE's media library -> a library entry, or null when it is not a listed company's document. */
export function parseDoc({ title, date, url }) {
  const raw = String(title).replace(/&#8211;|&#8212;|—/g, '–').replace(/&#038;|&amp;/g, '&').replace(/&#8217;/g, "'").trim();
  const s = companyOf(raw); if (!s || !LISTED[s]) return null;
  const p = plain(raw);
  if (/tender|request for proposal|\brfp\b|job advert|brochure|press release|nomination|consent to act|circular on trading|chairmans? remarks|bell ringing|^kcb (capital|ib)\b|capital publication/.test(p)) return null;
  const slug = !/[A-Z]/.test(raw); // titles from before the NSE's 2021 site move are bare file names, and their dates are the move's
  const M = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec'; const monthEnd = (y, m) => new Date(Date.UTC(+y, MON.indexOf(m) + 1, 0)).toISOString().slice(0, 10);
  let end = dateIn(p);
  if (!end) { const m = new RegExp(`\\b(${M})[a-z]* (\\d{1,2})(?:st|nd|rd|th)? (20\\d\\d)`).exec(p); if (m) end = iso(m[3], MON.indexOf(m[1]) + 1, m[2]); }
  if (!end) { const m = new RegExp(`\\b(${M})[a-z]* (20\\d\\d)`).exec(p); if (m) end = monthEnd(m[2], m[1]); }
  const year = +(end || /\b(?:19|20)\d\d\b/.exec(p)?.[0] || '').toString().slice(0, 4) || null; const mm = end?.slice(5, 7);
  const audited = /\b(audited|full year|fy|year ended|end year)\b/.test(p.replace(/\bun ?audited/g, 'interim'));
  let k;
  if (/calendar|calender/.test(p)) k = 'cl';
  else if (/annual general|\bagm\b|\begm\b|extra ?ordinary general|resolutions|proxy|poll results|polling|voting/.test(p)) k = 'ag';
  else if (/profit warning/.test(p)) k = 'pw';
  else if (/dividend|bonus|books? closure|rights issue/.test(p) && !/results|financial statements/.test(p)) k = 'dv';
  else if (/annual report|integrated (annual )?report/.test(p)) k = 'ar';
  else if (/result|financials?\b|accounts|disclosures/.test(p) && !/delay|extension|postpone|briefing|director|officer|take ?over|\boffer\b|restatement/.test(p)) {
    if (/\b(six|6) months?|half year|\bh1\b/.test(p)) k = 'h1';
    else if (/\b(nine|9) months?|third quarter|\bq3\b/.test(p)) k = 'q3';
    else if (/\b(three|3) months?|first quarter|\bq1\b/.test(p)) k = 'q1';
    else if (audited) k = 'fy';
    else k = { '03': 'q1', '06': 'h1', '09': 'q3' }[mm] || 'rs';
  } else k = 'an';
  const published = date && date >= '2022-01-01' ? date.slice(0, 10) : null;
  if (!published && !year) return null; // an old notice nobody can place in time
  let name;
  if (PERIOD[k] && end) name = `${PERIOD[k]}, ${k === 'fy' ? 'year' : k === 'h1' ? 'six months' : k === 'q3' ? 'nine months' : k === 'q1' ? 'three months' : 'period'} to ${pretty(end)}`;
  else if (PERIOD[k] && year) name = `${PERIOD[k]}, ${year}`;
  else if (k === 'ar') name = `Annual report${year ? ` ${year}` : ''}`;
  else { // what follows the company's name
    const cut = raw.split(/\s*[–]+\s*|--+|\s+-+\s*|(?<=plc|ltd|limited|group|bank)-+\s*/i).filter(Boolean); let x = (cut.length > 1 ? cut.slice(1).join(' ') : raw).replace(/\.pdf$/i, '').replace(/\s*\(\d+\)$/, '');
    if (slug) x = x.replace(/^(group|holdings|plc|ltd|limited|company|kenya|of kenya|co)[-_ ]+(?=.*[a-z])/gi, '').replace(/^(plc|ltd|limited)[-_ ]+/i, '');
    if (slug || !/\s/.test(x)) x = x.replace(/[-_]+/g, ' '); x = x.replace(/\s+/g, ' ').trim();
    name = x === x.toUpperCase() || slug ? x.charAt(0).toUpperCase() + x.slice(1).toLowerCase().replace(/\b(agm|egm|plc|ceo|kes)\b/gi, (w) => w.toUpperCase()) : x;
  }
  return { s, k, name: name.slice(0, 140), ...(end && PERIOD[k] ? { end } : {}), ...(year ? { y: year } : published ? { y: +published.slice(0, 4) } : {}), ...(published ? { d: published } : {}), u: url.replace(`${NSE}/wp-content/uploads/`, '') };
}
const docWhen = (d) => d.d || d.end || (d.y ? `${d.y}-12-31` : '');
/** Newest first, one entry for each company, kind and period (the newest upload wins). */
export function mergeDocs(list) {
  const by = new Map();
  for (const d of [...list].sort((a, b) => (docWhen(a) < docWhen(b) ? 1 : -1))) {
    const key = PERIOD[d.k] && d.end ? `${d.s}|${d.k}|${d.end}` : d.k === 'ar' && d.y ? `${d.s}|ar|${d.y}` : `${d.s}|${d.k}|${plain(d.name)}|${d.y || ''}`;
    const old = by.get(key); if (!old || (/^cma:/.test(old.u) && !/^cma:/.test(d.u))) by.set(key, d);
  }
  return [...by.values()].sort((a, b) => (docWhen(a) < docWhen(b) ? 1 : docWhen(a) > docWhen(b) ? -1 : 0));
}
async function fetchDocs(after) {
  // a page can come back short, so the page count is the one the NSE states in its answer
  const page = async (p) => {
    const body = await curl(`${NSE}/wp-json/wp/v2/media?per_page=100&page=${p}&mime_type=application/pdf&_fields=id,date,title,source_url${after ? `&after=${after}T00:00:00` : ''}`, ['-w', '\n%header{x-wp-totalpages}']);
    const cut = body.lastIndexOf('\n'); return { rows: JSON.parse(body.slice(0, cut)), pages: +body.slice(cut + 1) || 1 };
  };
  const first = await page(1);
  const rest = await pool(Array.from({ length: first.pages - 1 }, (_, i) => i + 2), page);
  return [first, ...rest].flatMap((r) => r.rows).map((x) => parseDoc({ title: x.title?.rendered || '', date: x.date, url: x.source_url })).filter(Boolean);
}
async function fetchCma() {
  const pages = [...new Set([...(await curl(`${CMA}/`)).matchAll(/href="(\/business\/\d+\/)"/g)].map((m) => m[1]))];
  const lists = await pool(pages, (b) => curl(CMA + b));
  const cos = new Map(lists.flatMap((html) => [...html.matchAll(/href="(\/company\/\d+\/company\/\d+\/)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => [m[1], m[2].replace(/<[^>]+>/g, ' ').trim()])));
  const mine = [...cos].map(([href, name]) => [href, companyOf(name)]).filter(([, s]) => s && LISTED[s]);
  return (await pool(mine, async ([href, s]) => [...new Set([...(await curl(CMA + href)).matchAll(/href="\/media\/([^"]+\.pdf)"/gi)].map((m) => m[1]))]
    .map((u) => { const y = +(/\/((?:19|20)\d\d)[^/]*\.pdf$/i.exec(decodeURIComponent(u))?.[1] || 0); return y ? { s, k: 'ar', name: `Annual report ${y}`, y, u: `cma:${u}` } : null; }).filter(Boolean))).flat();
}

// ---------- results dates ----------
const RESULTS = ['fy', 'h1', 'q1', 'q3'];
const nextYear = (d) => { const y = +d.slice(0, 4) + 1; return iso(y, +d.slice(5, 7), d.slice(8)) || `${y}-02-28`; };
/** Results still to come: the same report as a year ago, expected on the day last year's was posted. `off` is how far
 *  that guess has been from the real day in the past (median and the 75% point, in days). */
export function expectedResults(docs, today) {
  const posted = docs.filter((d) => RESULTS.includes(d.k) && d.end && d.d); const key = (s, k, end) => `${s}|${k}|${end.slice(0, 7)}`;
  const at = new Map(posted.map((d) => [key(d.s, d.k, d.end), d.d])); const rows = []; const off = [];
  for (const d of posted) {
    const end = nextYear(d.end); const real = at.get(key(d.s, d.k, end)); const day = nextYear(d.d);
    if (real) off.push(Math.abs(daysApart(day, real)));
    else if (daysApart(day, today) <= 60 && daysApart(today, day) <= 200 && end <= today.replace(/^\d{4}/, (y) => +y + 1)) rows.push({ s: d.s, k: d.k, end, d: day, last: d.d });
  }
  off.sort((x, y) => x - y);
  return { rows: rows.sort((x, y) => (x.d < y.d ? -1 : 1)), off: off.length > 20 ? { n: off.length, median: off[off.length >> 1], p75: off[Math.floor(off.length * 0.75)] } : null };
}

export const readSeed = async () => JSON.parse(await readFile(SEED, 'utf8'));
/** For the build: the stored set plus whatever is new. old = { actions, documents } as on the live site; offline = stored set only. */
export async function buildDisclosures({ old = {}, offline = false, lists = {}, log = () => {}, now = Date.now() } = {}) {
  const seed = await readSeed(); const A = old.actions?.schema === 1 ? old.actions : null; const D = old.documents?.schema === 1 ? old.documents : null;
  const fresh = (x) => x?.checkedAt && now - Date.parse(x.checkedAt) < HOURS * 3600e3 && x.seed === seed.builtAt;
  const at = new Date(now).toISOString(); const today = new Date(now + 3 * 3600e3).toISOString().slice(0, 10);
  const part = async (prev, stored, get, merge, name) => {
    const known = [...(prev && prev.seed === seed.builtAt ? prev.rows : []), ...stored];
    if (offline || fresh(prev)) return { rows: merge(known), checkedAt: prev?.checkedAt || seed.builtAt };
    try { return { rows: merge([...await get(known), ...known]), checkedAt: at }; } catch (e) { log(`${name}: ${e.message}`); return { rows: merge(known), checkedAt: prev?.checkedAt || seed.builtAt }; }
  };
  const [a, d] = await Promise.all([
    part(A, seed.actions, fetchActions, mergeActions, 'corporate actions'),
    part(D, seed.docs, () => fetchDocs(seed.docsAfter), mergeDocs, 'company documents'),
  ]);
  a.rows = applyFixes(mergeListActions(a.rows, lists));
  const since = `${+today.slice(0, 4) - 1}-01-01`;
  return {
    actions: { schema: 1, seed: seed.builtAt, ...a, expected: expectedResults(d.rows, today), results: d.rows.filter((x) => RESULTS.includes(x.k) && x.end && x.d >= since).map(({ s, k, end, d: day, u }) => ({ s, k, end, d: day, u })) },
    documents: { schema: 1, seed: seed.builtAt, ...d },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href && process.argv.includes('--seed')) {
  const [actions, docs, cma] = await Promise.all([fetchActions([], true), fetchDocs(), fetchCma()]);
  const at = new Date(); const r = { builtAt: at.toISOString(), docsAfter: new Date(at - 7 * 864e5).toISOString().slice(0, 10), actions: mergeActions(actions), docs: mergeDocs([...docs, ...cma]) };
  await writeFile(SEED, `{"builtAt":"${r.builtAt}","docsAfter":"${r.docsAfter}","actions":[\n${r.actions.map((x) => JSON.stringify(x)).join(',\n')}\n],"docs":[\n${r.docs.map((x) => JSON.stringify(x)).join(',\n')}\n]}\n`);
  console.log(`${r.actions.length} actions, ${r.docs.length} documents`);
}
