/**
 * HistoryStore.gs: the long price history behind the website's data overview popup, for the "Live NSE Data v1" sheet.
 *
 * Adds three tabs (header in row 1, one row per day, oldest first, dates as text yyyy-MM-dd):
 *   Hist_World      Date | one column per Yahoo symbol   global indices, currency pairs, world stocks (10 years; stocks 5)
 *   Hist_CBK_FX     Date | one column per currency code  the CBK indicative rates in CBK_FX, one row a day from now on
 *   Hist_NSE_Index  Date | NASI | NSE 20 | ...           index closes from Ref_Indices and NSE_Indices, one row a day from now on
 * NSE stocks (Hist_Price) and commodities, crypto and USD/KES (Mkt_History) already have their own tabs and are not repeated.
 *
 * Needs the tabs CBK_FX (CbkFeeds.gs), Ref_Indices and NSE_Indices for the last two. No existing tab is changed.
 * Keep tab names and headers stable: scripts/assets.mjs in the website repository reads them by name.
 *
 * Setup (once): paste this file into Extensions > Apps Script as a new file "HistoryStore", save,
 * pick historyInstall in the toolbar and press Run (allow access when asked).
 * It fills the history now (a few minutes; it carries on by itself if one run is not enough) and then runs twice a day.
 */

var HST = {
  indices: (
    '^GSPC ^DJI ^IXIC ^NDX ^NYA ^RUT ^VIX 000300.SS 000001.SS 000688.SS 399001.SZ 399006.SZ ^N225 ^HSI ^HSCE HSTECH.HK ^NSEI ^BSESN ^NSEBANK ^TWII ^FTSE ' +
    '^FTMC ^GDAXI ^J203.JO '
  ).trim().split(' '),
  fx: (
    'KES=X EURUSD=X GBPUSD=X USDJPY=X GBP=X EUR=X ZAR=X AED=X CAD=X CHF=X JPY=X SEK=X NOK=X DKK=X INR=X HKD=X SGD=X SAR=X CNY=X AUD=X UGX=X TZS=X RWF=X ' +
    'BIF=X '
  ).trim().split(' '),
  stocks: (
    'AAPL MSFT NVDA AMZN GOOGL META TSLA JPM 600519.SS 601398.SS 601318.SS 600036.SS 300750.SZ 601857.SS 000858.SZ 002594.SZ 0700.HK 9988.HK 0939.HK ' +
    '1299.HK 0005.HK 3690.HK 0941.HK 1810.HK 7203.T 6758.T 8306.T 6861.T 9984.T 6501.T 9983.T 8035.T RELIANCE.NS HDFCBANK.NS TCS.NS BHARTIARTL.NS ' +
    'ICICIBANK.NS INFY.NS SBIN.NS HINDUNILVR.NS 2330.TW 2317.TW 2454.TW 2308.TW 2382.TW 2881.TW 2412.TW 2891.TW AZN.L SHEL.L HSBA.L ULVR.L RIO.L BP.L GSK.L ' +
    'REL.L SAP.DE SIE.DE ALV.DE DTE.DE MBG.DE AIR.DE BAS.DE MUV2.DE NPN.JO FSR.JO SBK.JO CFR.JO AGL.JO MTN.JO BTI.JO SOL.JO '
  ).trim().split(' '),
  world: 'Hist_World', cbk: 'Hist_CBK_FX', nse: 'Hist_NSE_Index',
  budgetMs: 210 * 1000,   // fetch for at most this long, then save and carry on in a new run
  tail: 45                // rows compared and rewritten by the daily run
};

function historyStore() {
  var ss = SpreadsheetApp.getActive(), log = [], again = false;
  [['Hist_CBK_FX', hstCbk_], ['Hist_NSE_Index', hstNse_], ['Hist_World', hstWorld_]].forEach(function (s) {
    try { var r = s[1](ss); if (r.more) again = true; log.push(s[0] + ' ' + r.text); }
    catch (e) { again = true; log.push(s[0] + ' FAILED: ' + e.message); }
  });
  var P = PropertiesService.getScriptProperties(), n = again ? Number(P.getProperty('HST_TRIES') || 0) + 1 : 0;
  P.setProperty('HST_TRIES', String(n));
  hstClearRetry_();
  if (n && n <= 8) ScriptApp.newTrigger('historyStoreRetry').timeBased().after((n <= 4 ? 2 : 30) * 60 * 1000).create();
  if (n > 8) P.setProperty('HST_TRIES', '0'); // leave it to the next daily run
  console.log(log.join(' | '));
  return log;
}
function historyStoreRetry() { return historyStore(); }

