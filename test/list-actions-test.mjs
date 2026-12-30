// The CORPORATE ACTIONS box of the NSE's daily price list: read, confirmed by a second list, merged into the calendar
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { listActions } from '../scripts/pricelist.mjs';
import { applyFixes, buildDisclosures, mergeListActions, parseAction } from '../scripts/disclosures.mjs';
const text = await readFile(new URL('./fixtures/lists/29-DEC-26-p2.txt', import.meta.url), 'utf8');

// a real page as tesseract reads it, neighbours' text and all
const acts = listActions(text);
assert.deepEqual(acts.map((a) => a.s), ['KEGN', 'IMH', 'KPLC', 'PORT', 'KPC', 'XPRS']); // "1&M Group" is found by its ISIN
assert.equal(acts[0].text, 'announced a Final Dividend of Kes.0.75 on 07-Sep-2026; Books Closure; 29-Oct-2026; Payment date; 21-Jan-2027'); // the box printed to the right is cut off
assert.equal(acts[3].text, 'announced a Final Dividend of Kes.1.25 on 22-Jun-2026; Books Closure; SUBJECT TO APPROVAL; Payment date;SUBJECT TO APPROVAL');
// lines that cannot be read with certainty are left out: a bad amount, an unknown company, no announcement date
const L = (l) => listActions(`x announced y on 1-Jan-2026\nCORPORATE ACTIONS:\n${l}`);
assert.deepEqual(L('Kenya Re Insurance Corporation Ltd Ord 2.50; KE0000000604; announced a Final Dividend of Kes.0,15 on 28-Mar-2025; Books Closure; 20-Jun-2025; Payment date; 01-Aug-2025'), []);
assert.deepEqual(L('Centum Investment Co Ple Ord 0.50; KE0000000265; announced a Final & Special Dividend of Kes.0.42 and Kes.0.3é6 respectively on 31-Jul-2026: Books Closure; 18-Nov-2026; Payment date: 18-Dec-2026'), []);
assert.deepEqual(L('Someone Else; KE0009990604; announced a Final Dividend of Kes.0.15 on 28-Mar-2025; Books Closure; 20-Jun-2025; Payment date; 01-Aug-2025'), []);
assert.deepEqual(L('Kenya Re Insurance Corporation Ltd; KE0000000604; announced a Final Dividend of Kes.0.15; Books Closure; 20-Jun-2025'), []);
assert.deepEqual(listActions('no box on this page'), []);

// two amounts in one line
const CT = 'announced a Final & Special Dividend of Kes.0.42 and Kes.0.36 respectively on 31-Jul-2026; Books Closure; 18-Nov-2026; Payment date; 18-Dec-2026';
assert.deepEqual(parseAction('Centum', CT).map((a) => [a.type, a.amt, a.books, a.pay]), [['Final', 0.42, '2026-11-18', '2026-12-18'], ['Special', 0.36, '2026-11-18', '2026-12-18']]);

