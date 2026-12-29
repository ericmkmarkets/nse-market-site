/**
 * GlobalMarkets.gs  (2026-12-20)  -  cloud feed for the Global_* tabs, no laptop needed.
 *
 * Replaces nse_global_bridge.py (Refinitiv on Eric's PC). Runs on a 15-minute time trigger
 * inside Google's cloud and writes ONLY: Global_Countries, Global_Exchanges, Global_Indices,
 * Global_Index_History (+ a hidden helper tab Global_GF with GOOGLEFINANCE formulas).
 *
 * Sources (free):
 *   1. Yahoo Finance chart API (query1.finance.yahoo.com/v8/finance/chart) - price, day range,
 *      52-week range, daily history. Indices are near real-time to ~15 min depending on exchange.
 *   2. GOOGLEFINANCE (via Global_GF formulas) - backup when Yahoo fails or has no symbol
 *      (Google says quotes may be delayed up to 20 minutes).
 *   3. Global_Index_History itself - the history already in the tab (13 months from Refinitiv)
 *      is kept and extended daily, so returns work even where Yahoo has no history.
 *
 * Setup: run installGlobalMarkets() once from the editor (authorise when Google asks).
 * Test:  run testGlobalMarkets() - builds everything and logs it, writes nothing.
 * Does not take the script lock (Code.gs tick uses it) and never touches other tabs.
 */

var GM_TABS = ['Global_Countries', 'Global_Exchanges', 'Global_Indices', 'Global_Index_History'];
var GM_HELPER = 'Global_GF';
var GM_HIST_DAYS = 400;

var GM_SOURCES = 'Market cap by market: Bloomberg via Visual Capitalist, Apr 2026. By exchange: WFE via EBC, Sep 2026. ' +
  'Rounded, USD trillions; the two bases differ, so do not add exchange figures to compare with market figures.';

// rank, market, region, jurisdiction, ccy, yahoo FX, google FX, mcap, tz, benchmark
var GM_MARKETS = [
  [1, 'United States', 'Americas', 'Sovereign country', 'USD', '', '', 75.04, 'US', 'S&P 500'],
  [2, 'China (Mainland)', 'Greater China', "People's Republic of China, mainland market (A-shares)", 'CNY', 'CNY=X', 'CURRENCY:USDCNY', 14.84, 8, 'CSI 300'],
  [3, 'Japan', 'Asia-Pacific', 'Sovereign country', 'JPY', 'JPY=X', 'CURRENCY:USDJPY', 8.19, 9, 'Nikkei 225'],
  [4, 'Hong Kong', 'Greater China', 'Special Administrative Region of the PRC; separate market, currency and regulator', 'HKD', 'HKD=X', 'CURRENCY:USDHKD', 7.41, 8, 'Hang Seng Index'],
  [5, 'India', 'South Asia', 'Sovereign country', 'INR', 'INR=X', 'CURRENCY:USDINR', 4.97, 5.5, 'Nifty 50'],
  [7, 'Taiwan', 'Greater China', 'Separate market and currency; classified separately by WFE and MSCI (added for the Greater China view, ranked 7th by size)', 'TWD', 'TWD=X', 'CURRENCY:USDTWD', 4.48, 8, 'TAIEX']
];

var GM_US = [[930, 1600]], GM_CN = [[930, 1130], [1300, 1500]], GM_JP = [[900, 1130], [1230, 1530]],
    GM_HK = [[930, 1200], [1300, 1600]], GM_IN = [[915, 1530]], GM_TW = [[900, 1330]];