/** Run once: fill the history now and keep it going at about 06:00 and 18:00. Safe to run again. */
function historyInstall() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'historyStore') ScriptApp.deleteTrigger(t); });
  [6, 18].forEach(function (h) { ScriptApp.newTrigger('historyStore').timeBased().everyDays(1).atHour(h).inTimezone('Africa/Nairobi').create(); });
  PropertiesService.getScriptProperties().setProperty('HST_TRIES', '0');
  return historyStore();
}
function hstClearRetry_() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'historyStoreRetry') ScriptApp.deleteTrigger(t); });
}

// ---------- world prices ----------
function hstWorld_(ss) {
  var t0 = Date.now(), P = PropertiesService.getScriptProperties();
  var all = HST.indices.concat(HST.fx, HST.stocks), sh = ss.getSheetByName(HST.world);
  var head = sh && sh.getLastRow() > 1 ? hstText_(sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0]) : ['Date'];
  var last = head.length > 1 ? sh.getLastRow() : 1;
  var from = Math.max(2, last - HST.tail + 1);
  var tail = last > 1 ? hstRead_(sh, from, last, head.length) : [];
  var absent = hstProp_(P, 'HST_ABSENT'), seen = hstProp_(P, 'HST_SEEN'); // {symbol: time}: not on Yahoo; last saved
  var range = function (s) { return HST.stocks.indexOf(s) >= 0 ? '5y' : '10y'; };

  // 1. the full history of series that are not stored yet
  var fresh = all.filter(function (s) { return head.indexOf(s) < 0 && !(absent[s] > Date.now() - 7 * 864e5); });
  var full = hstFetch_(fresh, range, t0);
  // 2. the last month for the others; a price that no longer matches means a split, so refetch it all
  var have = all.filter(function (s) { return head.indexOf(s) > 0 && !(seen[s] > Date.now() - 3 * 3600e3); });
  var recent = hstFetch_(have, function () { return '1mo'; }, t0);
  var redo = have.filter(function (s) {
    var c = head.indexOf(s), g = recent.got[s]; if (!g) return false;
    var both = tail.slice(0, -1).filter(function (r) { return g[r[0]] > 0 && r[c] > 0; }); // the newest row may be a price taken during trading
    if (!both.length) return true;                                                          // a gap longer than a month
    var off = both.filter(function (r) { return Math.abs(g[r[0]] / r[c] - 1) > 0.03; }).length;
    return off > both.length / 2;
  });
  var again = hstFetch_(redo, range, t0);
  Object.keys(again.got).forEach(function (s) { full.got[s] = again.got[s]; });
  full.none = full.none.concat(again.none); full.left = full.left.concat(again.left);
  full.none.forEach(function (s) { absent[s] = Date.now(); });
  P.setProperty('HST_ABSENT', JSON.stringify(absent));

  var cols = head.concat(fresh.filter(function (s) { return full.got[s]; }));
  if (cols.length < 2) throw new Error('no prices received');
  var deep = Object.keys(full.got).length > 0 || P.getProperty('HST_FULL') === 'open'; // 'open': an earlier full write was cut short
  var rows = deep ? (last > 1 ? hstRead_(sh, 2, last, head.length) : []) : tail;
  var by = {}; rows.forEach(function (r) { by[r[0]] = r; });
  var floor = deep ? '' : (tail.length ? tail[0][0] : '');
  redo.forEach(function (s) { if (full.got[s]) { var c = cols.indexOf(s); rows.forEach(function (r) { r[c] = ''; }); } });
  [recent.got, full.got].forEach(function (got) {
    Object.keys(got).forEach(function (s) {
      if (got === recent.got && redo.indexOf(s) >= 0) return; // never mix two price scales
      var c = cols.indexOf(s), g = got[s];
      Object.keys(g).forEach(function (d) { if (d < floor) return; if (!by[d]) by[d] = [d]; by[d][c] = g[d]; });
    });
  });
  var out = Object.keys(by).sort().map(function (d) { var r = by[d]; for (var i = 0; i < cols.length; i++) if (r[i] === undefined || r[i] === null) r[i] = ''; return r; });
  if (deep) P.setProperty('HST_FULL', 'open');
  if (out.length) hstWrite_(ss, HST.world, cols, deep ? 2 : from, out);
  if (deep) P.deleteProperty('HST_FULL');
  Object.keys(full.got).concat(Object.keys(recent.got)).forEach(function (s) { if (full.left.indexOf(s) < 0) seen[s] = Date.now(); });
  P.setProperty('HST_SEEN', JSON.stringify(seen));
  var left = full.left.length + recent.left.length;
  return { more: left > 0, text: (cols.length - 1) + ' series, ' + (deep ? out.length : from - 2 + out.length) + ' days' + (left ? ', ' + left + ' still to fetch' : '') + (full.none.length ? ', not on Yahoo: ' + full.none.join(' ') : '') };
}

