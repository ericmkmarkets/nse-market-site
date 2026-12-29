// Offline test: runs scripts/fetch-data.mjs main() against a simulated sheet
// that mimics gviz behaviour (ranges, headers=0, minority-type cells -> null).
import assert from 'node:assert/strict';
const N = (v, f) => ({ v, f: f ?? String(v) });
const S = (v) => ({ v, f: null });
const D = (y, m, d) => ({ v: `Date(${y},${m - 1},${d})`, f: `${d}-${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][m - 1]}-${String(y).slice(2)}` });
const B = (v) => ({ v, f: v ? 'TRUE' : 'FALSE' });

const tick = [['ABSA', 30, '▼ (Ksh 0.15)', 30.15, '▼ (0.50)%'], ['AMAC', 300, '▼ (Ksh 4.00)', 304, '▼ (1.32)%'], ['BAT', 480, '▼ (Ksh 4.25)', 484.25, '▼ (0.88)%'], ['SCOM', 32.5, '▼ (Ksh 0.15)', 32.65, '▼ (0.46)%'], ['WSAB', 15.15, '▲ Ksh 1.35', 13.8, '▲ 9.78%'], ['KCB', 70.25, '▲ Ksh 0.50', 69.75, '▲ 0.72%'], ['EQTY', 66, '- Ksh 0.00', 66, '0.00%'], ['HFCB', 12.2, '▼ (Ksh 0.80)', 13, '▼ (6.15)%'], ['UMME', 6.5, '▲ Ksh 0.34', 6.16, '▲ 5.52%'], ['KPLC', 20.7, '▲ Ksh 0.45', 20.25, '▲ 2.22%']];
const sheets = {
  Dashboard: [
    [S('NSE LIVE DASHBOARD')], [], [S('Date / time'), S('2026-12-17 11:41:55 EAT')], [S('Day status'), S('MARKET OPEN NOW')], [S('Reason'), S('Trading day')],
    [S('Session phase'), S('Regular Trading (09:31-15:00)')], [S('Today is a holiday? (tick = market closed)'), B(false)], [S('Last live pull'), S('2026-12-17 11:40:45 EAT')],
    [S('Feed status'), S('OK')], [S('Last archived day'), S('2026-12-16 (recorded)')], [S('Password age / expiry'), S('Age 37 days')], [S('NSE 20 vs today\'s open (halt at -5%)')],
    [S('Send market statistics PDF now'), B(false), S('Tick to generate')], [S('CBK macro snapshot')], [S('Indicator'), S('Value'), S('As of')],
    [S('USD/KES'), N(130.41), S('12-17-2026')], [S('GBP/KES'), N(166.52), S('12-17-2026')], [S('EUR/KES'), N(139.59), S('12-17-2026')],
    [S('Central Bank Rate (%)'), N(8.75), S('12/08/2026')], [S('91-Day T-Bill (%)'), N(8.749), S('December 2026')], [S('Inflation Rate (%)'), N(7.63), S('November 2026')],
  ],
  Raw_Tables: [[S('RAW TABLES from AIB DigiTrader - cleaned and sorted - 2026-12-17 11:40:45 EAT')], [], [S('Ticker Prices (11 rows)')], [S('Symbol')],
    ...tick.map(([a, b, c, d, e]) => [S(a), N(b), S(c), N(d), S(e)]), [S('UMME'), N(4.1), S('▼ (Ksh 0.06)'), N(4.16), S('▼ (1.44)%')] /* a rights issue under the ticker of its share */, [], [S('Live Trades (30 rows)')], [S('Symbol'), S('Security Name')],
    ...Array.from({ length: 30 }, (_, i) => [S(['DTK', 'BKG', 'SCOM'][i % 3]), S('SOME COMPANY LTD'), N(183), N(45), S('-'), S('Regular'), S('2026-12-17 12:31:32')])],
  Sectors: [[], [S('Symbol'), S('Sector'), S('Verified?')], ...[['ABSA', 'Banking'], ['AMAC', 'Manufacturing & Allied'], ['BAT', 'Manufacturing & Allied'], ['SCOM', 'Telecommunication'], ['KCB', 'Banking'], ['EQTY', 'Banking'], ['HFCB', 'Banking'], ['UMME', 'Energy & Petroleum'], ['KPLC', 'Energy & Petroleum']].map(([a, b]) => [S(a), S(b), S('No')])],
  Ref_Fundamentals: [[S('Symbol'), S('RIC'), S('P/E'), S('P/B'), S('Dividend yield %'), S('Market cap KES'), S('EPS'), S('As-of')],
    [S('ABSA'), S('ABSA.NR'), N(7.7162), N(1.6), N(7.55), N(164575540800, 'Ksh164,575,540,800.00'), N(4.22), S('2026-12-14')],
    [S('SCOM'), S('SCOM.NR'), N(14.2), N(4.1), N(3.7), N(1302000000000, 'Ksh1,302,000,000,000.00'), N(2.3), S('2026-12-14')],
    [S('KCB'), S('KCB.NR'), N(3.9), N(0.8), N(4.3), N(225000000000, 'Ksh225,000,000,000.00'), N(18), S('2026-12-14')],
    [S('EQTY'), S('EQTY.NR'), N(4.5), N(0.9), N(6.1), N(249000000000, 'Ksh249,000,000,000.00'), N(14.6), S('2026-12-14')],
    [S('ALP'), S('ALP.NR'), null, null, null, null, null, S('2026-12-14')]],
  Ref_Indices: [[], [S('Index'), S('RIC'), S('Level'), S('Change %'), S('Close date')],
    [S('NASI'), S('.NASI'), N(234.52), N(0.32), { v: 'Date(2026,11,11,0,0,0)', f: '2026-12-11 0:00' }],
    [S('NSE 20'), S('.NSE20'), N(4097.26, '4,097.26'), N(0.74), { v: 'Date(2026,11,11,0,0,0)', f: '2026-12-11 0:00' }]],
  Hist_Price: [[], [S('Closing price (VWAP) / index level'), null, null, D(2026, 12, 11), D(2026, 12, 14), D(2026, 12, 15), D(2026, 12, 16)],
    [S('ABSA'), N(30), S('▲ 0.33%'), N(30), N(31), N(30.5), N(30)], [S('NEWL'), N(9), S(''), null, null, null, N(9)], [S('SCOM'), N(32.6), S('▲'), N(31.9), N(32.2), N(32.4), N(32.65)], [S('KCB'), N(70), S('▲'), N(68), N(69), N(69.5), N(69.75)], [S('NASI'), N(234), S(''), N(233.1), N(234.52), N(235.2), N(236)]],
  Hist_Volume: [[S('Volume traded'), S('Latest historical value'), S('Change vs latest history'), D(2026, 12, 11), D(2026, 12, 14), D(2026, 12, 15), D(2026, 12, 16)],
    [S('SCOM'), N(900), null, N(1000), N(2000), N(3000), N(4000)], [S('ABSA'), N(5), null, N(10), N(20), N(30), N(40)]],
  Hist_ChangePct: [[S('Change % vs previous close'), S('Latest historical value'), S('Change vs latest history'), D(2026, 12, 11), D(2026, 12, 14), D(2026, 12, 15), D(2026, 12, 16)],
    [S('ABSA'), N(0), null, N(0.01), N(0.0333), N(-0.0161), N(-0.0164)], [S('SCOM'), N(0), null, N(0.002), N(0.0094), N(0.0062), N(0.0077)]],
  // price history for the overview popup: long tab, one row per day and one column per index, one row per rate
  Mkt_History: [[S('Date'), S('Asset Class'), S('Symbol'), S('Name'), S('Close'), S('Currency'), S('Source')],
    ...[['2010-01-04', 'BTC', 1], ['2026-12-15', 'BTC', 97100], ['2026-12-16', 'BTC', 98000], ['2026-12-16', 'BZ=F', 9999]].map(([a, b, c]) => [S(a), S('x'), S(b), S(b), N(c), S('USD'), S('x')])],
  Hist_NSE_Index: [[S('Date'), S('NASI'), S('NSE 20')], [S('2026-12-14'), N(233), N(4080)], [S('2026-12-15'), N(231.57), null]],
  Hist_Macro: [[S('Macro indicator'), S('Latest historical value'), S('Change vs latest history'), D(2010, 1, 4), D(2026, 12, 16), D(2026, 12, 17)],
    [S('USD/KES'), N(130.41), S('x'), N(75.9), N(130.34), N(130.41)], [S('KESONIA (%)'), N(8.75), S('-'), null, null, N(8.75)]],
  CBK_FX: [[S('Date'), S('Code'), S('Currency'), S('Rate'), S('Previous'), S('Change %')], [S('2026-12-18'), S('USD'), S('US Dollar'), N(130.49), N(130.41), N(0.0613)], [S('2026-12-18'), S('GBP'), S('Sterling Pound'), N(166.13), N(166.52), N(-0.2342)]],
  Mkt_Crypto: [[S('Rank'), S('Name'), S('Symbol'), S('Price (USD)'), S('Change % 24h'), S('7D %'), S('Market Cap (USD)'), S('Price (KES)'), S('Market Time (EAT)'), S('Status'), S('Source'), S('Spark 7D')],
    [N(1), S('Bitcoin'), S('BTC'), N(98250.5), N(1.8), N(-2.1), N(1.94e12), N(12812000), S('2026-12-17 11:30'), S('OK'), S('CoinGecko'), S('95000,96000,97100,98250.5')],
    [N(2), S('Ethereum'), S('ETH'), N(3720.1), N(-0.6), N(3.3), N(4.48e11), N(485000), S('2026-12-17 11:30'), S('OK'), S('CoinGecko'), S('3600,3650,3700,3720.1')]],
};
function colIdx(L) { let n = 0; for (const ch of L) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; }
function gvizResponse(sheet, range, tq) {
  let g = sheets[sheet] || sheets.Dashboard; // gviz falls back to first tab
  let r0 = 0, r1 = 2000, c0 = 0, c1 = 25;
  if (range) { const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(range); c0 = colIdx(m[1]); r0 = +m[2] - 1; c1 = colIdx(m[3]); r1 = +m[4] - 1; }
  const maxRow = Math.min(r1, g.length - 1);
  const grid = []; for (let r = r0; r <= maxRow; r++) { const row = []; for (let c = c0; c <= c1; c++) row.push(g[r]?.[c] ?? null); grid.push(row); }
  // simulate gviz type inference: per column keep only the majority type
  const ncol = grid[0]?.length || 0;
  for (let c = 0; c < ncol; c++) {
    const cnt = {}; grid.forEach((row) => { const x = row[c]; if (x && x.v !== null) { const t = typeof x.v === 'string' && x.v.startsWith('Date(') ? 'date' : typeof x.v; cnt[t] = (cnt[t] || 0) + 1; } });
    const maj = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0]?.[0];
    grid.forEach((row) => { const x = row[c]; if (x && x.v !== null) { const t = typeof x.v === 'string' && x.v.startsWith('Date(') ? 'date' : typeof x.v; if (t !== maj) row[c] = null; } });
  }
  if (tq && / where C='/.test(tq)) { const want = /where C='([^']+)'/.exec(tq)[1]; return wrap(g.filter((row) => row[2]?.v === want).map((row) => [row[0], row[4]])); }
  if (tq) { // otherwise only "select A,D,E" is used
    const m = /^select\s+(.+)$/i.exec(tq); const ids = m[1].split(',').map((x) => x.trim());
    const bad = ids.find((x) => /^(BY|AS|OR|AND|ASC|NOT|MAX|MIN|AVG|SUM|NOW|DAY)$/.test(x)); // real gviz: PARSE_ERROR on unquoted keywords
    if (bad) return wrap(null, `Invalid query: PARSE_ERROR: Encountered " "${bad}"`);
    const pick = ids.map((x) => colIdx(x.replace(/`/g, '')) - c0);
    for (let i = 0; i < grid.length; i++) grid[i] = pick.map((c) => grid[i][c] ?? null);
    return wrap(grid.filter((row) => row.some((x) => x))); // empty rows dropped anywhere in the range
  }
  while (grid.length && grid[grid.length - 1].every((x) => !x)) grid.pop(); // gviz trims trailing empty rows
  while (grid.length && grid[0].every((x) => !x)) grid.shift(); // ...and leading ones (seen on Raw_Tables)
  if (sheet.startsWith('Hist_') || sheet === 'Raw_Tables') return wrap(grid.filter((row) => row.some((x) => x))); // seen live: interior empty rows dropped too
  return wrap(grid);
}
function wrap(grid, err) {
  if (err) return `/*O_o*/\ngoogle.visualization.Query.setResponse(${JSON.stringify({ version: '0.6', status: 'error', errors: [{ reason: 'invalid_query', message: err, detailed_message: err }] })});`;
  const body = { version: '0.6', status: 'ok', table: { cols: [], rows: grid.map((row) => ({ c: row.map((x) => (x ? { v: x.v, f: x.f ?? undefined } : null)) })) } };
  return `/*O_o*/\ngoogle.visualization.Query.setResponse(${JSON.stringify(body)});`;
}
const yahoo = (p, prev) => JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: p, chartPreviousClose: prev * 0.98, currency: 'USD', regularMarketTime: 1797500000 }, timestamp: [1797240800, 1797327200, 1797413600, 1797500000], indicators: { quote: [{ close: [prev * 0.97, prev * 0.99, prev, p] }] } }] } });
const NSE_HOME = `<div><h4>Market Statistics Summary</h4><p>Statistics As of 16-DEC-26</p><div><h6>NSE ALL SHARE INDEX</h6><p>230.88<span>-0.69</span></p></div><div><h6>NSE 20 SHARE INDEX</h6><p>4,065.82<span>-12.63</span></p></div><div><h6>NSE 25 SHARE INDEX</h6><p>6,544.36<span>-25.42</span></p></div></div>`;
// CBK statistics API (POST admin-ajax.php, action=statistics_datatable, post_id per table)
const CBK = {
  16267: [['21/12/2026', '2,643', '364', '8.9987'], ['21/12/2026', '2,687', '182', '8.8048'], ['21/12/2026', '2,713', '91', '8.7493'], ['14/12/2026', '2,642', '364', '8.9871'], ['14/12/2026', '2,686', '182', '8.8082'], ['14/12/2026', '2,712', '91', '8.7490']],
  15318: [['06/04/2026', 'FXD1/2018/025', 'KE5000008549', '25', '13,219.3', '25/05/2043', '13.4', '12.9872'], ['16/02/2026', 'FXD3/2019/015', 'KE6000001328', '15', '54,294.1', '10/07/2034', '12.34', '12.1835']],
  15360: [['08/12/2026', '8.75'], ['07/10/2026', '9.00']],
  15329: [['2026', 'November', '5.93', '7.63'], ['2026', 'October', '5.67', '7.32']],
  16369: [['2026', 'October', '6.94', '3.25', '14.37', '13.01'], ['2026', 'September', '6.94', '3.53', '14.4', '13.00']],
  15312: [['2026', 'October', '195,573.99', '85,113.19', '149,777.36', '430,464.55']],
  38909: [['2026', 'Q2', '2,998,244.00', '5.10'], ['2026', 'Q1', '2,987,852.00', '5.30']],
  15357: [['2026', 'September', '374,419.46', '10,710.16', '385,129.61', '109,993.90', '60,508.35', '170,502.25', '-214,627.36']],
};
const cbkApi = (p) => (p.get('action') === 'statistics_datatable' && CBK[p.get('post_id')] ? JSON.stringify({ draw: 1, recordsTotal: CBK[p.get('post_id')].length, data: CBK[p.get('post_id')] }) : '0');
const CBK_HOME_UNUSED = `<table><tr><td>Central Bank Rate (CBR)</td><td>8.75 %</td><td>08 Dec 2026</td></tr><tr><td>KESONIA</td><td>8.7500 %</td><td>16 Dec 2026</td></tr><tr><td>91-Day T-Bill</td><td>8.7490 %</td><td>14 Dec 2026</td></tr><tr><td>Inflation</td><td>7.63 %</td><td>Nov 2026</td></tr></table>`;
let rssN = 0;
const rss = (feed) => {
  const gn = /news\.google/.test(feed);
  const items = Array.from({ length: 5 }, (_, i) => {
    const n = rssN++;
    return `<item><title><![CDATA[Story ${n} from ${feed}${gn ? ' - Business Daily' : ''}]]></title><link>${gn ? `https://news.google.com/rss/articles/x${n}` : `https://example.com/a${n}`}</link><pubDate>${new Date(Date.now() - 36e5 - n * 60e3).toUTCString()}</pubDate>${gn ? '<source url="https://www.businessdailyafrica.com">Business Daily</source>' : ''}${!gn && i % 2 ? `<media:content url="https://img.example.com/${n}.jpg" medium="image"/>` : ''}<description>&lt;p&gt;Summary ${n} &amp;amp; more&lt;/p&gt;</description></item>`;
  }).join('');
  return `<?xml version="1.0"?><rss><channel><title>x</title>${items}</channel></rss>`;
};
globalThis.fetch = async (url, opts = {}) => {
  const u = new URL(String(url));
  let body; let status = 200;
  if (u.hostname === 'docs.google.com') body = gvizResponse(u.searchParams.get('sheet'), u.searchParams.get('range'), u.searchParams.get('tq'));
  else if (u.hostname === 'www.nse.co.ke') body = NSE_HOME;
  else if (u.hostname === 'centralbank.go.ke' && u.pathname.endsWith('admin-ajax.php')) body = cbkApi(new URLSearchParams(opts.body || ''));
  else if (u.hostname.includes('yahoo') && u.pathname.includes('/spark')) {
    const syms = u.searchParams.get('symbols').split(',').filter((x) => x !== '^FTMC'); // one symbol missing -> chart fallback
    body = JSON.stringify({ spark: { result: syms.map((sym) => ({ symbol: sym, response: [{ meta: { regularMarketPrice: 101, currency: 'USD', regularMarketTime: 1797500000 }, timestamp: [1, 2, 3], indicators: { quote: [{ close: [99, 100, 101] }] } }] })) } });
  }
  else if (/news\.google\.com|capitalfm|yahoo\.com\/news|cnbc|oilprice|cointelegraph/.test(String(url))) body = rss(u.hostname + u.pathname);
  else if (u.hostname === 'example.com') body = '<html><head><meta property="og:image" content="https://example.com/og.jpg"></head></html>';
  else if (u.hostname.includes('yahoo')) { const sym = decodeURIComponent(u.pathname.split('/').pop()); const base = { 'BZ=F': 74.2, 'GC=F': 2650, 'CL=F': 70.1, '^GSPC': 6050, 'EURUSD=X': 1.05 }[sym] || 100; body = yahoo(base, base * 0.99); }
  else if (u.hostname.includes('coingecko')) body = '[]';
  else { status = 404; body = 'nf'; }
  return { ok: status === 200, status, text: async () => body, json: async () => JSON.parse(body) };
};
process.env.SHEET_ID = 'TESTSHEET'; process.env.PRICELIST = 'off'; // no price list download in the offline test
 process.env.HISTORY_CHUNK = '2'; // several chunks, so a row empty in one chunk is exercised
process.env.OUT = process.argv[2] || '/tmp/nmp-test.json';
process.env.CONFIG_OUT = process.env.OUT.replace(/[^/]+$/, 'mock-config.js');
const mod = await import('../scripts/fetch-data.mjs');
await mod.main();
const { readFileSync } = await import('node:fs');
const d = JSON.parse(readFileSync(process.env.OUT, 'utf8'));
assert.equal(d.status.lastPull, '2026-12-17 11:40:45 EAT');
assert.equal(d.sections.equities.rows.length, 10); assert.equal(d.sections.equities.rows.find((r) => r.s === 'UMME').p, 6.5);
assert.deepEqual(mod.sharesOnly([{ s: 'A', p: 5.7, pc: 5.76 }, { s: 'A', p: 7.56, pc: 7.22 }, { s: 'B', p: 1, pc: null }]).map((r) => r.p), [7.56, 1]); // in either order
const absa = d.sections.equities.rows.find((r) => r.s === 'ABSA');
assert.deepEqual([absa.p, absa.pc, absa.pct, absa.sec, absa.mc], [30, 30.15, -0.5, 'Banking', 164575540800]);
assert.deepEqual(absa.h, [30, 31, 30.5, 30.15]); // 16 Dec: last trade 30 replaced by the official close (today's previous close)
assert.equal(d.sections.equities.rows.find((r) => r.s === 'WSAB').pct, 9.78);
assert.equal(d.sections.indices.rows[1].level, 4065.82); // nse.co.ke 16 Dec beats Refinitiv 11 Dec (4097.26)
assert.equal(d.sections.macro.rows.find((r) => r.name === 'USD/KES').value, 130.41);
assert.equal(d.sections.crypto.quotes[0].price, 98250.5);
assert.equal(d.sections.crypto.quotes[0].spark.length, 4);
assert.ok(!d.sections.global.tables, 'global comes from fallback when tabs are missing');
assert.equal(d.intraday.points.length, 0); // the feed's time is of 17 December, not of today
// indices: nse.co.ke (16 Dec) is newer than Refinitiv (11 Dec)
const nasi = d.sections.indices.rows[0];
assert.deepEqual([nasi.name, nasi.level, nasi.asOf, nasi.src], ['NASI', 230.88, '2026-12-16', 'nse.co.ke']);
assert.equal(+(nasi.pct).toFixed(3), -0.298); // -0.69 / (230.88 + 0.69)
assert.equal(d.sections.indices.rows.length, 3);
// macro dates come out unambiguous: sheet "12/08/2026" (US) = 8 Dec 2026
const cbr = d.sections.macro.rows.find((r) => /central bank rate/i.test(r.name));
assert.deepEqual([cbr.value, cbr.asOf], [8.75, '2026-12-08']);
assert.equal(d.sections.macro.rows.find((r) => r.name === 'USD/KES').asOf, '2026-12-17');
// CBK statistics API -> indicators + fixed income
const ind = Object.fromEntries(d.sections.macro.indicators.map((x) => [x.key, x]));
assert.deepEqual([ind.cbr.value, ind.cbr.asOf, ind.cbr.chg], [8.75, '2026-12-08', -0.25]);
assert.deepEqual([ind.inflation.value, ind.inflation.asOf, ind.inflation.prev], [7.63, '2026-11', 7.32]);
assert.deepEqual([ind.gdp.value, ind.gdp.asOf], [5.1, '2026-Q2']);
assert.deepEqual([ind.remittances.value, ind.remittances.unit], [430.5, 'USD m']);
assert.equal(ind.tradeBalance.value, -214.6);
const fi = d.sections.fixedIncome;
assert.deepEqual(fi.tbills.latest.map((t) => [t.tenor, t.rate, t.chgBp, t.date]), [[91, 8.7493, 0, '2026-12-21'], [182, 8.8048, 0, '2026-12-21'], [364, 8.9987, 1, '2026-12-21']]);
assert.deepEqual(fi.tbills.history.dates, ['2026-12-14', '2026-12-21']);
// bond auctions: the lists are not mocked, so this is the committed set (parsers: auctions-test.mjs)
assert.ok(fi.auctions.some((a) => a.id === 'primary:FXD1/2020/015:2026-12' && a.acceptedM === 45644.19)); assert.equal(fi.auctionsUpdatedAt, null);
assert.ok(fi.bonds.latestAuction >= '2026-12-14'); assert.ok(fi.bonds.curve.length > 10);
assert.ok(JSON.parse(readFileSync(process.env.OUT.replace(/[^/]+$/, 'bond-docs.json'), 'utf8')).docs.length > 90);
assert.ok(!d.sections.equities.rows.some((r) => r.s === 'Symbol'));
assert.deepEqual([d.sections.macro.cbkFx.asOf, d.sections.macro.cbkFx.rows.length, d.sections.macro.cbkFx.rows[1].pct], ['2026-12-18', 2, -0.2342]);
assert.equal(d.sections.macro.rows.find((r) => r.name === 'USD/KES').pct, 0.0613);
assert.equal(d.sections.macro.rows.find((r) => /inflation/i.test(r.name)).asOf, '2026-11');
// world map data: spark batch + chart fallback for the missing symbol
const us = d.sections.world.countries.find((c) => c.id === 'US');
assert.equal(us.stocks.length, 8); assert.equal(us.stocks[0].price, 101);
assert.ok(d.sections.world.countries.find((c) => c.id === 'GB').indices.find((x) => x.symbol === '^FTMC').price > 0);
// news + config
const news = JSON.parse(readFileSync(process.env.OUT.replace(/[^/]+$/, 'news.json'), 'utf8'));
assert.ok(news.items.length >= 18 && news.items.length <= 20, `news count ${news.items.length}`);
assert.ok(news.items.every((x) => x.title && /^https:/.test(x.link)));
const gnItem = news.items.find((x) => /news\.google/.test(x.link));
assert.equal(gnItem.source, 'Business Daily'); assert.ok(!/Business Daily$/.test(gnItem.title));
assert.ok(news.items.filter((x) => !/news\.google/.test(x.link)).every((x) => x.image), 'direct links get media or og:image');
assert.ok(readFileSync(process.env.CONFIG_OUT, 'utf8').includes('"feedUrl":""'));
// historical prices files (site/data/history)
const hdir = process.env.OUT.replace(/[^/]+$/, 'history/');
const hidx = JSON.parse(readFileSync(hdir + 'index.json', 'utf8'));
assert.deepEqual([hidx.first, hidx.last, hidx.days], ['2026-12-11', '2026-12-16', 4]);
assert.deepEqual(hidx.symbols.map((x) => x.s), ['ABSA', 'KCB', 'NASI', 'NEWL', 'SCOM']);
assert.equal(hidx.schema, 2);
assert.deepEqual(JSON.parse(readFileSync(hdir + 'NEWL.json', 'utf8')).c, [9]);
assert.ok(hidx.sectors.includes('Banking') && hidx.sectors.includes('Index'));
const hs = JSON.parse(readFileSync(hdir + 'SCOM.json', 'utf8'));
assert.deepEqual(hs.d, ['2026-12-11', '2026-12-14', '2026-12-15', '2026-12-16']);
assert.deepEqual(hs.c, [31.9, 32.2, 32.4, 32.65]);
assert.deepEqual(hs.v, [1000, 2000, 3000, 4000]);
assert.deepEqual(hs.p, [0.2, 0.94, 0.62, 0.7716]);
assert.equal(hs.sec, 'Telecommunication');
const hk = JSON.parse(readFileSync(hdir + 'KCB.json', 'utf8'));
assert.deepEqual(hk.v, [null, null, null, null]); assert.equal(hk.p[0], null); assert.equal(hk.p[1], +((69 / 68 - 1) * 100).toFixed(4));
assert.deepEqual(d.historyIndex, { first: '2026-12-11', last: '2026-12-16', symbols: 5 });
// per-table "updated at" times (ISO UTC; sheet text is EAT)
assert.deepEqual(d.sections.equities.rows.map((r) => r.s), tick.map((t) => t[0])); // every ticker, the last one too: gviz drops the blank row under the title
assert.equal(d.sections.equities.updatedAt, '2026-12-17T08:40:45.000Z'); // DigiTrader pull 11:40:45 EAT
for (const k of ['indices', 'macro', 'fixedIncome', 'crypto', 'global', 'commodities', 'fx', 'world']) assert.ok(!isNaN(Date.parse(d.sections[k].updatedAt)), `${k}.updatedAt`);
assert.equal(mod.toIso('2026-12-20 20:57'), '2026-12-20T17:57:00.000Z');
assert.equal(mod.toIso('2026-12-18 15:20:44 EAT'), '2026-12-18T12:20:44.000Z');
assert.equal(mod.toIso('12/20/2026 20:57:09'), '2026-12-20T17:57:09.000Z');
assert.equal(mod.toIso('2026-12-18'), null);
assert.equal(mod.tableUpdated(['Name', 'Last Updated (EAT)'], [['A', '2026-12-20 11:27'], ['B', '2026-12-20 20:57']]), '2026-12-20T17:57:00.000Z');
assert.equal(mod.tableUpdated(['Market', 'Updated EAT'], [['US', '2026-12-20 20:59']]), '2026-12-20T17:59:00.000Z');
// overview history (site/data/assets): sheet first, then Yahoo / CBK, wrong instruments refused
const A = await import('../scripts/assets.mjs');
const asset = (id) => JSON.parse(readFileSync(process.env.OUT.replace(/[^/]+$/, 'assets/') + A.fileOf(id), 'utf8'));
assert.deepEqual([asset('crypto:BTC').d, asset('crypto:BTC').c], [['2010-01-04', '2026-12-15', '2026-12-16'], [1, 97100, 98000]]);
assert.equal(asset('q:BZ=F').c.at(-1), 74.2); // the sheet's 9999 is overwritten by the source that matches the quoted price
assert.deepEqual([asset('index:NASI').d, asset('index:NASI').c], [['2026-12-14', '2026-12-15', '2026-12-16'], [233, 231.57, 230.88]]);
assert.deepEqual([asset('fx:USD').d[0], asset('fx:USD').c.at(-1), asset('fx:USD').d.at(-1)], ['2010-01-04', 130.49, '2026-12-18']);
assert.deepEqual(asset('cbk:kesonia').c, [8.75]);
assert.deepEqual(asset('cbk:tbill364').c, [8.9871, 8.9987]);
assert.equal(asset('cbk:gdp').d[0], '2026-Q1');
assert.deepEqual(['USD/KES', 'JPY(100)/KES', 'KES/UGX', 'Inflation Rate (%)'].map(A.fxCode), ['USD', 'JPY', 'UGX', '']);
assert.deepEqual(A.crossKes({ a: 130 }, { a: 155 }, 83.9), { a: 83.87097 }); // yen is quoted per 100
assert.deepEqual(A.crossKes({ a: 130 }, { a: 3700 }, 28.4), { a: 28.46154 }); // Uganda shillings per KES
assert.equal(A.crossKes({ a: 130 }, { a: 155 }, 50), null);
assert.ok(d.assetsIndex.series > 100);
console.log('mock test passed');
