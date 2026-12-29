// Stored records survive a failed read, rows are matched by name, false chart points and non-news stay out.
import assert from 'node:assert/strict';
import '../site/assets/js/nse-days.js';
import { readStored } from '../scripts/stored.mjs';
import { cleanBreadth, isBreadthPoint } from '../scripts/breadth.mjs';
import { updateOfficial, listUrl } from '../scripts/pricelist.mjs';
import { buildNews, loadSiteFeed } from '../scripts/news.mjs';
import { feedText, sheetHistory } from '../scripts/fetch-data.mjs';

// ---- the record of official closes
const rec = { schema: 1, days: { '2026-12-28': { rows: {} } } }; const wait = async () => {};
{ let n = 0; const got = await readStored({ get: async () => { if (++n < 3) throw new Error('This operation was aborted'); return rec; }, siteUp: async () => true, wait }); assert.equal(got, rec); assert.equal(n, 3); }
await assert.rejects(readStored({ get: async () => { throw new Error('HTTP 503 for x'); }, siteUp: async () => true, wait }), /official\.json/);   // stop the build, the live site stays as it is
await assert.rejects(readStored({ get: async () => { throw new Error('HTTP 404 for x'); }, siteUp: async () => true, wait }), /official\.json/);   // the site is there, so the record should be too
assert.equal(await readStored({ get: async () => { throw new Error('HTTP 404 for x'); }, siteUp: async () => false, wait }), null);                  // the very first build
await assert.rejects(readStored({ get: async () => { throw new Error('HTTP 503 for x'); }, siteUp: async () => false, wait }), /official\.json/);
await assert.rejects(readStored({ get: async () => ({ days: null }), siteUp: async () => true, wait }), /official\.json/);

// ---- 60-day lines: Google drops the row of a share with no price in the whole range
{
  const cell = (v) => (v === null ? null : { v }); const colA = ['Closing price', 'KCB', 'NEWX', 'SCOM', ''];
  const grid = { KCB: [50, 51], NEWX: [null, null], SCOM: [28, 29] };
  const gviz = async (sheet, range, tq) => {
    if (range === 'A1:ZZZ1') return [[{ v: 'Closing price' }, null, null, { v: '2026-12-28' }, { v: '2026-12-29' }]];
    const rows = Object.entries(grid).filter(([, r]) => tq || r.some((x) => x !== null));
    return tq ? rows.map(([s, r]) => [cell(s), ...r.map(cell)]) : rows.map(([, r]) => r.map(cell));
  };
  const h = await sheetHistory(60, { gviz, readColA: async () => colA });
  assert.deepEqual(h.series.SCOM, [28, 29]); assert.deepEqual(h.series.KCB, [50, 51]); assert.deepEqual(h.series.NEWX, [null, null]);
  // the query fails: a plain read with a missing row is refused, a complete one is used
  const plain = (g) => async (s, r, tq) => { if (tq) throw new Error('PARSE_ERROR'); return g(s, r); };
  await assert.rejects(sheetHistory(60, { gviz: plain(gviz), readColA: async () => colA }), /2 of 3 rows/);
  grid.NEWX = [7, 8]; assert.deepEqual((await sheetHistory(60, { gviz: plain(gviz), readColA: async () => colA })).series.SCOM, [28, 29]);
}

// ---- the day's breadth line
assert.ok(isBreadthPoint({ t: '2026-12-28 09:05:44 EAT' }, '2026-12-28')); assert.ok(!isBreadthPoint({ t: '2026-12-24 15:20:44 EAT' }, '2026-12-28')); assert.ok(!isBreadthPoint({ t: '-' }, '2026-12-28')); assert.ok(!isBreadthPoint({ t: '2026-12-28' }, '2026-12-28')); assert.ok(!isBreadthPoint({ t: null }, '2026-12-28'));
{ const p = (t) => ({ t, ew: 1 });
  const x = cleanBreadth({ day: '2026-12-29', points: [p('-')], last: { day: '2026-12-28', points: [p('2026-12-24 15:20:44 EAT'), p('2026-12-28 09:05:44 EAT'), p('2026-12-28 09:55:44 EAT'), p('-')] } });
  assert.equal(x.points.length, 0); assert.deepEqual(x.last.points.map((q) => q.t.slice(0, 16)), ['2026-12-28 09:05', '2026-12-28 09:55']);
  assert.equal(cleanBreadth(null), null); assert.equal(cleanBreadth({ day: '2026-12-29', points: [], last: { day: '2026-12-28', points: [p('-')] } }).last, null); }

// ---- an unreadable price list does not hold up newer ones, and is tried again after them
{
  const days = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24']; const tried = []; const quiet = { log() {}, warn() {} };
  const getPdf = async (u) => { tried.push(days.find((d) => listUrl(d) === u)); if (tried.at(-1) <= '2026-12-22') throw new Error('bad scan'); return null; };
  const store = await updateOfficial({ store: null, days, getPdf, max: 2, ...quiet }); assert.deepEqual(tried, ['2026-12-21', '2026-12-22']);
  tried.length = 0; await updateOfficial({ store, days, getPdf, max: 2, ...quiet }); assert.deepEqual(tried, ['2026-12-23', '2026-12-24', '2026-12-21', '2026-12-22']);
  // a list that is downloaded but not readable counts as one try, not two
  tried.length = 0; await updateOfficial({ store: null, days, max: 2, ...quiet, getPdf: async (u) => { tried.push(days.find((d) => listUrl(d) === u)); return { pdf: Buffer.from('x') }; }, read: async () => { throw new Error('unreadable'); } });
  assert.deepEqual(tried, ['2026-12-21', '2026-12-22']);
}

// ---- headlines
{
  const now = Date.parse('2026-12-29T20:00:00Z'), H = 36e5; const api = await loadSiteFeed(); const cats = {};
  api.SITEFEED.FEEDS.forEach((f) => { cats[f.url] = f.cat; });
  const item = (t, h, i) => `<item><title>${t}</title><link>https://example.com/${i}</link><pubDate>${new Date(now - h * H).toUTCString()}</pubDate><description>x</description></item>`;
  const getter = async (u) => { if (!cats[u]) return ''; if (/kenyanwallstreet/.test(u)) return ['All Articles', 'Market Maker: Meaning and Example, TKWS Financial Dictionary', 'Safaricom leads the NSE higher'].map((t, i) => item(t, i === 1 ? 24 * 21 : 5 + i, `k${i}`)).join(''); if (/oilprice/.test(u)) return item('Oil edges up', 1, 'o') + item('Old oil story', 24 * 9, 'o2'); return ''; };
  const n = await buildNews({ getter, api, now });
  assert.deepEqual(n.items.map((x) => x.title), ['Safaricom leads the NSE higher', 'Oil edges up']);   // Kenya first, then the rest by time
}

// ---- the public snapshot does not carry the script's own messages
assert.equal(feedText('LOGIN LOCKED - fix password, then NSE Live > Set credentials'), 'Paused'); assert.equal(feedText('FEED ERROR 3x - session refused'), 'Paused'); assert.equal(feedText('PASSWORD EXPIRED'), 'Paused'); assert.equal(feedText('OK'), 'OK'); assert.equal(feedText(null), null);
console.log('records: all checks passed');