// merging
const days = (...x) => Object.fromEntries(x.map(([d, ...a]) => [d, { acts: a }]));
const site = parseAction('Centum', 'Announced a Final Dividend of Kes. 0.42 alongside a special dividend of Kes.0.36 per share on 31-July-2026; Books Closure 21-Oct-2026; Payment 18-Dec-2026');
const pick = (rows) => rows.map((a) => [a.s, a.type || a.k, a.amt ?? a.ratio, a.books, a.pay]);
const ct = { s: 'CTUM', text: CT };
assert.deepEqual(pick(mergeListActions(site, days(['2026-12-14', ct]))).map((x) => x[3]), ['2026-10-21', '2026-10-21'], 'one reading is not enough');
assert.deepEqual(mergeListActions(site, days(['2026-12-14', ct], ['2026-12-15', ct])), site, 'nor are two, when the company said another date');
const week = (x, n = 8) => days(...Array.from({ length: n }, (_, i) => [`2026-11-${10 + i}`, x]));
let m = mergeListActions(site, week(ct));
assert.deepEqual(pick(m).map((x) => x[3]), ['2026-11-18', '2026-11-18']); assert.equal(m.length, 2, 'the same two dividends');
assert.deepEqual(mergeListActions(m, week(ct)), m, 'once is as good as twice');
// a dividend the notices page never had; and a rights issue whose list misprints the year of the crediting
const eabl = { s: 'EABL', text: 'announced a Final Dividend of Kes.8.70 on 06-Aug-2026; Books Closure; 19-Oct-2026; Payment date; 31-Oct-2026' };
m = mergeListActions([], days(['2026-12-28', eabl, acts[5]], ['2026-12-29', eabl, acts[5]]));
assert.deepEqual(pick(m), [['XPRS', 'rights', '1:1', '2026-12-11', '2027-02-02'], ['EABL', 'Final', 8.7, '2026-10-19', '2026-10-31']]);
// payment approved later: the dates fill in, the marks go
const kcb = parseAction('KCB Group', 'Announced a Final Dividend of Kes.3.00 on 11-Mar-2026; Books Closure; 02-Apr-2026; Payment date; Subject to approval');
const k2 = { s: 'KCB', text: 'announced an Final Dividend of Kes.3.00 on 11-Mar-2026; Books Closure; 02-Apr-2026; Payment date; 22-May-2026' };
m = mergeListActions(kcb, days(['2026-04-01', k2], ['2026-04-02', k2])); assert.equal(m.length, 1); assert.equal(m[0].pay, '2026-05-22'); assert.equal(m[0].payTba, undefined);
// "subject to approval" on the list never wipes a date we have
const k3 = { s: 'KCB', text: k2.text.replace('22-May-2026', 'SUBJECT TO APPROVAL') }; m = mergeListActions(m, days(['2026-04-01', k3], ['2026-04-02', k3])); assert.equal(m[0].pay, '2026-05-22');
// the list counts BK Group's interim in its final dividend: the company's notice (41.84) stays, and no second one appears
const bk = parseAction('BK Group', 'announced a Final Dividend of RwF 41.84 on 30-Mar-2026; Books Closure; 15-May-2026; Payment Date 19-June-2026');
const b2 = { s: 'BKG', text: 'announced a Final Dividend of RWF 53.04 on 30-Mar-2026; Books Closure; 15-May-2026; Payment date;19-Jun-2026' };
assert.deepEqual(pick(mergeListActions(bk, days(['2026-04-01', b2], ['2026-04-02', b2]))), [['BKG', 'Final', 41.84, '2026-05-15', '2026-06-19']]);
// a wrong year in the announcement (ABSA's interim of 2026, printed 2025) neither doubles the entry nor changes its date
const ab = parseAction('ABSA Bank Kenya', 'Announced an Interim Dividend of Kes.0.50 on 18-Aug-2026; Books Closure 18-Sep-2026; Payment 15-Oct-2026'); const a2 = { s: 'ABSA', text: 'announced an Interim Dividend of Kes.0.50 on 18-Aug-2025; Books Closure; 18-Sep-2026; Payment date; 15-Oct-2026' };
assert.deepEqual(mergeListActions(ab, days(['2026-09-01', a2], ['2026-09-02', a2])), ab); assert.equal(mergeListActions([], days(['2026-09-01', a2], ['2026-09-02', a2]))[0].announced, '2026-08-18');
// the NSE printed Portland's dividend of 2024 under KenGen's ISIN: name and ISIN must agree
const wrongIsin = { s: 'KEGN', n: 'E.A.Portland Plc', text: 'announced a First & Final Dividend of Kes.1.00 on 28-Nov-2024; Books Closure; 31-Dec-2024; Payment date; 28-Feb-2025' };
for (const n of [wrongIsin.n, '£4 Portiands Pic']) assert.deepEqual(mergeListActions([], days(['2024-12-01', { ...wrongIsin, n }], ['2024-12-02', { ...wrongIsin, n }])), []);
assert.equal(mergeListActions([], days(['2024-12-01', { ...wrongIsin, n: 'KenGen Co. Ple Ord. 2.50' }], ['2024-12-02', { ...wrongIsin, n: 'KenGen Pic' }])).length, 1);
// last year's equal dividend is another one
const tp = (y, d) => ({ s: 'TPSE', text: `announced a Final Dividend of Kes.0.35 on ${d}-${y}; Books Closure; 26-Jun-${y}; Payment date; 30-Jul-${y}` });
m = mergeListActions(parseAction('TPS Eastern', tp(2025, '14-May').text), days(['2026-06-01', tp(2026, '30-Apr')], ['2026-06-02', tp(2026, '30-Apr')]));
assert.deepEqual(m.map((a) => a.books), ['2026-06-26', '2025-06-26']);

