// Official NSE closing prices.
//
// The NSE's closing price is the day's volume-weighted average price (VWAP), rounded to the price tick; if fewer
// than 100 shares trade, the previous close stands. The live feed (DigiTrader) carries only the LAST TRADE, so its
// 15:00 value is not the close. The NSE posts the official Daily Price List at about 15:30-15:40 EAT as a scanned PDF
// (https://www.nse.co.ke/wp-content/uploads/21-DEC-26.pdf). This module reads it (pdfimages + tesseract), checks every
// row, and keeps the results in data/official.json. The next session's "previous close" in the live feed is the same
// official number, so it confirms (or fills) each value the morning after.
//
// data/official.json: { schema, updatedAt, days: { "2026-12-21": { url, publishedAt, readAt, idx: {NASI:{l,c}}, mcapBn, shares, turnover, deals,
//                       rows: { SCOM: [close, prev, high, low, volume, flag] } } } }   flag: 1 read from the list, 2 confirmed by the feed's previous close, 3 from the feed only

import { execFile } from 'node:child_process';
import { mkdtemp, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../site/assets/js/nse-days.js'; // MPDays: closing time

const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
export const listUrl = (day) => `https://www.nse.co.ke/wp-content/uploads/${day.slice(8)}-${MON[+day.slice(5, 7) - 1]}-${day.slice(2, 4)}.pdf`;

// ISIN and name as printed on the list
export const LISTED = {
  EGAD: ['KE0000000208', 'Eaagads Ltd Ord'], KUKZ: ['KE0000000281', 'Kakuzi Plc Ord'], KAPC: ['KE4000001760', 'Kapchorua Tea Kenya Plc Ord'], LIMT: ['KE0000000356', 'The Limuru Tea Co. Plc Ord'],
  SASN: ['KE0000000430', 'Sasini Plc Ord'], WTK: ['KE0000000505', 'Williamson Tea Kenya Plc Ord'], CGEN: ['KE0000000109', 'Car & General (K) Ltd Ord'], ABSA: ['KE0000000067', 'ABSA Bank Kenya Plc Ord'],
  BKG: ['KE5000008986', 'BK Group Plc Ord'], DTK: ['KE0000000158', 'Diamond Trust Bank Kenya Ltd Ord'], EQTY: ['KE0000000554', 'Equity Group Holdings Plc Ord'], FMLY: ['KE9930006987', 'Family Bank Limited Ord'],
  HFCB: ['KE0000000240', 'HFCB Group Plc Ord'], IMH: ['KE0000000125', 'I&M Group Plc Ord'], KCB: ['KE0000000315', 'KCB Group Plc Ord'], NCBA: ['KE0000000406', 'NCBA Group Plc Ord'],
  SBIC: ['KE0000000091', 'Stanbic Holdings Plc ord'], SCBK: ['KE0000000448', 'Standard Chartered Bank Kenya Ltd Ord'], COOP: ['KE1000001568', 'The Co-operative Bank of Kenya Ltd Ord'],
  DCON: ['KE5000005438', 'Deacons (East Africa) Plc Ord'], EVRD: ['KE0000000588', 'Eveready East Africa Ltd Ord'], XPRS: ['KE0000000224', 'Express Kenya Plc Ord 5.00'], 'XPRS-R': ['KE9940002430', 'Express Kenya Plc Ord 5.00 Rights'],
  HBE: ['KE7000001433', 'Homeboyz Entertainment Plc'], KQ: ['KE0000000307', 'Kenya Airways Ltd Ord'], LKL: ['KE2000002275', 'Longhorn Publishers Plc Ord'], NBV: ['KE5000000090', 'Nairobi Business Ventures Plc Ord'],
  NMG: ['KE0000000380', 'Nation Media Group Plc Ord'], QMRT: ['KE9940001986', 'Quick Mart Plc Ord'], SMER: ['KE0000000232', 'Sameer Africa Plc Ord'], SGL: ['KE0000000455', 'Standard Group Plc Ord'],
  TPSE: ['KE0000000539', 'TPS Eastern Africa Ltd Ord'], UCHM: ['KE0000000489', 'Uchumi Supermarket Plc Ord'], SCAN: ['KE0000000562', 'WPP Scangroup Plc Ord'], ARM: ['KE0000000034', 'ARM Cement Plc Ord'],
  BAMB: ['KE0000000059', 'Bamburi Cement Plc Ord'], CRWN: ['KE0000000141', 'Crown Paints Kenya Plc Ord'], CABL: ['KE0000000174', 'E.A.Cables Ltd Ord'], PORT: ['KE0000000190', 'E.A.Portland Cement Co. Ltd Ord'],
  KEGN: ['KE0000000547', 'KenGen Co. Plc Ord'], KPC: ['KE9900006215', 'Kenya Pipeline Company Plc Ord'], KPLC: ['KE0000000349', 'Kenya Power & Lighting Co Plc Ord 2.50'], 'KPLC-P4': ['KE4000001877', 'Kenya Power & Lighting Plc 4% Pref 20.00'],
  'KPLC-P7': ['KE4000002982', 'Kenya Power & Lighting Plc 7% Pref 20.00'], TOTL: ['KE0000000463', 'TotalEnergies Marketing Kenya Plc Ord'], UMME: ['UG0000001145', 'Umeme Ltd Ord'], BRIT: ['KE2000002192', 'Britam Holdings Plc Ord'],
  CIC: ['KE2000002317', 'CIC Insurance Group Plc Ord'], JUB: ['KE0000000273', 'Jubilee Holdings Ltd Ord'], KNRE: ['KE0000000604', 'Kenya Re Insurance Corporation Ltd Ord'], LBTY: ['KE2000002168', 'Liberty Kenya Holdings Ltd Ord'],
  SLAM: ['KE0000000414', 'Sanlam Allianz Holdings Kenya Plc Ord'], CTUM: ['KE0000000265', 'Centum Investment Co Plc Ord'], HAFR: ['KE2000007258', 'Home Afrika Ltd Ord'], KURV: ['KE4000001216', 'Kurwitu Ventures Ltd Ord'],
  OCH: ['KE0000000166', 'Olympia Capital Holdings Ltd Ord'], TCL: ['KE2000002184', 'Trans-Century Plc Ord'], NSE: ['KE3000009674', 'Nairobi Securities Exchange Plc Ord'], BOC: ['KE0000000042', 'B.O.C Kenya Plc Ord'],
  BAT: ['KE0000000075', 'British American Tobacco Kenya Plc Ord'], CARB: ['KE0000000117', 'Carbacid Investments Plc Ord'], EABL: ['KE0000000216', 'East African Breweries Plc Ord'], FTGH: ['KE4000001323', 'Flame Tree Group Holdings Ltd Ord'],
  AMAC: ['KE0000000331', 'Africa Mega Agricorp Plc Ord'], MSC: ['KE0000000372', 'Mumias Sugar Co. Ltd Ord'], UNGA: ['KE0000000497', 'Unga Group Ltd Ord'], SKL: ['KE9900001216', 'Shri Krishana Overseas Plc'],
  SCOM: ['KE1000001402', 'Safaricom Plc Ord'], LAPR: ['KE9100008870', 'LAPTRUST IMARA I-REIT NAV'], ALP: ['KE9900006322', 'ALP Industrial REIT NAV USD'], TRFC: ['KE9930007092', 'TRIFIC Green USD I-REIT NAV USD'],
  GLD: ['ZAE000060067', 'ABSA New Gold ETF'], SMWF: ['ZAE000246104', 'Satrix MSCI World Feeder ETF'], WSAB: ['KE9940002216', 'Wall Street Africa Banking ETF'], DNTE: ['KE9940002109', 'Dangote PRP GDR'],
};

// Counters marked S (suspended) in the "Trading status" column of the 22 Dec 2026 list, with the sector heading they are printed under
const SUSPENDED = { DCON: 'Commercial & Services', ARM: 'Construction & Allied', BAMB: 'Construction & Allied', CABL: 'Construction & Allied', TCL: 'Investment', MSC: 'Manufacturing & Allied' };
/** Suspended now: the known ones, plus any marked S since, less any that has traded since. One letter is easy for OCR to miss, so a missing S alone does not clear a counter. */
export function suspendedNow(store) {
  const set = new Set(Object.keys(SUSPENDED)); const last = {};
  for (const d of Object.keys(store?.days || {}).sort()) {
    const { rows = {}, susp = [] } = store.days[d]; susp.forEach((s) => set.add(s));
    for (const [s, r] of Object.entries(rows)) { if (r[4] > 0) set.delete(s); if (r[0] > 0) last[s] = r[0]; }
  }
  return [...set].sort().map((s) => ({ s, name: LISTED[s]?.[1].replace(/\s+Ord\b.*$/i, '') || s, sec: SUSPENDED[s] || null, p: last[s] ?? null }));
}

/** NSE price tick at a price level (observed on the price lists; used only to reject misreads). */
export const tick = (p) => (p < 5 ? 0.01 : p < 10 ? 0.02 : p < 50 ? 0.05 : p < 500 ? 0.25 : p < 1000 ? 1 : 5);
const onTick = (p) => { const t = tick(p); return Math.abs(p / t - Math.round(p / t)) < 1e-6 * Math.max(1, p / t); };

function lev(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const cur = [i]; for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
  return prev[b.length];
}
const sim = (a, b) => 1 - lev(a, b) / Math.max(a.length, b.length, 1);
const normIsin = (s) => String(s).toUpperCase().replace(/[^A-Z0-9€]/g, '').replace(/€/g, 'E').replace(/^(.{2})(.*)$/, (_, c, r) => c + r.replace(/[OQV]/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/Z/g, '2'));
const normName = (s) => String(s).toLowerCase().replace(/\bple\b|\bpic\b/g, 'plc').replace(/[^a-z0-9%]+/g, '');

/** Words from `tesseract ... tsv` -> [{x0,x1,y,t,conf}] */
export function tsvWords(tsv, dx = 0, dy = 0) {
  return String(tsv).split('\n').slice(1).map((l) => l.split('\t')).filter((f) => f[0] === '5' && (f[11] || '').trim())
    .map((f) => ({ x0: +f[6] + dx, x1: +f[6] + +f[8] + dx, y: +f[7] + +f[9] / 2 + dy, h: +f[9], line: `${f[2]}.${f[3]}.${f[4]}`, t: f[11].trim(), conf: +f[10] }));
}

// Column edges as a fraction of the page image's width (right edges of right-aligned numbers)
const COL = { high: [0.505, 0.58], low: [0.58, 0.65], close: [0.65, 0.73], prev: [0.73, 0.82], vol: [0.82, 0.905] };
const price = (s) => { const d = s.replace(/[^0-9]/g, ''); return d.length >= 3 ? +d / 100 : null; };   // every price is printed with two decimals, so a lost point does not matter

/** Page words -> { SYM: {close, prev, high, low, vol, status} } (unvalidated) */
export function parseRows(words, W) {
  const lines = new Map(); for (const w of words) { if (!lines.has(w.line)) lines.set(w.line, []); lines.get(w.line).push(w); }
  const cand = [];
  for (const ws of lines.values()) {
    ws.sort((a, b) => a.x0 - b.x0);
    const pick = (lo, hi, key = 'x1') => ws.filter((w) => w[key] / W >= lo && w[key] / W < hi).map((w) => w.t).join(' ');
    const isin = normIsin(pick(0.36, 0.435, 'x0')); const name = normName(pick(0.138, 0.365, 'x0'));
    if (isin.length < 9 || name.length < 6) continue;
    const cell = {}; for (const [k, [a, b]] of Object.entries(COL)) cell[k] = pick(a, b);
    const row = { high: price(cell.high), low: price(cell.low), close: price(cell.close), prev: price(cell.prev), vol: /\d/.test(cell.vol) ? +cell.vol.replace(/[^0-9]/g, '') : 0, status: pick(0.43, 0.5, 'x0').replace(/^[5$]$/, 's').replace(/[^a-zA-Z*]/g, '').toLowerCase() };
    for (const [s, [i, n]] of Object.entries(LISTED)) { const nn = normName(n); const score = sim(isin.slice(0, 12), i) + sim(name.slice(0, nn.length), nn); if (score > 1.35) cand.push({ s, score, row, ws }); }
  }
  cand.sort((a, b) => b.score - a.score);
  const out = {}; const used = new Set();
  for (const c of cand) { if (out[c.s] || used.has(c.ws)) continue; out[c.s] = c.row; used.add(c.ws); }
  return out;
}

/** Index box: headings ("NSE 20-SHARE INDEX ...") and lines ("Up 0.60 points to close at 230.10"), paired in printed order. */
export function parseIndexText(headText, lineText = headText) {
  const names = [['NASI', /ALL\s*SHARE/i], ['NSE 20', /NSE\s*20/i], ['NSE 25', /NSE\s*25/i], ['NSE 10', /NSE\s*10/i], ['NSE Banking', /BANKING\s*SECTOR/i]];
  const heads = String(headText).split('\n').map((l) => names.find(([, re]) => re.test(l))?.[0]).filter(Boolean);
  const lines = String(lineText).split('\n').map((l) => /(up|down|unchanged)?\W*([\d,.]*)\s*(?:points?)?\s*to\s*close\s*at\s*([\d,]+\.\d{2})/i.exec(l)).filter(Boolean);
  // The box has had the same five lines in the same order on every list, and OCR often skips the white-on-grey headings.
  const order = lines.length === names.length ? names.map(([n]) => n) : heads.length === lines.length ? heads : [];
  const out = {}; order.forEach((n, i) => {
    const m = lines[i]; const level = +m[3].replace(/,/g, ''); const size = +m[2].replace(/,/g, '');
    const c = !m[1] || !Number.isFinite(size) || (!size && !/unch/i.test(m[1])) ? null : /down/i.test(m[1]) ? -size : size;
    if (level > 0 && (c === null || Math.abs(c) < level * 0.1)) out[n] = { l: level, c };
  });
  return out;
}

/** Does a printed (and maybe misread) name look like this company's? */
export const nameFits = (s, name) => { const a = normName(LISTED[s]?.[1] || ''), b = normName(name); return b.length >= 4 && Math.max(sim(a, b), sim(a.slice(0, b.length), b), sim(a, b.slice(0, a.length))) >= 0.6; };
/** CORPORATE ACTIONS box -> [{ s, n: printed name, text }], one per line that can be read with certainty. The text keeps the NSE's wording from
 *  "announced" to the last date; the boxes printed to the right of it are cut off. */
export function listActions(text) {
  const t = String(text); const at = t.search(/CORPORATE\s+ACTIONS/i); if (at < 0) return []; const out = [];
  for (const l of t.slice(at).split('\n')) {
    const m = /^(.*?)\b((?:KE|UG|ZA)[\dA-Z€]{10})\b[\s;:,]*(announced.*)$/i.exec(l.replace(/€/g, 'E')); if (!m) continue;
    const isin = normIsin(m[2]); const s = Object.keys(LISTED).find((k) => LISTED[k][0] === isin); if (!s) continue;
    const DAY = '\\d{1,2}-[A-Za-z]{3,9}-\\d{4}'; const end = new RegExp(`^(announced.*?\\bon\\s+${DAY}.*?books?\\s*closure\\W*(?:${DAY}|subject to approval).*?(?:payment|crediting)\\s*(?:date)?\\W*(?:${DAY}|subject to approval))`, 'i').exec(m[3]); if (!end) continue;
    const said = end[1]; const [what] = said.split(/\bon\s+\d/i);
    // every amount must be plain digits followed by a space: "0,15", "0.3é6" and "0.5" cut short are misreads
    const amounts = [...what.matchAll(/(?:kes|ksh|usd|ushs?|frw|rwf)[\s.]*([^\s;]*)/gi)].map((x) => x[1]);
    if (/dividend|distribution/i.test(what) ? !amounts.length || amounts.some((x) => !/^\d+(\.\d{1,4})?$/.test(x)) : !/\d+\s*:\s*\d+/.test(what)) continue;
    out.push({ s, n: m[1].replace(/[\s;:,]+$/, '').trim(), text: said });
  }
  return out;
}

/** Keep only rows that can be true. ctx.prev = official closes of the previous session, ctx.last = last trades that day (live feed). */
export function validateRows(raw, ctx = {}) {
  const rows = {}; const rejected = [];
  for (const [s, r] of Object.entries(raw)) {
    const why = [];
    let prev = r.prev; const known = ctx.prev?.[s];
    if (known > 0 && prev !== known) { if (prev === null || Math.abs(prev / known - 1) < 1e-9 || !/^x|^c[sbra]/.test(r.status)) prev = known; }
    if (!(r.close > 0)) why.push('no close');
    else {
      if (!onTick(r.close) && r.close !== prev) why.push(`off tick ${r.close}`);
      // A close beyond the 10% daily limit is usually a misread digit. It is real (Uchumi, 23 Dec 2026: 1.25 -> 1.51) when the
      // list agrees with itself: previous close as we have it, shares traded, and the close inside the printed high and low.
      const sure = known > 0 && r.prev === known && r.vol > 0 && r.high >= r.low && r.low > 0 && r.close >= r.low && r.close <= r.high;
      if (prev > 0 && Math.abs(r.close / prev - 1) > 0.105 + tick(prev) / prev && !/^x/.test(r.status) && !sure) why.push(`outside the 10% band (${prev} -> ${r.close})`);
      const t = tick(r.close) / 2 + 1e-9; // the VWAP is rounded to a tick, so allow half a tick beyond the day's range
      if (r.high > 0 && r.low > 0 && r.high >= r.low && r.close !== prev && (r.close > r.high + t || r.close < r.low - t)) why.push(`outside ${r.low}-${r.high}`);
      if (r.vol === 0 && prev > 0 && r.close !== prev) why.push('moved without volume');
    }
    if (why.length) rejected.push(`${s}: ${why.join(', ')}`);
    else rows[s] = [r.close, prev ?? null, r.high, r.low, r.vol || 0, 1];
  }
  return { rows, rejected };
}

// ---------- image work ----------
const run = (cmd, args, opts = {}) => new Promise((res, rej) => execFile(cmd, args, { maxBuffer: 64e6, timeout: 60000, env: { ...process.env, OMP_THREAD_LIMIT: '1' }, ...opts }, (e, out, err) => (e ? rej(new Error(`${cmd}: ${String(err || e.message).trim().split('\n').pop()}`)) : res(out))));
const has = (cmd, arg) => run(cmd, [arg]).then(() => true, () => false);
async function ensureTools(log) {
  if ((await has('tesseract', '--version')) && (await has('pdfimages', '-v'))) return;
  if (!process.env.GITHUB_ACTIONS) throw new Error('tesseract-ocr and poppler-utils are needed to read the price list');
  log('installing tesseract-ocr and poppler-utils');
  const inst = () => run('sudo', ['apt-get', 'install', '-y', '-qq', '--no-install-recommends', 'tesseract-ocr', 'tesseract-ocr-eng', 'poppler-utils'], { timeout: 120000 });
  try { await inst(); } catch { await run('sudo', ['apt-get', 'update', '-qq'], { timeout: 90000 }); await inst(); }
}
export function readPpm(buf) {
  let p = 0; const tok = () => { while (buf[p] <= 32) p++; if (buf[p] === 35) { while (buf[p] !== 10) p++; return tok(); } let s = ''; while (buf[p] > 32) s += String.fromCharCode(buf[p++]); return s; };
  const type = tok(); const w = +tok(), h = +tok(); tok(); p++;
  const n = type === 'P6' ? 3 : type === 'P5' ? 1 : 0; if (!n) throw new Error(`unexpected image type ${type}`);
  const g = Buffer.alloc(w * h);
  for (let i = 0, q = p; i < g.length; i++, q += n) g[i] = n === 1 ? buf[q] : (buf[q] * 77 + buf[q + 1] * 150 + buf[q + 2] * 29) >> 8;
  return { w, h, g };
}
/** Crop (fractions of the page) and enlarge by an integer factor, as a PGM file. */
function cropPgm(im, [fx0, fy0, fx1, fy1], k = 1, ink = 0) { // ink: keep only pixels darker than this (drops coloured bars and grid lines)
  const x0 = Math.round(fx0 * im.w), y0 = Math.round(fy0 * im.h), w = Math.round((fx1 - fx0) * im.w), h = Math.round((fy1 - fy0) * im.h);
  const out = Buffer.alloc(w * k * h * k);
  for (let y = 0; y < h * k; y++) for (let x = 0; x < w * k; x++) {
    const sx = Math.min(x0 + x / k, im.w - 1.001), sy = Math.min(y0 + y / k, im.h - 1.001), ix = Math.floor(sx), iy = Math.floor(sy), ax = sx - ix, ay = sy - iy, i = iy * im.w + ix;
    out[y * w * k + x] = im.g[i] * (1 - ax) * (1 - ay) + im.g[i + 1] * ax * (1 - ay) + im.g[i + im.w] * (1 - ax) * ay + im.g[i + im.w + 1] * ax * ay;
  }
  if (ink) for (let i = 0; i < out.length; i++) out[i] = out[i] < ink ? 0 : 255;
  return { buf: Buffer.concat([Buffer.from(`P5\n${w * k} ${h * k}\n255\n`), out]), x0, y0 };
}

/** PDF bytes -> { rows(raw), idx, dateText, totals } */
export async function readPriceList(pdf, { log = () => {} } = {}) {
  await ensureTools(log);
  const dir = await mkdtemp(join(tmpdir(), 'nse-'));
  try {
    await writeFile(join(dir, 'l.pdf'), pdf);
    await run('pdfimages', ['-f', '1', '-l', '2', join(dir, 'l.pdf'), join(dir, 'p')]);
    const files = (await readdir(dir)).filter((f) => /^p-\d+\.p[pg]m$/.test(f)).sort();
    const pages = []; for (const f of files) { const im = readPpm(await readFile(join(dir, f))); if (im.w > 1200) pages.push(im); }
    if (!pages.length) throw new Error('no page images in the price list');
    const ocr = async (im, box, k, psm, tsv, ink) => { const c = cropPgm(im, box, k, ink); const f = join(dir, `c${Math.random().toString(36).slice(2)}.pgm`); await writeFile(f, c.buf); return { text: await run('tesseract', [f, '-', '--psm', String(psm), ...(tsv ? ['tsv'] : [])]), ...c }; };
    const raw = {}; let boxes = null;
    const parsed = await Promise.all(pages.slice(0, 2).map(async (im) => { const r = await ocr(im, [0.138, 0.02, 0.899, 0.995], 1, 6, true); const words = tsvWords(r.text, r.x0, r.y0);
      const a = words.find((w) => /NASI/i.test(w.t) && w.x0 / im.w < 0.37); if (a) boxes = { im, y: a.y / im.h }; // the index boxes move down when a counter is listed
      return parseRows(words, im.w); }));
    for (const p of parsed) for (const [s, r] of Object.entries(p)) raw[s] ||= r;
    const dateText = (await ocr(pages[0], [0.7, 0.022, 0.86, 0.043], 2, 7)).text.trim();
    let idx = {}, right = '', acts = [];
    if (boxes) {
      const { im, y } = boxes; const L = [0.1405, y - 0.008, 0.362, y + 0.115];
      // headings are white on grey, the figures black on white: read them separately, then pair them in order
      const [h, l, r] = await Promise.all([ocr(im, L, 2, 6), ocr(im, L, 2, 6, false, 110), ocr(im, [0.718, y - 0.008, 0.901, y + 0.17], 2, 6)]);
      idx = parseIndexText(h.text, l.text); right = r.text;
      // the corporate actions box starts under the indices; its lines run to the edge of the boxes on the right
      acts = listActions((await ocr(im, [0.038, y + 0.115, 0.745, Math.min(0.995, y + 0.41)], 1, 6)).text);
      
    }
    return { raw, idx, dateText, totals: parseTotals(right), acts };
  } finally { await rm(dir, { recursive: true, force: true }); }
}
/** Right-hand boxes: market cap (KES bn), shares, equity turnover, deals. Each heading is followed by "today previous". */
export function parseTotals(text) {
  const out = {}; let cur = null;
  const heads = [['mcapBn', /Capitali[sz]ation/i], ['shares', /Shares\s*Traded/i], ['turnover', /Equity\s*Turnover/i], ['deals', /Deals\s*\(?Equity/i], ['', /REIT|ETF|GDR/i]];
  for (const l of String(text).split('\n')) {
    const h = heads.find(([, re]) => re.test(l)); if (h) { cur = h[0]; continue; }
    const n = l.match(/\d[\d,]*(?:\.\d+)?/g);
    if (cur && n?.length >= 2 && !out[cur]) { out[cur] = +n[0].replace(/,/g, ''); out[`${cur}Prev`] = +n[1].replace(/,/g, ''); cur = null; }
  }
  return out;
}
export function dateMatches(text, day) {
  const m = /([A-Za-z]{3})[a-z]*\W+(\d{1,2})\W+(\d{4})/.exec(text || ''); if (!m) return null;
  const mo = MON.indexOf(m[1].toUpperCase()) + 1; return mo > 0 ? `${m[3]}-${String(mo).padStart(2, '0')}-${m[2].padStart(2, '0')}` === day : null;
}

// ---------- store ----------
const KEEP_DAYS = 250;
export const closesOf = (rec) => Object.fromEntries(Object.entries(rec?.rows || {}).map(([s, r]) => [s, r[0]]));
export const dayBefore = (days, day) => Object.keys(days).filter((d) => d < day).sort().pop() || null;

async function fetchPdf(url) {
  const dir = await mkdtemp(join(tmpdir(), 'nsel-'));
  try { // nse.co.ke sends headers Node's parser rejects, curl accepts them
    const code = (await run('curl', ['-sSL', '--max-time', '40', '-A', 'Mozilla/5.0 (compatible; nse-market-site/1.0)', '-D', join(dir, 'h'), '-o', join(dir, 'f'), '-w', '%{http_code}', url])).trim();
    if (code === '404') return null;
    if (code !== '200') throw new Error(`HTTP ${code}`);
    const pdf = await readFile(join(dir, 'f')); if (pdf.subarray(0, 4).toString() !== '%PDF') throw new Error('not a PDF');
    const lm = /^last-modified:\s*(.+)$/im.exec(await readFile(join(dir, 'h'), 'utf8'));
    return { pdf, publishedAt: lm ? new Date(lm[1].trim()).toISOString() : null };
  } finally { await rm(dir, { recursive: true, force: true }); }
}

/** When the posted file was last changed (ISO), or null. */
export async function pdfStamp(url) {
  const h = await run('curl', ['-sSIL', '--max-time', '20', '-A', 'Mozilla/5.0 (compatible; nse-market-site/1.0)', url]);
  const lm = /^last-modified:\s*(.+)$/im.exec(h); return lm ? new Date(lm[1].trim()).toISOString() : null;
}

/**
 * Bring the official record up to date.
 *   store    previous data/official.json (or null)
 *   days     trading days that should have a record (yyyy-mm-dd, ascending); the last 12 are checked, at most `max` lists are read per run
 *   stat     when the posted file was last changed: NSE sometimes replaces a list, so one from the last RECHECK_MS is read again if it is newer
 *   feed     { day, regular, rows:[{s,p,pc}] } the live feed: last trades of `day`, and pc = official close of the session before
 */
const RECHECK_MS = 36 * 3600e3;
export async function updateOfficial({ store, days, feed, max = 3, log = () => {}, warn = () => {}, getPdf = fetchPdf, read = readPriceList, stat = async () => null, now = Date.now() }) {
  const out = store?.schema === 1 ? store : { schema: 1, days: {} };
  let changed = false, tried = 0;
  // a list that could not be read is tried again after the others, so it never holds up a newer one
  const missed = out.missed || {}; const queue = [...days].sort().slice(-12).sort((a, b) => !!missed[a] - !!missed[b] || (a < b ? -1 : 1));
  for (const day of queue) {
    let counted = false;
    if (tried >= max) continue;
    try {
      const have = out.days[day]?.url ? out.days[day] : null;
      if (have) {
        if (!have.publishedAt || now - Date.parse(have.publishedAt) > RECHECK_MS) continue;
        const at = await stat(listUrl(day)); if (!at || at <= have.publishedAt) continue;
        log(`price list ${day}: replaced by the NSE at ${at} (we read the one from ${have.publishedAt}), reading it again`);
      }
      const f = await getPdf(listUrl(day));
      if (!f) { log(`price list ${day}: not posted yet`); continue; }
      tried++; counted = true;
      const r = await read(f.pdf, { log });
      const pd = dayBefore(out.days, day); const adjacent = pd && days.includes(pd) && !days.some((d) => d > pd && d < day);
      const prev = adjacent ? closesOf(out.days[pd]) : {};
      const same = Object.entries(r.raw).filter(([s, x]) => prev[s] > 0 && x.prev > 0); const agree = same.filter(([s, x]) => x.prev === prev[s]).length;
      const dm = dateMatches(r.dateText, day);
      if (dm === false || (dm === null && !(same.length >= 30 && agree / same.length > 0.85))) throw new Error(`date on the list ("${r.dateText}") does not match`);
      const v = validateRows(r.raw, { prev });
      if (adjacent) for (const [k, x] of Object.entries(r.idx)) { const p = out.days[pd].idx?.[k]?.l; if (p && x.c !== null && Math.abs(x.l - x.c - p) > 0.021) { log(`price list ${day}: ${k} ${x.l} (${x.c}) does not follow from ${p}, left out`); delete r.idx[k]; } }
      const n = Object.keys(v.rows).length; if (n < 45) throw new Error(`only ${n} usable rows`);
      if (v.rejected.length) log(`price list ${day}: left out ${v.rejected.join('; ')}`);
      const old = out.days[day]?.rows || {}; for (const [s, x] of Object.entries(old)) { if (!v.rows[s]) v.rows[s] = x; }
      out.days[day] = { url: listUrl(day), publishedAt: f.publishedAt, readAt: new Date().toISOString(), idx: r.idx, ...r.totals, ...(r.acts?.length ? { acts: r.acts } : {}), rows: v.rows, susp: Object.entries(r.raw).filter(([s, x]) => x.status === 's' && !x.vol && LISTED[s]).map(([s]) => s) };
      delete missed[day]; changed = true; log(`price list ${day}: ${n} closes, ${Object.keys(r.idx).length} indices`);
    } catch (e) { if (!counted) tried++; missed[day] = (missed[day] || 0) + 1; warn(`price list ${day}: ${e.message}`); }
  }
  for (const d of Object.keys(missed)) if (!queue.includes(d)) delete missed[d];
  if (Object.keys(missed).length) out.missed = missed; else delete out.missed;
  if (fillFromNext(out, days)) changed = true;
  if (feed?.regular && confirmWithFeed(out, days, feed, log)) changed = true;
  const all = Object.keys(out.days).sort(); for (const d of all.slice(0, -KEEP_DAYS)) { out.days[d].rows = {}; } // old days keep only index levels and market totals
  if (changed || !out.updatedAt) out.updatedAt = new Date().toISOString();
  return out;
}

/** A counter left out of one list is filled from the previous close printed on the next session's list. */
export function fillFromNext(out, days) {
  const ds = [...days].sort(); let changed = false;
  for (let i = 0; i + 1 < ds.length; i++) {
    const a = out.days[ds[i]], b = out.days[ds[i + 1]]; if (!a?.url || !b?.url) continue;
    for (const [s, r] of Object.entries(b.rows)) if (!a.rows[s] && r[1] > 0) { a.rows[s] = [r[1], null, null, null, null, 2]; changed = true; }
  }
  return changed;
}

/** The live feed's previous close IS the last session's official close: use it to confirm, correct or fill that day. */
export function confirmWithFeed(out, days, feed, log = () => {}) {
  const day = days.filter((d) => d < feed.day).sort().pop(); if (!day) return false;
  const rec = out.days[day] ||= { rows: {} }; let changed = false;
  for (const { s, pc } of feed.rows) {
    if (!(pc > 0)) continue; const c = +pc.toFixed(2); const r = rec.rows[s];
    if (!r) { rec.rows[s] = [c, null, null, null, null, 3]; changed = true; }
    else if (r[0] === c) { if (r[5] === 1) { r[5] = 2; changed = true; } }
    else if (r[5] === 1) { log(`${s} ${day}: list read ${r[0]}, feed previous close ${c}; using the feed`); r[0] = c; r[5] = 3; changed = true; }
  }
  return changed;
}

/** Is it 20 minutes past the NSE close (15:00, 16:00 from 4 January 2027), Nairobi time? */
export const afterClose = (now) => { const t = new Date(now + 3 * 3600e3), [h, m] = globalThis.MPDays.close(t.toISOString().slice(0, 10)); return t.getUTCHours() * 60 + t.getUTCMinutes() >= h * 60 + m + 20; };
/** Trading days after the last one the sheet knows of (its feed or archive can stop, 28 and 29 Dec 2026), up to `now`.
 *  The newest day counts from 20 minutes after the close. `holiday(day)` names a public holiday; other closed days have no list to read. */
export function daysSince(last, now, holiday = () => null) {
  const eat = new Date(now + 3 * 3600e3); const end = eat.toISOString().slice(0, 10); const late = afterClose(now);
  const out = []; if (!last) return out;
  for (let t = Date.parse(last) + 86400e3; ; t += 86400e3) {
    const d = new Date(t).toISOString().slice(0, 10); if (d > end || (d === end && !late)) return out.slice(-7);
    if (![0, 6].includes(new Date(t).getUTCDay()) && !holiday(d)) out.push(d);
  }
}

/** After the list is out, a day's price is the official close; the last trade is kept as `last`.
 *  When the feed stopped on an earlier day, the newest list gives the prices and the date. */
export function applyToEquities(section, store) {
  if (section?.rows) section.suspended = suspendedNow(store).map((x) => ({ ...x, sec: section.rows.find((r) => r.s === x.s)?.sec || x.sec || 'Other' }));
  const feedDay = String(section?.asOf || '').slice(0, 10); if (!feedDay) return false;
  const newest = Object.keys(store?.days || {}).filter((d) => store.days[d].url && Object.keys(store.days[d].rows || {}).length >= 45).sort().pop();
  const day = newest > feedDay ? newest : feedDay; const rec = store?.days?.[day]; if (!rec?.url) return false;
  if (day > feedDay) { section.feedAsOf = section.asOf; section.asOf = `${day} ${globalThis.MPDays.close(day).map((x) => String(x).padStart(2, '0')).join(':')}:00 EAT`; section.updatedAt = rec.publishedAt || rec.readAt || section.updatedAt; }
  for (const r of section.rows) {
    const o = rec.rows[r.s]; if (!o) continue;
    const pc = o[1] > 0 ? o[1] : r.pc; if (day === feedDay) r.last = r.p; r.p = o[0]; if (o[4] !== null) r.vol = o[4];
    if (pc > 0) { r.pc = pc; r.c = +(o[0] - pc).toFixed(4); r.pct = +((o[0] / pc - 1) * 100).toFixed(4); }
  }
  section.official = { day, publishedAt: rec.publishedAt || null };
  return true;
}
/** Replace last-trade values in the archived series ({dates, series}) with official closes. */
export function applyToSeries(hist, store) {
  if (!hist?.series || !store?.days) return;
  hist.dates.forEach((d, i) => { const rec = store.days[String(d).slice(0, 10)]; if (rec) for (const [s, v] of Object.entries(hist.series)) if (rec.rows[s]) v[i] = rec.rows[s][0]; });
}
/** Index rows of the newest list, in the shape mergeIndices() takes, plus the levels of earlier lists. */
export function indexRows(store) {
  const days = Object.keys(store?.days || {}).filter((d) => Object.keys(store.days[d].idx || {}).length).sort(); const day = days[days.length - 1]; if (!day) return [];
  const rec = store.days[day];
  return Object.entries(rec.idx).map(([name, x]) => ({ name, level: x.l, chg: x.c, pct: x.c !== null ? +((x.c / (x.l - x.c)) * 100).toFixed(4) : null, asOf: day, src: 'NSE price list', upd: rec.readAt, levels: days.map((d) => store.days[d].idx[name]?.l ?? null) }));
}
/** Daily index closes in the shape of data/history/<SYMBOL>.json: {NASI, NSE20, NSE25, NSE10, NSEBANK}. */
export function indexHistory(store) {
  const out = {}; const days = Object.keys(store?.days || {}).sort();
  for (const [name, s] of [['NASI', 'NASI'], ['NSE 20', 'NSE20'], ['NSE 25', 'NSE25'], ['NSE 10', 'NSE10'], ['NSE Banking', 'NSEBANK']]) {
    const f = { s, sec: 'Index', d: [], c: [], v: [], p: [] };
    for (const d of days) { const x = store.days[d].idx?.[name]; if (!(x?.l > 0)) continue; f.d.push(d); f.c.push(x.l); f.v.push(null); f.p.push(x.c !== null ? +((x.c / (x.l - x.c)) * 100).toFixed(4) : null); }
    if (f.d.length) out[s] = f;
  }
  return out;
}