function hstProp_(P, k) { try { return JSON.parse(P.getProperty(k) || '{}'); } catch (e) { return {}; } }

/** Yahoo daily closes, 8 at a time. got: {symbol: {day: close}}, none: Yahoo has no such series, left: not reached or failed */
function hstFetch_(list, range, t0) {
  var got = {}, none = [], left = [];
  for (var i = 0; i < list.length; i += 8) {
    var part = list.slice(i, i + 8);
    if (Date.now() - t0 > HST.budgetMs) { left = left.concat(part); continue; }
    var res;
    try {
      res = UrlFetchApp.fetchAll(part.map(function (s) {
        return { url: 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(s) + '?interval=1d&range=' + range(s), muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } };
      }));
    } catch (e) { left = left.concat(part); continue; }
    res.forEach(function (r, k) {
      var s = part[k];
      if (r.getResponseCode() === 404) { none.push(s); return; }
      try { var o = hstParse_(JSON.parse(r.getContentText())); if (Object.keys(o).length) got[s] = o; else none.push(s); }
      catch (e) { left.push(s); }
    });
    Utilities.sleep(300);
  }
  return { got: got, none: none, left: left };
}
function hstParse_(j) {
  var r = j.chart.result[0], off = (r.meta && r.meta.gmtoffset) || 0, c = (r.indicators.quote[0] || {}).close || [], out = {};
  (r.timestamp || []).forEach(function (t, i) { if (typeof c[i] === 'number' && isFinite(c[i])) out[new Date((t + off) * 1000).toISOString().slice(0, 10)] = Number(c[i].toPrecision(8)); });
  return out;
}

// ---------- one row a day from tabs the sheet already fills ----------
function hstCbk_(ss) {
  var sh = ss.getSheetByName('CBK_FX'); if (!sh || sh.getLastRow() < 2) return { text: 'skipped (no CBK_FX tab)' };
  var pts = sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues().map(function (r) { return { d: hstDay_(r[0]), k: String(r[1]).trim(), v: hstNum_(r[3]) }; });
  return { text: hstUpsert_(ss, HST.cbk, pts) };
}
function hstNse_(ss) {
  var pts = [];
  ['NSE_Indices', 'Ref_Indices'].forEach(function (tab) { // Ref_Indices last: where both have a day, its close is kept
    var sh = ss.getSheetByName(tab); if (!sh || sh.getLastRow() < 2) return;
    var v = sh.getDataRange().getValues(), h = -1;
    for (var i = 0; i < Math.min(8, v.length); i++) if (/^index/i.test(String(v[i][0]).trim())) { h = i; break; }
    if (h < 0) return;
    var hd = hstText_(v[h]), L = hstFind_(hd, /^level/i), A = hstFind_(hd, /^(as of|close date|date)/i); if (L < 0 || A < 0) return;
    v.slice(h + 1).forEach(function (r) { var n = String(r[0]).trim().toUpperCase().replace(/^NSE\s*(\d+)$/, 'NSE $1'); if (/^(NASI|NSE \d+)$/.test(n)) pts.push({ d: hstDay_(r[A]), k: n, v: hstNum_(r[L]) }); });
  });
  if (!pts.length) return { text: 'skipped (no index levels found)' };
  return { text: hstUpsert_(ss, HST.nse, pts) };
}
function hstUpsert_(ss, tab, pts) {
  pts = pts.filter(function (p) { return p.d && p.k && p.v > 0; }); if (!pts.length) throw new Error('no dated values');
  var sh = ss.getSheetByName(tab), has = sh && sh.getLastRow() > 0;
  var head = has ? hstText_(sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0]) : ['Date'];
  var rows = has && sh.getLastRow() > 1 ? hstRead_(sh, 2, sh.getLastRow(), head.length) : [], by = {}, changed = false;
  rows.forEach(function (r) { by[r[0]] = r; });
  var last = {}; pts.forEach(function (p) { last[p.d + '|' + p.k] = p; }); // where two tabs have the same day, the later one counts
  Object.keys(last).forEach(function (id) {
    var p = last[id], c = head.indexOf(p.k); if (c < 0) { head.push(p.k); c = head.length - 1; }
    if (!by[p.d]) by[p.d] = [p.d]; if (by[p.d][c] !== p.v) { by[p.d][c] = p.v; changed = true; }
  });
  var out = Object.keys(by).sort().map(function (d) { var r = by[d]; for (var i = 0; i < head.length; i++) if (r[i] === undefined) r[i] = ''; return r; });
  if (changed) hstWrite_(ss, tab, head, 2, out);
  return out.length + ' days' + (changed ? '' : ' (nothing new)');
}