// market, exchange, MIC, operator, role, sessions, main index, WFE mcap
var GM_EXCHANGES = [
  ['United States', 'Nasdaq Stock Market', 'XNAS', 'Nasdaq Inc.', 'Primary listing & trading', GM_US, 'Nasdaq Composite', 45.12],
  ['United States', 'New York Stock Exchange', 'XNYS', 'ICE (NYSE Group)', 'Primary listing & trading', GM_US, 'NYSE Composite', 33.59],
  ['United States', 'NYSE American', 'XASE', 'ICE (NYSE Group)', 'Listing (small/mid caps) & trading', GM_US, '', ''],
  ['United States', 'NYSE Arca', 'ARCX', 'ICE (NYSE Group)', 'Listing (mainly ETFs) & trading', GM_US, '', ''],
  ['United States', 'Cboe BZX Exchange', 'BATS', 'Cboe Global Markets', 'Listing (mainly ETFs) & trading; Cboe also runs BYX, EDGA, EDGX', GM_US, 'Cboe Volatility Index (VIX)', ''],
  ['United States', 'Investors Exchange (IEX)', 'IEXG', 'IEX Group', 'Trading venue', GM_US, '', ''],
  ['United States', 'Texas Stock Exchange (TXSE)', '', 'TXSE Group', 'Listing & trading (trading launched Jul 2026)', GM_US, '', ''],
  ['China (Mainland)', 'Shanghai Stock Exchange', 'XSHG', 'CSRC-supervised', 'Primary listing (Main Board, STAR Market)', GM_CN, 'SSE Composite', 10.17],
  ['China (Mainland)', 'Shenzhen Stock Exchange', 'XSHE', 'CSRC-supervised', 'Primary listing (Main Board, ChiNext)', GM_CN, 'SZSE Component', 7.14],
  ['China (Mainland)', 'Beijing Stock Exchange', 'BJSE', 'CSRC-supervised', 'Listing for innovative SMEs', GM_CN, 'BSE 50 (Beijing)', ''],
  ['Japan', 'Tokyo Stock Exchange', 'XTKS', 'Japan Exchange Group (JPX)', 'Primary listing & trading (Prime, Standard, Growth)', GM_JP, 'TOPIX', 8.87],
  ['Japan', 'Osaka Exchange', 'XOSE', 'Japan Exchange Group (JPX)', 'Derivatives (Nikkei 225 futures/options)', null, '', ''],
  ['Japan', 'Nagoya Stock Exchange', 'XNGO', 'Nagoya Stock Exchange', 'Regional listing', null, '', ''],
  ['Japan', 'Fukuoka Stock Exchange', 'XFKA', 'Fukuoka Stock Exchange', 'Regional listing', null, '', ''],
  ['Japan', 'Sapporo Securities Exchange', 'XSAP', 'Sapporo Securities Exchange', 'Regional listing', null, '', ''],
  ['Hong Kong', 'Hong Kong Stock Exchange (Main Board, GEM)', 'XHKG', 'HKEX', 'Primary listing & trading; Stock Connect link to Shanghai/Shenzhen', GM_HK, 'Hang Seng Index', 5.80],
  ['India', 'National Stock Exchange of India', 'XNSE', 'NSE India', 'Primary listing & trading', GM_IN, 'Nifty 50', ''],
  ['India', 'BSE (Bombay Stock Exchange)', 'XBOM', 'BSE Ltd', 'Primary listing & trading', GM_IN, 'BSE Sensex', 4.91],
  ['India', 'Metropolitan Stock Exchange of India', '', 'MSE', 'Recognised exchange, small volumes', GM_IN, '', ''],
  ['India', 'India INX (GIFT City IFSC)', '', 'BSE group', 'International exchange in GIFT City IFSC', null, '', ''],
  ['India', 'NSE International Exchange (GIFT City IFSC)', '', 'NSE group', 'International exchange in GIFT City IFSC', null, '', ''],
  ['Taiwan', 'Taiwan Stock Exchange', 'XTAI', 'TWSE', 'Primary listing & trading', GM_TW, 'TAIEX', 4.92],
  ['Taiwan', 'Taipei Exchange (TPEx)', 'ROCO', 'TPEx', 'OTC / emerging-company listing', GM_TW, 'TPEx Index', '']
];

