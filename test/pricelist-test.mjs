// Offline checks for scripts/pricelist.mjs (no network, no OCR).
import assert from 'node:assert/strict';
import { listUrl, parseRows, parseIndexText, parseTotals, dateMatches, validateRows, updateOfficial, applyToEquities, applyToSeries, indexRows, fillFromNext, indexHistory } from '../scripts/pricelist.mjs';

assert.equal(listUrl('2026-12-21'), 'https://www.nse.co.ke/wp-content/uploads/21-DEC-26.pdf');
assert.equal(dateMatches('December 21, 2026', '2026-12-21'), true);
assert.equal(dateMatches('December 18, 2026', '2026-12-21'), false);
assert.equal(dateMatches('???', '2026-12-21'), null);

// a line as OCR returns it (lost decimal points, "Ple", garbled ISIN), page width 2480
const W = 2480; let n = 0;
const line = (name, isin, st, high, low, close, prev, vol) => { n++; const w = []; const left = (t, x) => t && w.push({ x0: x, x1: x + 40, y: n * 30, line: `l${n}`, t, conf: 90 }); const right = (t, x) => t && w.push({ x0: x - 60, x1: x, y: n * 30, line: `l${n}`, t, conf: 90 });
  name.split(' ').forEach((t, i) => left(t, 356 + i * 60)); left(isin, 936); left(st, 1088); right(high, 1405); right(low, 1572); right(close, 1764); right(prev, 2011); right(vol, 2224); return w; };
const raw = parseRows([
  ...line('Safaricom Ple Ord 0.05', 'KE1000001402', '', '33.00', '32.30', '32.50', '32.45', '9,952,844'),
  ...line('Kenya Airways Ltd Ord', 'ke0000000307', '', '5.00', '4.90', '497', '4.96', '154,956'),
  ...line('Express Kenya Ple Ord', 'KE0000000224', 'xp', '774', '7.10', '7.58', '7.60', '1,646'),
  ...line('ARM Cement Plc Ord', 'KE0000000034', 'S', '', '', '5.55', '5.55', ''),
  ...line('The Limuru Tea Co. Ple', 'KE0000000356', '', '520.00', '510.00', '560.00', '560.00', '2'),
], W);
assert.deepEqual([raw.SCOM.close, raw.SCOM.prev, raw.SCOM.vol], [32.5, 32.45, 9952844]);
assert.equal(raw.KQ.close, 4.97); assert.equal(raw.XPRS.high, 7.74); assert.ok(!raw['XPRS-R']);

const v = validateRows(raw, { prev: { SCOM: 32.45 } });
assert.deepEqual(v.rejected, []); // LIMT: under 100 shares, so the previous close stands outside the day's range; ARM: suspended, unchanged
assert.equal(v.rows.LIMT[0], 560);
const bad = validateRows({ SCOM: { ...raw.SCOM, close: 82.5 }, KQ: { ...raw.KQ, close: 4.79 }, EQTY: { high: 95.25, low: 93, close: 93.6, prev: 93.25, vol: 5, status: '' } });
assert.deepEqual(Object.keys(bad.rows), []); assert.equal(bad.rejected.length, 3); // misread digit, outside the range, off the price tick

// a real jump above 10% (Uchumi, 23 Dec 2026): kept when the list agrees with itself, still refused when it does not
const jump = { high: 2.35, low: 1.39, close: 1.51, prev: 1.25, vol: 1653497, status: '' };
assert.deepEqual(validateRows({ UCHM: jump }, { prev: { UCHM: 1.25 } }).rows.UCHM, [1.51, 1.25, 2.35, 1.39, 1653497, 1]);
for (const x of [{ prev: 1.35 }, { high: null, low: null }, { vol: 0 }, { low: 1.2, high: 1.3 }]) assert.equal(validateRows({ UCHM: { ...jump, ...x } }, { prev: { UCHM: 1.25 } }).rejected.length, 1);
assert.equal(validateRows({ UCHM: jump }).rejected.length, 1); // previous close not confirmed by our own record

const lines = 'Up 0.60 points to close at 230.10\nUp 8.07 points to close at 4066.01\nDown 26.45 points to close at 6526.06\nUp 7.05 points to close at 2533.41\nUp 2.21 points to close at 273.67';
assert.deepEqual(parseIndexText('', lines)['NSE 25'], { l: 6526.06, c: -26.45 });
assert.deepEqual(parseIndexText('', lines.split('\n').slice(1).join('\n')), {}); // a line is missing: do not guess
assert.deepEqual(parseTotals('Market Capitalization in Kes. Billion\nToday Previous\n3,890.285 3,880.179\nTotal Deals (Equity)\n10,062 9,027\nETF Turnover\n1 2'), { mcapBn: 3890.285, mcapBnPrev: 3880.179, deals: 10062, dealsPrev: 9027 });

