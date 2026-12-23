// Corporate calendar and document library: parsing of the NSE's own wording, quirks included
import assert from 'node:assert/strict';
import { actionCards, buildDisclosures, companyOf, dateIn, expectedResults, mergeActions, mergeDocs, parseAction, parseDoc } from '../scripts/disclosures.mjs';

const one = (n, t) => { const r = parseAction(n, t); assert.equal(r.length, 1, t); return r[0]; };
const pick = (a, ...k) => Object.fromEntries(k.map((x) => [x, a[x]]));

// companies, under old and new names; brokers and look-alikes are nobody
for (const [t, s] of [['KCB Group Plc', 'KCB'], ['kenya-commercial-bank-limited—agm', 'KCB'], ['I&amp;M Group Plc', 'IMH'], ['im-holdings-plc–x', 'IMH'], ['Barclays Bank of Kenya Ltd', 'ABSA'], ['Absa NewGold ETF', 'GLD'], ['B.A.T', 'BAT'], ['Bamburi Cement', 'BAMB'], ['E.A Portland Cement', 'PORT'], ['Housing Finance', 'HFCB'], ['Pan Africa Insurance', 'SLAM'], ['Equity Investment Bank', null], ['NCBA Investment Bank Ltd', null], ['Standard Investment Bank', null], ['Absa Securities Limited', null], ['Tender for cleaning', null]]) assert.equal(companyOf(t), s, t);

// dates as the NSE writes them
for (const [t, d] of [['15-Dec-2026', '2026-12-15'], ['31-July-2026', '2026-07-31'], ['29-10-2026', '2026-10-29'], ['30th June 2026', '2026-06-30'], ['21-May 2025', '2025-05-21'], ['31-Feb-2026', null], ['SUBJECT TO APPROVAL', null]]) assert.equal(dateIn(t), d, t);

// corporate actions
assert.deepEqual(pick(one('I&M Group', 'Announced an Interim Dividend of Kes.1.75 on 24-Nov-2026; Books Closure 15-Dec-2026; Payment 14-Jan-2027'), 's', 'k', 'type', 'amt', 'cur', 'announced', 'books', 'pay'), { s: 'IMH', k: 'dividend', type: 'Interim', amt: 1.75, cur: 'KES', announced: '2026-11-24', books: '2026-12-15', pay: '2027-01-14' });
const tba = one('Kenya Pipeline', 'Announced a Final Dividend of Kes. 0.32 on 14-Oct-2026; Books Closure 30-Nov-2026; Payment Date; SUBJECT APPROVAL');
assert.equal(tba.amt, 0.32); assert.equal(tba.pay, null); assert.equal(tba.payTba, 1);
const typo = one('Kakuzi', 'ISIN KE0000000281; announced a First & Final Dividend of Kes.16.00 on 24-Mar-2026; Books Closure; 29-May-2026; Payment Date 15-Jun-2025');
assert.equal(typo.pay, '2026-06-15'); assert.deepEqual(typo.fixed, ['pay']);
const two = parseAction('Centum', 'Announced a Final Dividend of Kes. 0.42 alongside a special dividend of Kes.0.36 per share on 31-July-2026; Books Closure 21-Oct-2026; Payment 18-Dec-2026');
assert.deepEqual(two.map((a) => [a.type, a.amt]), [['Final', 0.42], ['Special', 0.36]]);
assert.deepEqual(pick(one('Kapchorua Tea', 'Announced a Bonus Issue of 1:1 on 20-Jun-2025; Books Closure 13-Oct-2025; Crediting 03-Nov-2025'), 'k', 'ratio', 'books', 'pay'), { k: 'bonus', ratio: '1:1', books: '2025-10-13', pay: '2025-11-03' });
assert.deepEqual(actionCards('<div><h3>B.O.C &amp; Co</h3>\n<p>Announced <b>x</b></p></div>'), [['B.O.C & Co', 'Announced x']]);
// the same dividend twice: the entry with the dates wins, once
const merged = mergeActions([...parseAction('KCB Group', 'Announced a Final Dividend of Kes.1.50 on 13-Mar-2025; Books Closure; 03-Apr-2025; Payment Date SUBJECT TO APPROVAL'), ...parseAction('KCB Group', 'Announced a Final Dividend of Kes.1.50 on 13-Mar-2025; Books Closure 03-Apr-2025; Payment 23-May-2025')]);
assert.equal(merged.length, 1); assert.equal(merged[0].pay, '2025-05-23'); assert.equal(merged[0].payTba, undefined);

// documents
const doc = (title, date = '2026-11-20T10:00:00') => parseDoc({ title, date, url: 'https://www.nse.co.ke/wp-content/uploads/x.pdf' });
assert.deepEqual(doc('KCB Group Plc – Unaudited Financial Statements for the Period Ended 30 September 2026'), { s: 'KCB', k: 'q3', name: 'Nine-month results, nine months to 30 September 2026', end: '2026-09-30', y: 2026, d: '2026-11-20', u: 'x.pdf' });
assert.equal(doc('KCB Group Plc &#8211; Audited Financial Statements &amp; Other Disclosures for the Period Ended 31-Dec-2024').k, 'fy');
assert.equal(doc('The Kenya Power & Lighting Company Plc – Unaudited Trading Results for the 6 months ended 31-12-2024').k, 'h1');
const old = doc('kcb-group-plc–financial-results-for-the-half-year-ended-june-30-2017', '2021-11-20'); assert.equal(old.end, '2017-06-30'); assert.equal(old.d, undefined);
assert.equal(doc('longhorn-publishers-ltd–results-from-voting-at-the-annual-general-meeting-2017', '2021-11-20').k, 'ag');
assert.equal(doc('kcb-group-plc—public-announcement', '2021-11-20'), null); // no way to tell when
assert.equal(doc('KCB-IB FINANCIALS DEC 2024'), null);
assert.equal(doc('Safaricom Plc – Request for Proposal'), null);
assert.equal(mergeDocs([doc('KCB Group Plc – Audited Results for the Year ended 31-Dec-2025', '2026-03-12'), doc('KCB Group Plc – Audited Results of the Group for the Year ended 31-Dec-2025', '2026-03-13')]).length, 1);

// results still to come: a year after last year's, gone once posted
const E = (list, day) => expectedResults(list, day).rows.map((r) => [r.k, r.end, r.d]);
const fy = { s: 'KCB', k: 'fy', end: '2025-12-31', d: '2026-03-12' };
assert.deepEqual(E([fy], '2026-12-23'), [['fy', '2026-12-31', '2027-03-12']]);
assert.deepEqual(E([fy, { ...fy, end: '2026-12-31', d: '2027-03-10' }], '2027-03-11'), []);

// a build without the network serves the stored set
const b = await buildDisclosures({ offline: true, now: Date.parse('2026-12-23T12:00:00Z') });
assert.ok(b.actions.rows.length > 200 && b.documents.rows.length > 2500);
assert.ok(b.actions.rows.every((a) => a.s && (a.amt > 0 || /^\d+:\d+$/.test(a.ratio)) && (!a.books || !a.pay || a.pay >= a.books)), 'payments never come before the books close');
console.log(`disclosures test passed: ${b.actions.rows.length} actions, ${b.documents.rows.length} documents, ${b.actions.expected.rows.length} results expected`);