// market, exchange, index, Yahoo symbol, Google Finance candidates, sessions
var GM_INDICES = [
  ['United States', 'NYSE & Nasdaq', 'S&P 500', '^GSPC', ['INDEXSP:.INX'], GM_US],
  ['United States', 'NYSE & Nasdaq', 'Dow Jones Industrial Average', '^DJI', ['INDEXDJX:.DJI'], GM_US],
  ['United States', 'Nasdaq', 'Nasdaq Composite', '^IXIC', ['INDEXNASDAQ:.IXIC'], GM_US],
  ['United States', 'Nasdaq', 'Nasdaq-100', '^NDX', ['INDEXNASDAQ:NDX'], GM_US],
  ['United States', 'NYSE', 'NYSE Composite', '^NYA', ['INDEXNYSEGIS:NYA'], GM_US],
  ['United States', 'NYSE & Nasdaq', 'Russell 2000', '^RUT', ['INDEXRUSSELL:RUT'], GM_US],
  ['United States', 'Cboe', 'Cboe Volatility Index (VIX)', '^VIX', ['INDEXCBOE:VIX'], GM_US],
  ['China (Mainland)', 'SSE & SZSE', 'CSI 300', '000300.SS', ['SHA:000300'], GM_CN],
  ['China (Mainland)', 'SSE', 'SSE Composite', '000001.SS', ['SHA:000001'], GM_CN],
  ['China (Mainland)', 'SSE', 'SSE STAR 50', '000688.SS', ['SHA:000688'], GM_CN],
  ['China (Mainland)', 'SZSE', 'SZSE Component', '399001.SZ', ['SHE:399001'], GM_CN],
  ['China (Mainland)', 'SZSE', 'ChiNext Index', '399006.SZ', ['SHE:399006'], GM_CN],
  ['China (Mainland)', 'BSE (Beijing)', 'BSE 50 (Beijing)', '', ['BJS:899050', 'SHA:899050'], GM_CN],
  ['Japan', 'TSE (JPX)', 'Nikkei 225', '^N225', ['INDEXNIKKEI:NI225'], GM_JP],
  ['Japan', 'TSE (JPX)', 'TOPIX', '', ['INDEXTOPIX:TOPX', 'TYO:TOPX'], GM_JP],
  ['Hong Kong', 'HKEX', 'Hang Seng Index', '^HSI', ['INDEXHANGSENG:HSI'], GM_HK],
  ['Hong Kong', 'HKEX', 'Hang Seng China Enterprises', '^HSCE', ['INDEXHANGSENG:HSCEI'], GM_HK],
  ['Hong Kong', 'HKEX', 'Hang Seng TECH', 'HSTECH.HK', ['INDEXHANGSENG:HSTECH'], GM_HK],
  ['India', 'NSE', 'Nifty 50', '^NSEI', ['INDEXNSE:NIFTY_50'], GM_IN],
  ['India', 'BSE', 'BSE Sensex', '^BSESN', ['INDEXBOM:SENSEX'], GM_IN],
  ['India', 'NSE', 'Nifty Bank', '^NSEBANK', ['INDEXNSE:NIFTY_BANK', 'NSE:NIFTY_BANK'], GM_IN],
  ['Taiwan', 'TWSE', 'TAIEX', '^TWII', ['TPE:TAIEX', 'INDEXTWSE:TAIEX'], GM_TW],
  ['Taiwan', 'TPEx', 'TPEx Index', '', ['TPE:TWOII', 'INDEXTPEX:TWOII'], GM_TW]
];

var GM_COUNTRY_HEADERS = ['Rank', 'Market', 'Region group', 'Jurisdiction / categorisation', 'Market cap USD tn',
  'Exchanges', 'Benchmark', 'Benchmark level', 'Benchmark change %', 'Benchmark YTD %',
  'Currency', 'Local per USD', 'KES per local unit', 'Updated EAT', 'Source'];
var GM_EXCH_HEADERS = ['Region group', 'Market', 'Exchange', 'MIC', 'Operator / group', 'Role',
  'Local hours', 'Hours EAT', 'Status now', 'Main index', 'Exchange mkt cap USD tn', 'Source'];
var GM_INDEX_HEADERS = ['Region group', 'Market', 'Exchange', 'Index', 'RIC', 'Currency', 'Last', 'Change',
  'Change %', 'Open', 'High', 'Low', 'Prev close', '52W high', '52W low',
  '1W %', '1M %', 'YTD %', '1Y %', 'Market status', 'Price date', 'Updated EAT', 'Note'];