// the hand-checked corrections of 2025 and 2026, on the real calendar
const b = await buildDisclosures({ offline: true, now: Date.parse('2026-12-29T18:00:00Z') }); const R = b.actions.rows;
const has = (s, amt, books, pay, k = 'dividend') => { const x = R.filter((a) => a.s === s && a.k === k && (a.amt ?? a.ratio) === amt && a.books === books && a.pay === pay); assert.equal(x.length, 1, `${s} ${amt} ${books} ${pay}: ${x.length}`); assert.ok(!x[0].booksTba && !x[0].payTba, s); };
has('EABL', 8.7, '2026-10-19', '2026-10-31'); has('TPSE', 0.35, '2026-06-26', '2026-07-30'); has('TPSE', 0.35, '2025-06-26', '2025-07-30'); has('XPRS', '1:1', '2026-12-11', '2027-02-02', 'rights');
has('BOC', 6.15, '2025-05-31', '2025-07-21'); has('UMME', 222, '2025-07-14', '2025-07-31'); has('SLAM', '125:36', '2025-04-22', '2025-06-03', 'rights');
has('CTUM', 0.42, '2026-11-18', '2026-12-18'); has('CTUM', 0.36, '2026-11-18', '2026-12-18'); has('LBTY', 1, '2025-06-14', '2025-08-24'); has('LBTY', 0.6, '2025-06-14', '2025-08-24');
has('KNRE', 0.15, '2025-06-20', '2025-08-01'); has('KNRE', 0.15, '2026-06-19', '2026-07-31'); has('KCB', 3, '2026-04-02', '2026-05-22'); has('KCB', 3, '2026-09-02', '2026-11-10');
has('SBIC', 18.9, '2025-05-16', '2025-06-05'); has('SBIC', 18.55, '2026-05-15', '2026-06-04'); has('CGEN', 3.12, '2026-06-24', '2026-06-30'); has('BKG', 41.84, '2026-05-15', '2026-06-19');
assert.equal(R.find((a) => a.s === 'UMME' && a.amt === 222).cur, 'UGX');
assert.equal(R.length, 230 + 6 + 7, 'thirteen entries added, none doubled'); assert.deepEqual(applyFixes(R), R);
assert.ok(R.every((a, i) => !i || (R[i - 1].books || R[i - 1].announced || R[i - 1].pay || '') >= (a.books || a.announced || a.pay || '')), 'newest first');
// 2022 to 2024, checked on 30 Dec 2026 against the companies' own results: the total for a year is the sum of its dividends
const paid = (sym, from, to) => +R.filter((a) => a.s === sym && a.k === 'dividend' && (a.books || a.pay) >= from && (a.books || a.pay) <= to).reduce((n, a) => n + a.amt, 0).toFixed(3);
assert.equal(paid('SCBK', '2022-06-01', '2023-05-31'), 22); assert.equal(paid('NCBA', '2022-06-01', '2023-05-31'), 4.25); assert.equal(paid('ABSA', '2022-06-01', '2023-05-31'), 1.35);
assert.equal(paid('JUB', '2023-07-01', '2024-06-30'), 14.3); assert.equal(paid('JUB', '2024-07-01', '2025-06-30'), 13.5); assert.equal(paid('SASN', '2022-04-01', '2022-12-31'), 1);
assert.equal(paid('CTUM', '2023-04-01', '2024-03-31'), 0.6);
assert.equal(paid('IMH', '2024-03-01', '2024-06-30'), 2.55, "the NSE's page gives last year's 2.25"); assert.equal(paid('BAT', '2023-07-01', '2024-06-30'), 50, "the NSE's page gives the year's total as the final");
const imh = R.find((a) => a.s === 'IMH' && a.amt === 2.55); assert.equal(applyFixes([...R, { ...imh, amt: 2.25 }]).length, R.length, 'the wrong entry read again does not come back');
console.log('list actions test passed');