// store: list for 21 Dec, then the 22 Dec feed's previous close corrects one misread and fills one gap
const many = Object.fromEntries(Object.entries(raw)); const { LISTED } = await import('../scripts/pricelist.mjs');
for (const s of Object.keys(LISTED)) many[s] ||= { high: 10.1, low: 9.9, close: 10, prev: 10, vol: 500, status: '' };
delete many['XPRS-R']; many.ABSA = { ...many.ABSA, close: null };
const read = async () => ({ raw: many, idx: parseIndexText('', lines), dateText: 'December 21, 2026', totals: { mcapBn: 3890.285 } });
const getPdf = async (u) => (u.includes('21-DEC') ? { pdf: Buffer.from('%PDF'), publishedAt: '2026-12-21T12:39:10.000Z' } : null);
let st = await updateOfficial({ store: null, days: ['2026-12-21', '2026-12-22'], feed: { day: '2026-12-22', regular: true, rows: [{ s: 'SCOM', pc: 32.5 }, { s: 'KQ', pc: 4.98 }, { s: 'ABSA', pc: 30.950000000000003 }] }, getPdf, read });
assert.deepEqual([st.days['2026-12-21'].rows.SCOM[5], st.days['2026-12-21'].rows.KQ[0], st.days['2026-12-21'].rows.ABSA[0]], [2, 4.98, 30.95]);
assert.ok(!st.days['2026-12-22']);
await assert.doesNotReject(updateOfficial({ store: null, days: ['2026-12-18'], getPdf: async () => ({ pdf: Buffer.from('%PDF') }), read })); // wrong date on the list
st = await updateOfficial({ store: st, days: ['2026-12-21'], getPdf: async () => { throw new Error('should not download again'); }, read, warn: (m) => { throw new Error(m); } });

// NSE sometimes replaces a list after posting it (23 Dec 2026: NASI 234.15, then 233.99): a newer file is read again, the same file is not
const now = Date.parse('2026-12-21T13:30:00Z'); const copy = () => structuredClone(st); let reads = 0;
const fixed = async () => { reads++; return { raw: { ...many, SCOM: { ...many.SCOM, close: 32.6 } }, idx: parseIndexText('', lines.replace('Up 0.60 points to close at 230.10', 'Up 0.44 points to close at 229.94')), dateText: 'December 21, 2026', totals: { mcapBn: 3887.6 } }; };
const again = (lm, o = {}) => updateOfficial({ store: copy(), days: ['2026-12-21'], now, stat: async () => lm, read: fixed, getPdf: async () => ({ pdf: Buffer.from('%PDF'), publishedAt: lm }), ...o });
let re = await again('2026-12-21T13:05:00.000Z');
assert.deepEqual([reads, re.days['2026-12-21'].idx.NASI.l, re.days['2026-12-21'].rows.SCOM[0], re.days['2026-12-21'].mcapBn, re.days['2026-12-21'].publishedAt], [1, 229.94, 32.6, 3887.6, '2026-12-21T13:05:00.000Z']);
re = await again('2026-12-21T12:39:10.000Z'); assert.deepEqual([reads, re.days['2026-12-21'].idx.NASI.l], [1, 230.1]); // unchanged file
re = await again(null); assert.equal(reads, 1); // no answer: keep what we have
await again('2026-12-24T13:05:00.000Z', { now: now + 5 * 864e5 }); assert.equal(reads, 1); // old lists are left alone
re = await again('2026-12-21T13:05:00.000Z', { read: async () => { throw new Error('unreadable'); } }); assert.equal(re.days['2026-12-21'].idx.NASI.l, 230.1); // a failed second read changes nothing

const sec = { asOf: '2026-12-21 15:20:11 EAT', rows: [{ s: 'SCOM', p: 32.85, pc: 32.45, c: 0.4, pct: 1.2327 }, { s: 'NEWL', p: 9 }] };
assert.equal(applyToEquities(sec, st), true);
assert.deepEqual([sec.rows[0].p, sec.rows[0].last, sec.rows[0].pct, sec.rows[1].p], [32.5, 32.85, 0.1541, 9]);
assert.equal(applyToEquities({ asOf: '2026-12-22 10:00:00 EAT', rows: [] }, st), false); // next session: live prices
const h = { dates: ['2026-12-18', '2026-12-21'], series: { SCOM: [32.5, 32.85] } }; applyToSeries(h, st); assert.deepEqual(h.series.SCOM, [32.5, 32.5]);
const ix = indexRows(st); assert.deepEqual([ix[0].name, ix[0].level, ix[0].pct, ix[0].asOf], ['NASI', 230.1, 0.2614, '2026-12-21']);
const gap = { days: { '2026-12-10': { url: 'x', rows: {} }, '2026-12-11': { url: 'y', rows: { WSAB: [14.2, 12.95, null, null, 10, 1] } } } };
assert.equal(fillFromNext(gap, ['2026-12-11', '2026-12-10']), true); assert.equal(gap.days['2026-12-10'].rows.WSAB[0], 12.95);
const ih = indexHistory(st).NASI; assert.deepEqual([ih.s, ih.sec, ih.d.at(-1), ih.c.at(-1), ih.p.at(-1)], ['NASI', 'Index', '2026-12-21', 230.1, 0.2614]);
console.log('price list test passed');