// ------------------------------------------------------------------ entry points
function installGlobalMarkets() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'globalMarketsTick') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('globalMarketsTick').timeBased().everyMinutes(15).create();
  gmEnsureHelper_(SpreadsheetApp.getActiveSpreadsheet());
  globalMarketsTick(true);
}

function testGlobalMarkets() {
  var tabs = gmBuild_(SpreadsheetApp.getActiveSpreadsheet());
  Object.keys(tabs).forEach(function (n) {
    var t = tabs[n];
    console.log(n + ' (' + t.rows.length + ' rows)\n' + [t.headers].concat(t.rows.slice(0, 25)).map(function (r) { return r.join(' | '); }).join('\n'));
  });
}

/** Trigger: every 15 min; when no tracked market is open it refreshes at most hourly (saves quota). */
function globalMarketsTick(force) {
  var props = PropertiesService.getScriptProperties();
  var now = new Date();
  var anyOpen = GM_MARKETS.some(function (m) {
    var sess = m[8] === 'US' ? GM_US : GM_INDICES.filter(function (i) { return i[0] === m[1]; })[0][5];
    return /Open|Lunch/.test(gmStatus_(sess, m[8], now));
  });
  var last = Number(props.getProperty('GM_LAST_RUN') || 0);
  if (force !== true && !anyOpen && now.getTime() - last < 55 * 60 * 1000) return;
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var tabs = gmBuild_(ss);
  GM_TABS.forEach(function (n) {
    var t = tabs[n];
    if (!t || !t.rows.length) return;
    try { refBridgeWriteTab_(ss, n, t.headers, t.rows); }        // RefBridge.gs: plain values, no number formats
    catch (e) { console.warn('GlobalMarkets: ' + n + ' write failed: ' + e); }
  });
  props.setProperty('GM_LAST_RUN', String(now.getTime()));
}

// ------------------------------------------------------------------ time helpers
function gmUsOffset_(d) {
  var y = d.getUTCFullYear();
  var mar = new Date(Date.UTC(y, 2, 8)); mar.setUTCDate(8 + (7 - mar.getUTCDay()) % 7);
  var nov = new Date(Date.UTC(y, 10, 1)); nov.setUTCDate(1 + (7 - nov.getUTCDay()) % 7);
  var t = d.getTime();
  return (t >= mar.getTime() + 7 * 3600e3 && t < nov.getTime() + 6 * 3600e3) ? -4 : -5;
}
function gmTz_(tz, d) { return tz === 'US' ? gmUsOffset_(d) : tz; }
function gmLocal_(tz, d) { return new Date(d.getTime() + gmTz_(tz, d) * 3600e3); }  // read with getUTC*
function gmHm_(x) { return ('0' + Math.floor(x / 100)).slice(-2) + ':' + ('0' + x % 100).slice(-2); }
function gmFmtSessions_(s) { return s.map(function (p) { return gmHm_(p[0]) + '-' + gmHm_(p[1]); }).join(' & '); }
function gmSessionsEat_(s, tz, d) {
  var shift = Math.round((3 - gmTz_(tz, d)) * 60);
  function mv(x) { var m = ((Math.floor(x / 100) * 60 + x % 100 + shift) % 1440 + 1440) % 1440; return gmHm_(Math.floor(m / 60) * 100 + m % 60); }
  return s.map(function (p) { return mv(p[0]) + '-' + mv(p[1]); }).join(' & ');
}
function gmStatus_(s, tz, d) {
  if (!s) return '';
  var loc = gmLocal_(tz, d), wd = loc.getUTCDay();
  if (wd === 0 || wd === 6) return 'Closed (weekend)';
  var hm = loc.getUTCHours() * 100 + loc.getUTCMinutes();
  for (var i = 0; i < s.length; i++) if (hm >= s[i][0] && hm < s[i][1]) return 'Open';
  if (hm < s[0][0]) return 'Not yet open';
  if (s.length > 1 && hm >= s[0][1] && hm < s[1][0]) return 'Lunch break';
  return 'Closed';
}
function gmIso_(d) { return Utilities.formatDate(d, 'UTC', 'yyyy-MM-dd'); }
function gmNum_(v) { var n = Number(v); return (v === '' || v === null || v === undefined || isNaN(n)) ? null : n; }
function gmR_(v, nd) { if (v === null || v === undefined || v === '') return ''; var p = Math.pow(10, nd === undefined ? 2 : nd); return Math.round(v * p) / p; }
function gmPct_(a, b) { return (a !== null && b) ? Math.round((a / b - 1) * 10000) / 100 : ''; }

