// The PDF report's own words and stand-in figures (apps-script/NSE_Market_PDF_Report.gs), and the dates the site hands it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { aheadList } from '../scripts/ahead.mjs';

const g = { console, JSON, Math, Object, Array, String, Number, Date, isFinite, isNaN, parseInt, parseFloat, num_: (v) => (v === '' || v === null || v === undefined ? NaN : Number(v)), log_() {},
  Utilities: { formatDate: (d, z, f) => { const x = new Date(d); const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']; assert.equal(f, 'd MMM'); return `${x.getUTCDate()} ${M[x.getUTCMonth()]}`; }, parseDate: (k) => new Date(`${k}T00:00:00Z`) } };
vm.createContext(g); vm.runInContext(readFileSync(new URL('../apps-script/NSE_Market_PDF_Report.gs', import.meta.url), 'utf8'), g);
const L = (n) => Array.from({ length: n }, () => ({})); const long = { name: 'Shri Krishana Overseas (SKL) PLC', chg: 0.0585 };

// ---- the headline: the NASI first, and a company name is never cut
const D = { basis: 'official', gain: [long, ...L(33)], lose: L(18), flat: [], indices: [{ key: 'NASI', lvl: 234.84, chg: 0.0026, src: 'NSE' }] };
assert.equal(g.rptHeadline_(D), 'The NASI rose 0.26% to 234.84. 34 stocks rose and 18 fell.');
assert.equal(g.rptHeadline_({ ...D, basis: 'live' }), 'The NASI is up 0.26% at 234.84. 34 stocks are up and 18 are down.');
assert.equal(g.rptHeadline_({ ...D, indices: [{ lvl: 230, chg: -0.01, src: 'Estimate' }] }), 'The NASI fell about 1.00% to 230.00. 34 stocks rose and 18 fell.');
assert.equal(g.rptHeadline_({ ...D, indices: [{ lvl: 230, chg: 0.00001, src: 'NSE' }], lose: L(1) }), 'The NASI ended flat at 230.00. 34 stocks rose and 1 fell.');
assert.equal(g.rptHeadline_({ ...D, indices: [{ lvl: 230, chg: NaN, lastChg: 0.01 }] }), '34 NSE stocks rose and 18 fell, with Shri Krishana Overseas leading at +5.9%.');
assert.equal(g.rptHeadline_({ ...D, indices: [], gain: [], lose: [] }), 'No NSE stock changed price today.');

// ---- turnover against its own average, not against one odd day
assert.equal(g.rptUsual_([100, 200, 300, 200, 200, 999]), 200); // today's own figure is the last one and stays out
assert.ok(Number.isNaN(g.rptUsual_([100, 200, 300, 999]))); assert.equal(g.rptUsual_([0, 100, 100, 100, 100, 100, 5]), 100); // a day without figures does not count
assert.equal(g.rptAgainst_(0.66), '34% below'); assert.equal(g.rptAgainst_(1.5), '50% above'); assert.equal(g.rptAgainst_(1.004), 'in line with'); assert.equal(g.rptAgainst_(NaN), '');

// ---- market values and ratios: the site's last good ones stand in when the sheet has none
const site = { sections: { equities: { fundamentalsDates: { pe: '2026-12-23', dy: '2026-12-23', mc: '2026-12-22' }, rows: [{ s: 'SCOM', mc: 1e12, pe: 15, dy: 4 }, { s: 'KCB', mc: 2e11, pe: 5, dy: 6 }, { s: 'EQTY', mc: 3e11 }] } } };
const empty = () => ({ SCOM: { pe: NaN, mcap: NaN, dy: NaN }, KCB: { pe: NaN, mcap: NaN, dy: NaN } });
let f = empty(); assert.deepEqual({ ...g.rptLastGood_(f, site) }, { mcap: '2026-12-22', pe: '2026-12-23', dy: '2026-12-23' });
assert.equal(f.SCOM.mcap, 1e12); assert.equal(f.SCOM.capDay, '2026-12-22'); assert.equal(f.KCB.pe, 5); assert.equal(f.EQTY.mcap, 3e11);
f = { SCOM: { pe: 14, mcap: 9e11, dy: 4 }, KCB: { pe: 5, mcap: 2e11, dy: 6 }, EQTY: { pe: 6, mcap: 3e11, dy: 5 } }; assert.deepEqual({ ...g.rptLastGood_(f, site) }, {}); assert.equal(f.SCOM.mcap, 9e11); // the sheet's own figures win
f = { SCOM: { pe: 14, mcap: NaN, dy: 4 }, KCB: { pe: 5, mcap: NaN, dy: 6 }, EQTY: { pe: 6, mcap: NaN, dy: NaN } }; assert.deepEqual({ ...g.rptLastGood_(f, site) }, { mcap: '2026-12-22' }); assert.equal(f.SCOM.pe, 14);
assert.deepEqual({ ...g.rptLastGood_(empty(), null) }, {});

// ---- today's price: DigiTrader, else a trade recorded today, else the last NSE price. Refinitiv's price never stands in: the report goes to subscribers
const px = (q, t, h) => ({ ...g.rptPrice_(q, t, h) });
assert.deepEqual(px({ last: 10, prev: 8, chg: 25 }, { close: 9 }, 7), { price: 10, prev: 8, chg: 0.25 });
let u = px({}, { close: 11 }, 10); assert.equal(u.price, 11); assert.equal(u.prev, 10); assert.ok(Math.abs(u.chg - 0.1) < 1e-9);
u = px({}, undefined, 10); assert.equal(u.price, 10); assert.equal(u.prev, 10); assert.ok(Number.isNaN(u.chg)); // today is not known, so it is not "unchanged"
u = px({}, undefined, NaN); assert.ok(Number.isNaN(u.price) && Number.isNaN(u.chg));

// ---- speed: day and time of a trade come from arithmetic (a formatDate call per trade ran the report into Google's six-minute limit on 31 Dec 2026)
for (const [t, d, h] of [['2026-12-31T20:59:59Z', '2026-12-31', '23:59:59'], ['2026-12-31T21:00:00Z', '2027-01-01', '00:00:00'], ['2028-02-29T06:05:09.900Z', '2028-02-29', '09:05:09']]) {
  const x = new Date(t); assert.equal(g.rptDayKey_(x), d); assert.equal(g.rptTimeStr_(x), `${d} ${h}`);
}
assert.equal(g.rptDayKey_('2026-12-31 10:00'), '2026-12-31'); assert.equal(g.rptDayKey_('x'), ''); assert.equal(g.rptTimeStr_(''), ''); assert.equal(g.rptDayKey_(new Date(NaN)), '');
const T0 = Date.UTC(2026, 11, 31, 14, 30); // 17:30 EAT
assert.equal(g.rptMktFresh_('2026-12-31 17:12:29', T0), true); assert.equal(g.rptMktFresh_('2026-12-31 16:59:00', T0), false); assert.equal(g.rptMktFresh_('', T0), false); assert.equal(g.rptMktFresh_(null, T0), false);

// ---- coming dates
const day = (d, t) => ({ d, t });
assert.deepEqual([...g.rptAhead_({ ahead: [day('2026-12-29', 'old'), day('2026-12-30', 'a'), day('2027-01-12', 'b'), day('2027-01-13', 'too far'), { d: 5 }, null] }, '2026-12-30')].map((x) => x.t), ['a', 'b']);
assert.deepEqual([...g.rptAhead_(null, '2026-12-30')], []); assert.deepEqual([...g.rptAhead_({ ahead: 'x' }, '2026-12-30')], []);

// ---- the site's side: the same list as the home page, with company names
const out = { soon: { actions: [{ s: 'KPLC', k: 'dividend', type: 'Final', amt: 1.2, cur: 'KES', books: '2026-11-27', pay: '2026-12-31' }], results: [] }, sections: { fixedIncome: { auctions: [{ type: 'primary', saleEnd: '2027-01-05', issues: ['FXD1/2027/010'] }] } } };
const list = aheadList(out, '2026-12-30');
assert.deepEqual(list.map((x) => `${x.d} ${x.t}`), ['2026-12-31 Kenya Power pays its final dividend of KES 1.20 a share', '2027-01-01 NSE closed for New Year’s Day', '2027-01-05 Bond sale closes: FXD1/2027/010'].map((x, i) => (i === 1 ? `2027-01-01 NSE closed for ${globalThis.MPDays.holiday('2027-01-01')}` : x)));
assert.deepEqual(aheadList({ sections: {} }, '2026-12-14', 3), []);
console.log('pdf report: ok');