// suspended counters: known ones, plus new S marks, until they trade again
const { suspendedNow } = await import('../scripts/pricelist.mjs'); const names = (x) => suspendedNow(x).map((r) => r.s);
assert.equal(raw.ARM.status, 's');
assert.deepEqual(names(null), ['ARM', 'BAMB', 'CABL', 'DCON', 'MSC', 'TCL']);
const sus = { days: { '2027-01-04': { rows: { KQ: [5, 5, null, null, 0, 1], ARM: [5.55, 5.55, null, null, 0, 1] }, susp: ['KQ'] }, '2027-01-05': { rows: { BAMB: [55, 54, 55, 54, 900, 1] } } } };
assert.deepEqual(names(sus), ['ARM', 'CABL', 'DCON', 'KQ', 'MSC', 'TCL']);
assert.deepEqual(suspendedNow(sus)[0], { s: 'ARM', name: 'ARM Cement Plc', sec: 'Construction & Allied', p: 5.55 });
const secS = { asOf: '2027-01-05 10:00:00 EAT', rows: [{ s: 'KQ', sec: 'Commercial & Services', p: 5 }] }; applyToEquities(secS, sus);
assert.equal(secS.suspended.find((x) => x.s === 'KQ').sec, 'Commercial & Services'); // listed even before the day's price list is out

// the sheet stopped (login locked 28 Dec 2026, 09:55): later lists are still looked for, and the newest one gives the prices
const { daysSince } = await import('../scripts/pricelist.mjs'); await import('../site/assets/js/nse-days.js');
const hol = globalThis.MPDays.holiday; const at = (s) => Date.parse(`${s}+03:00`);
assert.deepEqual(daysSince('2026-12-28', at('2026-12-29T19:00'), hol), ['2026-12-29']);
assert.deepEqual(daysSince('2026-12-28', at('2026-12-29T15:19'), hol), []);
assert.deepEqual(daysSince('2026-12-29', at('2026-12-29T19:00'), hol), []);
assert.deepEqual(daysSince('2026-12-23', at('2027-01-04T10:00'), hol), ['2026-12-24', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31']); // Christmas, weekends and New Year left out
assert.deepEqual(daysSince('', at('2026-12-29T19:00'), hol), []);
assert.deepEqual(daysSince('2026-12-31', at('2027-01-04T15:40'), hol), [], 'the market is still open until 16:00 from 4 January 2027');
assert.deepEqual(daysSince('2026-12-31', at('2027-01-04T16:20'), hol), ['2027-01-04']);
const flat = (p) => Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`X${i}`, [p, p - 1, p, p, 10, 1]]));
const late = { days: { '2026-12-28': { url: 'a', publishedAt: '2026-12-28T12:30:00.000Z', rows: flat(10) }, '2026-12-29': { url: 'b', publishedAt: '2026-12-29T12:30:28.000Z', rows: flat(11) }, '2026-12-30': { url: 'c', rows: {} } } };
const stuck = { asOf: '2026-12-28 09:54:44 EAT', rows: [{ s: 'X1', p: 9.5, pc: 9 }] }; assert.equal(applyToEquities(stuck, late), true);
assert.equal(stuck.feedAsOf, '2026-12-28 09:54:44 EAT'); // the watchdog still sees that the feed stopped
assert.deepEqual([stuck.asOf, stuck.updatedAt, stuck.official.day, stuck.rows[0].p, stuck.rows[0].pc, stuck.rows[0].last], ['2026-12-29 15:00:00 EAT', '2026-12-29T12:30:28.000Z', '2026-12-29', 11, 10, undefined]);
const four = { asOf: '2026-12-31 09:54:44 EAT', rows: [{ s: 'X1', p: 9.5, pc: 9 }] }; applyToEquities(four, { days: { '2027-01-04': { url: 'd', rows: flat(12) } } }); assert.equal(four.asOf, '2027-01-04 16:00:00 EAT');
const live = { asOf: '2026-12-31 10:00:00 EAT', rows: [{ s: 'X1', p: 12, pc: 11 }] }; assert.equal(applyToEquities(live, late), false); assert.equal(live.rows[0].p, 12);