// ------------------------------------------------------------------ sources
function gmYahoo_(symbols) {
  var reqs = symbols.map(function (s) {
    return { url: 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(s) + '?range=1y&interval=1d',
             muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } };
  });
  var out = {};
  var resps = [];
  try { resps = UrlFetchApp.fetchAll(reqs); } catch (e) { console.warn('Yahoo fetchAll failed: ' + e); }
  resps.forEach(function (r, i) {
    try {
      if (r.getResponseCode() !== 200) return;
      var res = JSON.parse(r.getContentText()).chart.result[0];
      var m = res.meta, q = (res.indicators.quote || [{}])[0], ts = res.timestamp || [], off = (m.gmtoffset || 0) * 1000;
      var hist = {};
      ts.forEach(function (t, k) { var c = q.close && q.close[k]; if (c !== null && c !== undefined) hist[gmIso_(new Date(t * 1000 + off))] = c; });
      var opens = (q.open || []).filter(function (x) { return x !== null; });
      out[symbols[i]] = {
        last: gmNum_(m.regularMarketPrice), high: gmNum_(m.regularMarketDayHigh), low: gmNum_(m.regularMarketDayLow),
        open: opens.length ? opens[opens.length - 1] : null, hi52: gmNum_(m.fiftyTwoWeekHigh), lo52: gmNum_(m.fiftyTwoWeekLow),
        date: m.regularMarketTime ? gmIso_(new Date(m.regularMarketTime * 1000 + off)) : '', hist: hist
      };
    } catch (e) { /* symbol unusable this run */ }
  });
  return out;
}

/** Hidden helper tab with GOOGLEFINANCE formulas: one row per candidate ticker. */
function gmEnsureHelper_(ss) {
  var cands = [];
  GM_INDICES.forEach(function (i) { i[4].forEach(function (c) { cands.push(c); }); });
  GM_MARKETS.forEach(function (m) { if (m[6]) cands.push(m[6]); });
  cands.push('CURRENCY:USDKES');
  var attrs = ['price', 'change', 'changepct', 'priceopen', 'high', 'low', 'closeyest', 'high52', 'low52', 'tradetime'];
  var sh = ss.getSheetByName(GM_HELPER);
  if (sh && sh.getLastRow() === cands.length + 1 && sh.getRange(1, 1).getValue() === 'Ticker') return sh;
  if (!sh) sh = ss.insertSheet(GM_HELPER);
  sh.clear();
  var rows = [['Ticker'].concat(attrs)];
  cands.forEach(function (c, k) {
    var r = k + 2;
    rows.push([c].concat(attrs.map(function (a) { return '=IFERROR(GOOGLEFINANCE($A' + r + ',"' + a + '"),"")'; })));
  });
  sh.getRange(1, 1, rows.length, rows[0].length).setValues(rows);
  sh.hideSheet();
  return sh;
}

function gmGoogle_(ss) {
  var sh = gmEnsureHelper_(ss);
  var v = sh.getRange(2, 1, sh.getLastRow() - 1, 11).getValues();
  var out = {};
  v.forEach(function (r) {
    var t = r[10] instanceof Date ? gmIso_(r[10]) : '';
    out[r[0]] = { last: gmNum_(r[1]), chg: gmNum_(r[2]), chp: gmNum_(r[3]), open: gmNum_(r[4]), high: gmNum_(r[5]), low: gmNum_(r[6]),
                  prev: gmNum_(r[7]), hi52: gmNum_(r[8]), lo52: gmNum_(r[9]), date: t };
  });
  return out;
}