// ---------- sheet and value helpers ----------
function hstRead_(sh, a, b, width) {
  return sh.getRange(a, 1, b - a + 1, width).getValues().map(function (r) { r[0] = hstDay_(r[0]); return r; }).filter(function (r) { return r[0]; });
}
/** Writes header and rows from row `at` down, 400 rows at a time, each with the script's lock and up to 4 tries. */
function hstWrite_(ss, name, head, at, rows) {
  var sh = ss.getSheetByName(name), w = head.length;
  if (!sh) { sh = ss.insertSheet(name, ss.getNumSheets()); }
  var need = at - 1 + rows.length;
  if (sh.getMaxRows() < need) sh.insertRowsAfter(sh.getMaxRows(), need - sh.getMaxRows());
  if (sh.getMaxColumns() < w) sh.insertColumnsAfter(sh.getMaxColumns(), w - sh.getMaxColumns());
  hstRetry_(function () {
    sh.getRange(1, 1, 1, w).setNumberFormat('@').setValues([head]).setFontWeight('bold');
    sh.getRange(at, 1, rows.length, 1).setNumberFormat('@');
    if (sh.getFrozenRows() !== 1) sh.setFrozenRows(1);
  });
  for (var i = 0; i < rows.length; i += 400) (function (part, r0) {
    hstRetry_(function () { sh.getRange(r0, 1, part.length, w).setValues(part); });
  })(rows.slice(i, i + 400), at + i);
  var extra = sh.getLastRow() - need;
  if (extra > 0) hstRetry_(function () { sh.getRange(need + 1, 1, extra, sh.getLastColumn()).clearContent(); });
}
function hstRetry_(fn) {
  var last, lock = LockService.getDocumentLock();
  for (var i = 0; i < 4; i++) {
    var got = false;
    try { got = lock.tryLock(30000); fn(); SpreadsheetApp.flush(); return; }
    catch (e) { last = e; Utilities.sleep(3000 * (i + 1)); }
    finally { if (got) lock.releaseLock(); }
  }
  throw last;
}
function hstText_(a) { return a.map(function (x) { return String(x).trim(); }); }
function hstFind_(a, re) { for (var i = 0; i < a.length; i++) if (re.test(a[i])) return i; return -1; }
function hstNum_(x) { var n = typeof x === 'number' ? x : parseFloat(String(x).replace(/,/g, '')); return isFinite(n) ? n : 0; }
/** Date cell or text (2026-12-21, 21/12/2026, 12/21/2026, 21-Dec-2026, 21 December 2026) to yyyy-MM-dd; '' when unclear */
function hstDay_(x) {
  if (Object.prototype.toString.call(x) === '[object Date]') return Utilities.formatDate(x, SpreadsheetApp.getActive().getSpreadsheetTimeZone(), 'yyyy-MM-dd');
  var s = String(x).trim(), m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); if (m) return m[0];
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s); // 05/06/2026 could be either month, so it is left out
  if (m) { var a = +m[1], b = +m[2], dd = a > 12 ? a : b > 12 ? b : a === b ? a : 0; return dd ? m[3] + '-' + ('0' + (dd === a ? b : a)).slice(-2) + '-' + ('0' + dd).slice(-2) : ''; }
  m = /^(\d{1,2})[\s-]+([A-Za-z]{3})[a-z]*[\s,-]+(\d{4})/.exec(s);
  var k = m ? 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(m[2].toLowerCase()) : -1;
  return k >= 0 && k % 3 === 0 ? m[3] + '-' + ('0' + (k / 3 + 1)).slice(-2) + '-' + ('0' + m[1]).slice(-2) : '';
}
