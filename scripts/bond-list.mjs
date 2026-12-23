// Every Treasury bond still running, with its coupon and final maturity: for the calculator and the
// coupon dates in Fixed income. scripts/data/bonds.json holds what CBK's auction table (15318) and
// prospectuses say, one row per bond; the build adds bonds sold since. A coupon never changes.
//   node scripts/bond-list.mjs --seed   rebuilds the file (needs centralbank.go.ke)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const FILE = new URL('./data/bonds.json', import.meta.url);

// Infrastructure bonds that repay part of the principal early: [date, share of what is still owed], from
// their prospectuses. The model with these dates gives CBK's published prices to four decimals. An empty
// list means the bond does repay early but its prospectus is no longer online. Holdings of up to
// KES 1 million are repaid in full on the first of the dates.
export const PARTS = {
  'IFB1/2018/015': [['2028-01-17', 0.4]], 'IFB1/2018/020': [], 'IFB1/2019/016': [['2030-10-14', 0.5]], 'IFB1/2019/025': [],
  'IFB1/2021/016': [], 'IFB1/2021/018': [['2030-04-01', 0.5]], 'IFB1/2021/021': [['2031-09-01', 0.5]],
  'IFB1/2022/014': [['2030-11-04', 0.5]], 'IFB1/2022/018': [['2031-06-02', 0.5]], 'IFB1/2022/019': [['2032-02-09', 0.5]],
  'IFB1/2023/007': [['2027-12-13', 0.3]], 'IFB1/2023/017': [['2033-02-28', 0.5]],
  'IFB1/2023/6.5': [['2027-05-10', 0.5], ['2029-05-07', 0.3]], 'IFB1/2024/8.5': [['2027-02-15', 0.2], ['2030-02-11', 0.3]],
};

/** "FXD 1/2017/10(R1)", "FXD1-2017-010(T1)" -> "FXD1/2017/010"; 6.5 and 8.5-year bonds keep their decimals. */
export function bondName(s) {
  const m = /^(FXD|IFB|SDB)\s*(\d+)[/-](\d{4})[/-](\d+(?:\.\d+)?)/.exec(String(s ?? '').trim());
  return m ? `${m[1]}${m[2]}/${m[3]}/${m[4].includes('.') ? m[4] : m[4].padStart(3, '0')}` : null;
}

/** Sources in order of trust, each a list of {issue, maturity, coupon}. The first to give a value wins.
    CBK's table has typing errors and lists the dates on which some infrastructure bonds repay part of
    the principal as if they were maturities, so among its own rows the commonest, then latest, wins. */
export function mergeBonds(sources, today) {
  const out = new Map();
  for (const rows of sources) {
    const by = new Map();
    for (const r of rows || []) { const k = bondName(r.issue); if (k) (by.get(k) || by.set(k, []).get(k)).push(r); }
    const top = (rs, f) => { const n = new Map(); rs.forEach((r) => { if (r[f]) n.set(r[f], (n.get(r[f]) || 0) + 1); }); return [...n].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : -1))[0]?.[0]; };
    for (const [k, rs] of by) {
      const o = out.get(k) || out.set(k, { issue: k }).get(k);
      const latest = /^IFB/.test(k) ? rs.map((r) => r.maturity || '').sort().pop() : top(rs, 'maturity');
      o.maturity ??= latest || undefined; o.coupon ??= top(rs, 'coupon');
    }
  }
  return [...out.values()].filter((b) => b.maturity > today && b.coupon > 0).sort((a, b) => (a.maturity < b.maturity ? -1 : 1));
}

export function bondList({ auctions = [], recent = [], trades = [], today = new Date().toISOString().slice(0, 10) }) {
  const seed = JSON.parse(readFileSync(FILE, 'utf8')).bonds;
  return mergeBonds([seed, auctions.flatMap((a) => a.bonds || []), trades, recent], today).map((b) => (PARTS[b.issue] ? { ...b, parts: PARTS[b.issue] } : b));
}

if (process.argv.includes('--seed') && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { cbkTable } = await import('./cbk.mjs');
  const docs = JSON.parse(readFileSync(new URL('./data/bond-docs.json', import.meta.url), 'utf8')).docs.flatMap((d) => d.bonds || []);
  const today = new Date().toISOString().slice(0, 10);
  const bonds = mergeBonds([docs, await cbkTable('bonds', { length: 1000 })], today);
  writeFileSync(FILE, `{"about":"Kenyan Treasury bonds running on ${today}: Central Bank of Kenya","bonds":[\n${bonds.map((b) => JSON.stringify(b)).join(',\n')}\n]}\n`);
  console.log(`${bonds.length} bonds`);
}