/** Existing Global_Index_History -> {index name: {yyyy-MM-dd: close}} */
function gmReadHistory_(ss) {
  var sh = ss.getSheetByName('Global_Index_History'), out = {};
  if (!sh || sh.getLastRow() < 2) return out;
  var v = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues();
  var h = v[0];
  for (var r = 1; r < v.length; r++) {
    var d = v[r][0];
    var iso = d instanceof Date ? Utilities.formatDate(d, ss.getSpreadsheetTimeZone(), 'yyyy-MM-dd') : String(d).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) continue;
    for (var c = 1; c < h.length; c++) {
      var n = gmNum_(v[r][c]);
      if (n !== null) { (out[h[c]] = out[h[c]] || {})[iso] = n; }
    }
  }
  return out;
}

/** TOPIX, TPEx, BSE 50: the last year of closes from the website's history files (it reads the exchanges' own feeds). */
function gmSiteHistory_(name, hist) {
  try {
    var r = UrlFetchApp.fetch('https://ericmkmarkets.github.io/nse-market-site/data/assets/q_' + name.replace(/[^A-Za-z0-9.-]/g, '_') + '.json', { muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) return;
    var h = JSON.parse(r.getContentText()), from = gmShift_(gmIso_(new Date()), -400);
    h.d.forEach(function (d, i) { if (d >= from && h.c[i] > 0) hist[d] = h.c[i]; });
  } catch (e) { console.warn('site history ' + name + ': ' + e); }
}

function gmCloseOnOrBefore_(hist, iso) {
  var best = null, bd = '';
  Object.keys(hist || {}).forEach(function (d) { if (d <= iso && d > bd) { bd = d; best = hist[d]; } });
  return best;
}
/** Last close of the old year; null (blank) until the new year has a price of its own. */
function gmYearRef_(hist, priceDay, today) { return String(priceDay).slice(0, 4) === today.slice(0, 4) ? gmCloseOnOrBefore_(hist, (Number(today.slice(0, 4)) - 1) + '-12-31') : null; }
function gmShift_(iso, days) { var d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + days); return gmIso_(d); }

