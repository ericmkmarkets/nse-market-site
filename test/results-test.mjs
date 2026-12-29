// Yearly results on the company pages: the typed figures must hang together, and the drawing must not mislead
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
const R = createRequire(import.meta.url)('../site/assets/js/results.js');
const D = JSON.parse(await readFile(new URL('../site/assets/data/financials.json', import.meta.url), 'utf8'));
const num = (x) => typeof x === 'number' && Number.isFinite(x);

// return on equity
assert.equal(R.roe(10, 90, 110), 10); assert.equal(R.roe(-10, 90, 110), -10);
for (const x of [[10, null, 100], [10, 100, null], [10, -5, 100], [10, 100, -5], [null, 90, 110]]) assert.equal(R.roe(...x), null, String(x));

// the opening equity: last year's closing, a restated one when given, nothing across a missing year
const T = { unit: 1e6, month: 12, label: 'Revenue', rows: [[2020, 1, 1, 1, 100], [2021, 1, 10, 1, 100], [2022, 1, 10, 1, 100, 300], [2024, 1, 10, 1, 100]] };
assert.deepEqual(R.years(T).map((r) => r.roe), [null, 10, 5, null]); assert.equal(R.years(T, 3).length, 3);
assert.deepEqual(R.years({ ...T, noRoe: [2021] }).map((r) => r.roe), [null, null, 5, null]);

// the data file
const cos = Object.entries(D.companies); assert.ok(cos.length >= 45);
for (const [s, c] of cos) {
  assert.match(s, /^[A-Z]{2,5}$/); assert.ok(c.rows.length && c.month >= 1 && c.month <= 12 && [1, 1e3, 1e6, 1e9].includes(c.unit) && c.label, s);
  let last = 0; const shares = [];
  for (const r of c.rows) {
    const [y, rev, profit, eps, equity, opening] = r; const at = `${s} ${y}`;
    assert.ok(r.length === 5 || r.length === 6, at); assert.ok(y > last && y >= 2020 && y <= 2035, at); last = y;
    r.forEach((x) => assert.ok(x === null || num(x), at));
    if (num(rev)) assert.ok(rev >= 0, `${at} revenue below zero`);
    if (num(profit) && num(eps) && profit && eps) { // whole-group profit and the owners' part can differ in sign only when small
      const n = profit / eps; if (n > 0) shares.push([y, n]); else assert.ok(Math.abs(eps) < 0.1 || c.note, `${at}: profit ${profit} but ${eps} a share`);
    }
    if (num(opening)) assert.ok(num(equity), at);
  }
  // profit divided by EPS is roughly the number of shares; a jump means a figure is in the wrong unit, column or row
  shares.forEach(([y, n], i) => { const b = shares[i - 1]; if (b && Math.min(...c.rows.filter((r) => r[0] === y || r[0] === b[0]).map((r) => Math.abs(r[3]))) >= 0.5) assert.ok(n / b[1] < 4 && n / b[1] > 0.25, `${s}: share count from ${Math.round(b[1])} (${b[0]}) to ${Math.round(n)} (${y})`); });
}

// Standard Chartered reports group and company side by side: these are the consolidated columns of its yearly statements
assert.deepEqual(D.companies.SCBK.rows, [[2020, 27406934, 5440417, 13.95, 50890038], [2021, 29164419, 9043839, 23.49, 53214106], [2022, 33977048, 12057935, 31.47, 56136730],
  [2023, 41728586, 13835467, 36.17, 61532267], [2024, 50677085, 20060587, 52.65, 71776120], [2025, 42301736, 12436571, 32.47, 66320181]]);

// drawing: scale, decimals, gaps
R.set(D);
const kcb = R.measures(D.companies.KCB, R.years(D.companies.KCB)); assert.equal(kcb.out[0].unit, 'KES billion'); assert.equal(kcb.out[0].label, 'Operating income'); assert.equal(kcb.out.length, 5);
assert.ok(Math.abs(kcb.out.find((m) => m.key === 'roe').xs.at(-1) - 21.92) < 0.01);
assert.equal(R.measures(D.companies.BKG, R.years(D.companies.BKG)).out[2].unit, 'RWF');
const full = R.full('CTUM'); assert.ok(!full.includes('>Revenue<') && full.includes('no single revenue line') && full.includes('ends in March') && full.includes('2026 <small>Mar'));
assert.ok(!R.full('UCHM').includes('Return on equity')); assert.equal(R.full('NOPE'), ''); assert.equal(R.small('NOPE'), '');
for (const [s] of cos) for (const h of [R.full(s), R.small(s)]) assert.ok(!/NaN|undefined|Infinity|>null/.test(h), s);

// the report behind a year: a half-year result filed as a full year is not taken
const docs = [{ k: 'fy', y: 2023, end: '2023-06-30', href: 'half' }, { k: 'fy', y: 2023, end: '2023-12-31', href: 'full' }, { k: 'ar', y: 2022, href: 'ar' }];
assert.equal(R.pick(docs, 2023, { month: 12 }).href, 'full'); assert.equal(R.pick(docs, 2022, { month: 12 }).href, 'ar'); assert.equal(R.pick(docs, 2021, { month: 12 }).href, 'ar'); assert.equal(R.pick(docs, 2020, { month: 12 }), null);
console.log(`results tests passed, ${cos.length} companies, ${cos.reduce((a, [, c]) => a + c.rows.length, 0)} years`);