// ------------------------------------------------------------------ build
function gmBuild_(ss) {
  var now = new Date();
  var stamp = "'" + Utilities.formatDate(now, 'Africa/Nairobi', 'yyyy-MM-dd HH:mm:ss'); // Updated EAT with seconds; leading ' keeps it as text so Sheets does not drop the seconds
  var ysyms = GM_INDICES.map(function (i) { return i[3]; }).filter(String)
    .concat(GM_MARKETS.map(function (m) { return m[5]; }).filter(String)).concat(['KES=X']);
  var Y = gmYahoo_(ysyms);
  var G = gmGoogle_(ss);
  var H = gmReadHistory_(ss);
  var mkt = {}; GM_MARKETS.forEach(function (m) { mkt[m[1]] = m; });

  var indexRows = [], bench = {};
  GM_INDICES.forEach(function (ix) {
    var m = mkt[ix[0]], name = ix[2], tz = m[8];
    var y = ix[3] ? Y[ix[3]] : null;
    var g = null, gt = '';
    for (var k = 0; k < ix[4].length; k++) { if (G[ix[4][k]] && G[ix[4][k]].last !== null) { g = G[ix[4][k]]; gt = ix[4][k]; break; } }
    var hist = H[name] || {};
    if (y) Object.keys(y.hist).forEach(function (d) { hist[d] = y.hist[d]; });   // Yahoo daily closes win
    var src = y && y.last !== null ? y : g;
    var note = y && y.last !== null ? 'Yahoo Finance' : (g ? 'Google Finance ' + gt + ' (may be delayed up to 20 min)' : '');
    var last = src ? src.last : null, pdate = src ? (src.date || '') : '';
    var locToday = gmIso_(gmLocal_(tz, now));
    if (!pdate) pdate = locToday;
    if (last === null) {                                             // no live source: last stored close
      gmSiteHistory_(name, hist);
      var ds = Object.keys(hist).sort();
      if (ds.length) { pdate = ds[ds.length - 1]; last = hist[pdate]; note = 'last stored close (no free live source found)'; }
      else note = 'no free source found';
    } else {
      hist[pdate] = last;                                            // today's (or latest) close/intraday level
    }
    H[name] = hist;
    var prev = gmCloseOnOrBefore_(hist, gmShift_(pdate, -1));
    if (prev === null && src === g && g) prev = g.prev;
    var chg = (last !== null && prev) ? last - prev : null;
    var cutoff = gmShift_(locToday, -365), hi = null, lo = null;
    Object.keys(hist).forEach(function (d) { if (d >= cutoff) { var c = hist[d]; hi = hi === null ? c : Math.max(hi, c); lo = lo === null ? c : Math.min(lo, c); } });
    var nh = Object.keys(hist).filter(function (d) { return d >= cutoff; }).length;
    var hi52 = nh >= 150 ? hi : ((src && src.hi52) || hi), lo52 = nh >= 150 ? lo : ((src && src.lo52) || lo);  // meta 52w is wrong where Yahoo lacks history
    var ref = src ? locToday : pdate;                                // a stored close counts back from its own day, not from today
    var w1 = gmCloseOnOrBefore_(hist, gmShift_(ref, -7)), m1 = gmCloseOnOrBefore_(hist, gmShift_(ref, -30));
    var y0 = gmYearRef_(hist, pdate, locToday), y1 = gmCloseOnOrBefore_(hist, cutoff);
    var chp = (last !== null && prev) ? gmPct_(last, prev) : '';
    indexRows.push([m[2], ix[0], ix[1], name, ix[3] || gt, m[4], gmR_(last), gmR_(chg), chp,
      gmR_(src ? src.open : null), gmR_(src ? src.high : null), gmR_(src ? src.low : null), gmR_(prev),
      gmR_(hi52), gmR_(lo52), gmPct_(last, w1), gmPct_(last, m1), gmPct_(last, y0), gmPct_(last, y1),
      gmStatus_(ix[5], tz, now), pdate, stamp, note]);
    if (name === m[9]) bench[ix[0]] = [gmR_(last), chp, gmPct_(last, y0)];
  });

  function fx(ysym, gsym) {
    var a = Y[ysym] && Y[ysym].last; if (a) return a;
    var b = G[gsym] && G[gsym].last; return b || null;
  }
  var kes = fx('KES=X', 'CURRENCY:USDKES');
  var countryRows = GM_MARKETS.map(function (m) {
    var perUsd = m[5] ? fx(m[5], m[6]) : 1;
    var exs = GM_EXCHANGES.filter(function (e) { return e[0] === m[1]; }).map(function (e) { return e[1]; });
    var b = bench[m[1]] || ['', '', ''];
    return [m[0], m[1], m[2], m[3], m[7], exs.length + ': ' + exs.join('; '), m[9], b[0], b[1], b[2], m[4],
            gmR_(perUsd, 4), (kes && perUsd) ? gmR_(kes / perUsd, 4) : '', stamp, GM_SOURCES];
  });

  var exchRows = GM_EXCHANGES.map(function (e) {
    var tz = mkt[e[0]][8];
    return [mkt[e[0]][2], e[0], e[1], e[2], e[3], e[4], e[5] ? gmFmtSessions_(e[5]) : '',
            e[5] ? gmSessionsEat_(e[5], tz, now) : '', gmStatus_(e[5], tz, now), e[6], e[7], e[7] ? 'WFE, Sep 2026' : ''];
  });

  var names = GM_INDICES.map(function (i) { return i[2]; });
  var dates = {};
  names.forEach(function (n) { Object.keys(H[n] || {}).forEach(function (d) { dates[d] = 1; }); });
  var minD = gmShift_(gmIso_(now), -GM_HIST_DAYS);
  var dl = Object.keys(dates).filter(function (d) { return d >= minD; }).sort().reverse();
  var histRows = dl.map(function (d) {
    return [d].concat(names.map(function (n) { var c = H[n] && H[n][d]; return (c === undefined || c === null) ? '' : gmR_(c); }));
  });

  return {
    Global_Countries: { headers: GM_COUNTRY_HEADERS, rows: countryRows },
    Global_Exchanges: { headers: GM_EXCH_HEADERS, rows: exchRows },
    Global_Indices: { headers: GM_INDEX_HEADERS, rows: indexRows },
    Global_Index_History: { headers: ['Date'].concat(names), rows: histRows }
  };
}
