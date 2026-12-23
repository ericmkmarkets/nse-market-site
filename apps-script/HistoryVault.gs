/**
 * HistoryVault.gs: the script of the "Market Pulse - Price History" spreadsheet, the long-term store behind the website.
 *
 * One worksheet per data type. In each: row 1 = names, row 2 = series ids, column A = date (text), data from row 3, oldest first.
 * The Catalogue worksheet has one row per series: where it lives, its unit, its source, its first and last date.
 * "Backfill source / until" says which days came from a one-off import (for example Refinitiv), so those can be hidden later.
 *
 * What it does
 *   historyVaultUpdate   four times a day (about 01:30, 08:15, 16:15 and 18:15 Nairobi time, so after each market's close):
 *                        NSE closes, volumes and indices from the NSE daily price list (read by the website build), world prices from
 *                        Yahoo Finance, and rates, exchange rates and statistics from the Central Bank of Kenya.
 *                        A series it sees for the first time (a new coin on the site, say) gets its full history from 2010.
 *   doGet                read-only JSON for the website build: ?v=catalogue  or  ?v=tab&name=<worksheet>[&from=yyyy-MM-dd]
 *
 * Setup (once): the sheet's Extensions > Apps Script, paste, save, run historyVaultInstall, allow access.
 * Then Deploy > New deployment > Web app, execute as Me, access Anyone. Keep worksheet names and row 2 unchanged.
 */

var HV = {
  site: 'https://ericmkmarkets.github.io/nse-market-site/data/',
  cbk: 'https://centralbank.go.ke',
  start: '2010-01-01',
  sheetId: '',                    // only when the script is not inside the history spreadsheet itself
  importId: '',                   // only for historyVaultImport
  fixUrl: '',                     // only for historyVaultCorrect
  fixes: 'Corrections',
  ua: 'Mozilla/5.0 (compatible; MarketPulse-History/1.0)',
  budgetMs: 200 * 1000,           // stop starting new downloads after this long; the next run carries on
  cat: 'Catalogue',
  head: ['Series id', 'Name', 'Data type', 'Worksheet', 'Unit', 'Source', 'Symbol', 'Backfill source', 'Backfill until', 'Full history', 'First date', 'Last date', 'Values'],
  tabs: {
    close: 'NSE Stocks Close', vol: 'NSE Stocks Volume', chg: 'NSE Stocks Change %', nse: 'NSE Indices', world: 'World Indices', stocks: 'World Stocks',
    commod: 'Commodities', crypto: 'Crypto', pairs: 'Currency Pairs', fx: 'CBK Exchange Rates', rates: 'CBK Rates', month: 'CBK Monthly', gdp: 'GDP Quarterly', bonds: 'Bond Auctions'
  }
};
var HV_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

function historyVaultInstall() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  [[1, 30], [8, 15], [16, 15], [18, 15]].forEach(function (h) {
    ScriptApp.newTrigger('historyVaultUpdate').timeBased().everyDays(1).atHour(h[0]).nearMinute(h[1]).inTimezone('Africa/Nairobi').create();
  });
  return historyVaultUpdate();
}
function historyVaultRetry() { return historyVaultUpdate(); }

function historyVaultUpdate() {
  var lock = LockService.getScriptLock(); if (!lock.tryLock(5000)) return ['another run is busy'];
  var ss = hvBook_(), P = PropertiesService.getScriptProperties(), log = [], again = false, t0 = Date.now();
  try {
    var cat = hvCatalogue_(ss), latest = null;
    var step = function (name, fn) { try { var r = fn(); if (r && r.more) again = true; log.push(name + ': ' + (r && r.text || r)); } catch (e) { again = true; log.push(name + ' FAILED: ' + e.message); } };
    step('site', function () { latest = hvJson_(HV.site + 'latest.json?ts=' + Date.now()); return hvDiscover_(cat, latest) + ' new series'; });
    step('NSE', function () { return hvNse_(ss, cat); });
    step('CBK rates', function () { return hvCbkRates_(ss, cat); });
    step('CBK exchange rates', function () { return hvCbkFx_(ss, cat, latest); });
    step('CBK monthly', function () { return hvCbkMonthly_(ss, cat); });
    step('bond auctions', function () { return hvBonds_(ss); });
    step('markets', function () { return hvYahoo_(ss, cat, latest, t0); });
    hvSaveCatalogue_(ss, cat);
    P.setProperty('HV_LAST', new Date().toISOString());
  } finally { lock.releaseLock(); }
  var n = again ? Number(P.getProperty('HV_TRIES') || 0) + 1 : 0; if (n > 6) n = 0;
  P.setProperty('HV_TRIES', String(n));
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'historyVaultRetry') ScriptApp.deleteTrigger(t); });
  if (n) ScriptApp.newTrigger('historyVaultRetry').timeBased().after((n <= 3 ? 2 : 30) * 60 * 1000).create();
  P.setProperty('HV_LOG', log.join(' | ').slice(0, 8000));
  console.log(log.join(' | '));
  return log;
}

/**
 * One-off import of older prices from another spreadsheet with the same layout (names in row 1, series ids in row 2, dates in column A).
 * Put its id in HV.importId and run this. Values already here are never changed; only empty days are filled.
 * Its own Catalogue worksheet says where each series came from, which is copied to "Backfill source / until".
 */
function historyVaultImport() {
  if (!HV.importId) throw new Error('put the spreadsheet id in HV.importId first');
  var lock = LockService.getScriptLock(); if (!lock.tryLock(30000)) throw new Error('another run is busy, try again in a few minutes');
  try {
    var ss = hvBook_(), src = SpreadsheetApp.openById(HV.importId), cat = hvCatalogue_(ss), log = [];
    var marks = hvCatalogue_(src).by;
    Object.keys(HV.tabs).forEach(function (k) {
      var name = HV.tabs[k], sh = src.getSheetByName(name); if (!sh || k === 'bonds') return;
      var S = hvOpen_(sh); if (!S.dates.length || !S.ids.length) return;
      var v = sh.getRange(3, 2, S.dates.length, S.ids.length).getValues(), here = ss.getSheetByName(name), have = here ? hvTabJson_(ss, name, '') : { ids: [], d: [], c: [] }, got = {};
      S.ids.forEach(function (id, c) {
        if (!cat.by[id] && !marks[id]) return;
        var at = have.ids.indexOf(id), old = {}; if (at >= 0) have.d.forEach(function (d, i) { if (have.c[at][i] !== null) old[d] = 1; });
        S.dates.forEach(function (d, i) { if (typeof v[i][c] === 'number' && !old[d]) (got[id] = got[id] || {})[d] = v[i][c]; });
        var m = marks[id]; if (!m || !got[id]) return;
        if (!cat.by[id]) hvAdd_(cat, id, m[1], m[2], m[3], m[4], m[5], m[6]);
        if (m[7]) { cat.by[id][7] = m[7]; cat.by[id][8] = m[8]; }
      });
      log.push(name + ': ' + hvPut_(ss, name, got, cat) + ' values added');
    });
    hvSaveCatalogue_(ss, cat);
  } finally { lock.releaseLock(); }
  console.log(log.join(' | ')); return log;
}

/**
 * One-off corrections, from a JSON file at HV.fixUrl: { rows: [[worksheet, series id, day, value ('' = blank), source, reason], ...], marks: { series id: [backfill source, until] } }
 * Every change is written to the Corrections worksheet with the value it replaced. Run historyVaultUpdate after it, so the website reads the store again.
 */
function historyVaultCorrect() {
  if (!HV.fixUrl) throw new Error('put the address of the corrections in HV.fixUrl first');
  var lock = LockService.getScriptLock(); if (!lock.tryLock(30000)) throw new Error('another run is busy, try again in a few minutes');
  try {
    var ss = hvBook_(), cat = hvCatalogue_(ss), F = hvJson_(HV.fixUrl), by = {}, log = [], now = Utilities.formatDate(new Date(), 'Africa/Nairobi', 'yyyy-MM-dd HH:mm');
    F.rows.forEach(function (r) { if (!cat.by[r[1]]) throw new Error('unknown series ' + r[1]); (by[r[0]] = by[r[0]] || []).push(r); });
    var total = 0; Object.keys(by).forEach(function (tab) {
      var T = hvTabJson_(ss, tab, ''), got = {}, n = 0;
      by[tab].forEach(function (r) {
        var c = T.ids.indexOf(r[1]), i = T.d.indexOf(r[2]), was = c < 0 || i < 0 || T.c[c][i] === null ? '' : T.c[c][i]; if (was === r[3]) return;
        (got[r[1]] = got[r[1]] || {})[r[2]] = r[3]; log.push([now, tab, r[1], r[2], was, r[3], r[4], r[5]]); n++;
      });
      if (n) hvPut_(ss, tab, got, cat); total += n;
    });
    Object.keys(F.marks || {}).forEach(function (id) { cat.by[id][7] = F.marks[id][0]; cat.by[id][8] = F.marks[id][1]; });
    hvSaveCatalogue_(ss, cat);
    if (log.length) {
      var sh = ss.getSheetByName(HV.fixes), head = ['Corrected at', 'Worksheet', 'Series id', 'Day', 'Was', 'Now', 'Source', 'Reason'];
      if (!sh) { sh = ss.insertSheet(HV.fixes, ss.getNumSheets()); sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold').setBackground('#002060').setFontColor('#ffffff'); sh.setFrozenRows(1); }
      var at = sh.getLastRow() + 1; if (sh.getMaxRows() < at + log.length) sh.insertRowsAfter(sh.getMaxRows(), at + log.length - sh.getMaxRows());
      sh.getRange(at, 1, log.length, 4).setNumberFormat('@'); sh.getRange(at, 1, log.length, head.length).setValues(log);
      sh.getRange(1, 1, at + log.length - 1, head.length).setFontFamily('Hadassah Friedlaender').setFontSize(10);
    }
  } finally { lock.releaseLock(); }
  console.log(total + ' values corrected'); return total;
}

// ---------- web app ----------
function doGet(e) {
  var p = (e && e.parameter) || {}, out;
  try {
    var ss = hvBook_();
    if (p.v === 'tab') out = hvTabJson_(ss, String(p.name || ''), String(p.from || ''));
    else {
      var c = hvCatalogue_(ss);
      out = { ok: true, updatedAt: PropertiesService.getScriptProperties().getProperty('HV_LAST'), log: PropertiesService.getScriptProperties().getProperty('HV_LOG'), head: HV.head, series: c.rows.map(function (r) { return HV.head.map(function (_, i) { return r[i] === undefined ? '' : r[i]; }); }) };
    }
  } catch (err) { out = { ok: false, error: String(err && err.message || err) }; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}
/** {ids, d, c}: c[i] holds the values of ids[i], one per date in d (null = none) */
function hvTabJson_(ss, name, from) {
  var known = Object.keys(HV.tabs).some(function (k) { return HV.tabs[k] === name; }), sh = known && ss.getSheetByName(name);
  if (!sh) throw new Error('no such worksheet');
  if (name === HV.tabs.bonds) { var v = sh.getDataRange().getValues(); return { ok: true, name: name, head: v[0], rows: v.slice(1).map(function (r) { return r.map(hvText_); }) }; }
  var T = hvOpen_(sh), at = 0; while (from && at < T.dates.length && T.dates[at] < from) at++;
  var n = T.dates.length - at, rows = n > 0 ? sh.getRange(3 + at, 2, n, T.ids.length).getValues() : [];
  return { ok: true, name: name, ids: T.ids, names: T.names, d: T.dates.slice(at), c: T.ids.map(function (_, c) { return rows.map(function (r) { return typeof r[c] === 'number' ? r[c] : null; }); }) };
}

// ---------- catalogue ----------
function hvCatalogue_(ss) {
  var sh = ss.getSheetByName(HV.cat); if (!sh) throw new Error('the Catalogue worksheet is missing');
  var v = sh.getDataRange().getValues().slice(1).filter(function (r) { return r[0]; }).map(function (r) { r[8] = hvText_(r[8]); r[10] = hvText_(r[10]); r[11] = hvText_(r[11]); return r; });
  var by = {}; v.forEach(function (r) { by[r[0]] = r; });
  return { rows: v, by: by };
}
function hvAdd_(cat, id, name, type, tab, unit, source, symbol) {
  if (cat.by[id]) return 0;
  var r = [id, name, type, tab, unit || '', source, symbol || '', '', '', '', '', '', '']; cat.rows.push(r); cat.by[id] = r; return 1;
}
function hvSaveCatalogue_(ss, cat) {
  // first and last date and number of values, counted from the worksheets themselves
  var tabs = {}; cat.rows.forEach(function (r) { tabs[r[3]] = 1; });
  Object.keys(tabs).forEach(function (name) {
    var sh = ss.getSheetByName(name); if (!sh) return; var T = hvOpen_(sh); if (!T.dates.length || !T.ids.length) return;
    var v = sh.getRange(3, 2, T.dates.length, T.ids.length).getValues();
    T.ids.forEach(function (id, c) {
      var r = cat.by[id]; if (!r || r[3] !== name) return; var a = -1, z = -1, n = 0;
      for (var i = 0; i < v.length; i++) if (typeof v[i][c] === 'number') { if (a < 0) a = i; z = i; n++; }
      r[10] = a < 0 ? '' : T.dates[a]; r[11] = z < 0 ? '' : T.dates[z]; r[12] = n;
    });
  });
  var sh = ss.getSheetByName(HV.cat), w = HV.head.length, need = cat.rows.length + 1;
  if (sh.getMaxRows() < need) sh.insertRowsAfter(sh.getMaxRows(), need - sh.getMaxRows());
  sh.getRange(2, 1, cat.rows.length, w - 1).setNumberFormat('@');
  sh.getRange(1, 1, need, w).setValues([HV.head].concat(cat.rows.map(function (r) { return r.slice(0, w); })));
}
/** Everything the site shows that the store does not have yet. */
function hvDiscover_(cat, L) {
  var S = (L && L.sections) || {}, n = 0, Y = 'Yahoo Finance';
  (S.global && S.global.quotes || []).forEach(function (q) { n += hvAdd_(cat, 'q:' + (q.symbol || q.name), q.name, 'World index', HV.tabs.world, q.currency, q.symbol ? Y : 'none', q.symbol); });
  (S.commodities && S.commodities.quotes || []).forEach(function (q) { n += hvAdd_(cat, 'q:' + (q.symbol || q.name), q.name, 'Commodity', HV.tabs.commod, q.unit || q.currency, q.symbol ? Y : 'none', q.symbol); });
  (S.crypto && S.crypto.quotes || []).forEach(function (q) { if (q.symbol) n += hvAdd_(cat, 'crypto:' + q.symbol, q.name, 'Crypto', HV.tabs.crypto, 'USD', Y, q.symbol + '-USD'); });
  (S.fx && S.fx.quotes || []).forEach(function (q) { n += hvAdd_(cat, 'q:' + q.symbol, q.name, 'Currency pair', HV.tabs.pairs, '', Y, q.symbol); });
  (S.world && S.world.countries || []).forEach(function (c) {
    (c.indices || []).forEach(function (q) { n += hvAdd_(cat, 'q:' + q.symbol, q.name, 'World index', HV.tabs.world, q.currency, Y, q.symbol); });
    (c.stocks || []).forEach(function (q) { n += hvAdd_(cat, 'q:' + q.symbol, q.name, 'World stock', HV.tabs.stocks, q.currency, Y, q.symbol); });
  });
  (S.equities && S.equities.rows || []).forEach(function (r) { n += hvAdd_(cat, 'stock:' + r.s, r.n || r.s, 'NSE stock', HV.tabs.close, 'KES', 'NSE daily price list'); });
  return n;
}
/** price now on the site by id: guards against a symbol that is a different instrument */
function hvPrices_(L) {
  var S = (L && L.sections) || {}, m = {};
  (S.crypto && S.crypto.quotes || []).forEach(function (q) { m['crypto:' + q.symbol] = q.price; });
  return m;
}

// ---------- NSE ----------
function hvNse_(ss, cat) {
  var days = hvJson_(HV.site + 'official.json?ts=' + Date.now()).days || {}, close = {}, vol = {}, chg = {}, idx = {};
  var put = function (o, id, d, v) { if (typeof v === 'number' && isFinite(v)) (o[id] = o[id] || {})[d] = v; };
  Object.keys(days).sort().slice(-30).forEach(function (d) {
    var rows = days[d].rows || {}, ix = days[d].idx || {};
    Object.keys(rows).forEach(function (s) {
      var id = 'stock:' + s, r = rows[s]; if (!cat.by[id] || !(r[0] > 0)) return;
      put(close, id, d, r[0]); put(vol, id, d, r[4]); if (r[1] > 0) put(chg, id, d, Math.round((r[0] / r[1] - 1) * 1e6) / 1e4);
    });
    Object.keys(ix).forEach(function (n) {
      var id = 'index:' + n.toUpperCase().replace(/\s+/g, ''); if (!(ix[n].l > 0)) return;
      hvAdd_(cat, id, n, 'NSE index', HV.tabs.nse, 'points', 'NSE daily price list'); put(idx, id, d, ix[n].l);
    });
  });
  return [hvPut_(ss, HV.tabs.close, close, cat), hvPut_(ss, HV.tabs.vol, vol, cat), hvPut_(ss, HV.tabs.chg, chg, cat), hvPut_(ss, HV.tabs.nse, idx, cat)].join(', ') + ' values changed (closes, volumes, changes, indices)';
}

// ---------- Central Bank of Kenya ----------
function hvCbkRows_(id, len, order) {
  var p = { action: 'statistics_datatable', post_id: String(id), draw: '1', start: '0', length: String(len) };
  (order || [[0, 'desc']]).forEach(function (o, i) { p['order[' + i + '][column]'] = String(o[0]); p['order[' + i + '][dir]'] = o[1]; });
  var j = hvCbkPost_(p); if (!j || !j.data) throw new Error('CBK table ' + id + ': no data');
  return j.data.map(function (r) { return r.map(function (x) { return String(x == null ? '' : x).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\u2014/g, '').trim(); }); });
}
function hvCbkPost_(payload) {
  var r = UrlFetchApp.fetch(HV.cbk + '/wp-admin/admin-ajax.php', { method: 'post', payload: payload, muteHttpExceptions: true, headers: { 'User-Agent': HV.ua, 'Accept': 'application/json' } });
  if (r.getResponseCode() !== 200) throw new Error('CBK HTTP ' + r.getResponseCode());
  return JSON.parse(r.getContentText());
}
function hvCbkRates_(ss, cat) {
  var got = {}, take = function (id, rows, col, test) { rows.forEach(function (r) { var d = hvDay_(r[0]), v = hvNum_(r[col]); if (d && v > 0 && (!test || test(r))) (got[id] = got[id] || {})[d] = v; }); };
  var bad = [], get = function (id, len, fn) { try { fn(hvCbkRows_(id, len)); } catch (e) { bad.push(e.message); } };
  get(15360, 40, function (r) { take('cbk:cbr', r, 1); });
  get(15331, 40, function (r) { take('cbk:slf', r, 1); });
  get(30509, 40, function (r) { take('cbk:crr', r, 1); });
  get(15362, 60, function (r) { take('cbk:kesonia', r, 1); });
  get(16267, 90, function (r) { [91, 182, 364].forEach(function (t) { take('cbk:tbill' + t, r, 3, function (x) { return Number(x[2]) === t; }); }); });
  var n = hvPut_(ss, HV.tabs.rates, got, cat); if (bad.length) throw new Error(n + ' changed, but ' + bad.join('; '));
  return n + ' values changed';
}
function hvCbkFx_(ss, cat, L) {
  var got = {}, names = {}, why = '';
  try {
    var page = UrlFetchApp.fetch(HV.cbk + '/exchange-rates/', { muteHttpExceptions: true, headers: { 'User-Agent': HV.ua } }).getContentText();
    var m = /forexData\s*=\s*\{[^}]*"nonce":"([a-f0-9]+)"/.exec(page); if (!m) throw new Error('rate list not found on the page');
    var j = hvCbkPost_({ action: 'forex_get_rates_frontend_table', nonce: m[1], draw: '1', start: '0', length: '420', 'order[0][column]': '0', 'order[0][dir]': 'desc', 'columns[0][data]': 'rate_date', 'columns[1][data]': 'currency_name', 'columns[2][data]': 'exchange_rate' });
    (j.data || []).forEach(function (r) { var a = r.DT_RowAttr || {}, v = hvNum_(String(r.exchange_rate).replace(/<[^>]+>/g, '')), c = a['data-currency'], d = a['data-date']; if (/^[A-Z]{3}$/.test(c || '') && /^\d{4}-\d\d-\d\d$/.test(d || '') && v > 0) { (got[c] = got[c] || {})[d] = v; names[c] = String(r.currency_name).replace(/<[^>]+>/g, ''); } });
  } catch (e) { why = e.message; }
  if (!Object.keys(got).length) (L && L.sections && L.sections.macro && L.sections.macro.cbkFx && L.sections.macro.cbkFx.rows || []).forEach(function (r) { if (r.code && r.rate > 0) { (got[r.code] = got[r.code] || {})[r.date] = r.rate; names[r.code] = r.name; } });
  var out = {}; Object.keys(got).forEach(function (c) { hvAdd_(cat, 'fx:' + c, names[c], 'Exchange rate', HV.tabs.fx, 'as CBK quotes it', 'Central Bank of Kenya'); out['fx:' + c] = got[c]; });
  return hvPut_(ss, HV.tabs.fx, out, cat) + ' values changed' + (why ? ' (from the site, because CBK said: ' + why + ')' : '');
}
function hvCbkMonthly_(ss, cat) {
  var ym = [[0, 'desc'], [1, 'asc']], got = {}, div = function (v) { return Math.round(v / 100) / 10; };
  var put = function (id, d, v) { if (d && v !== null) (got[id] = got[id] || {})[d] = v; };
  var month = function (r) { var i = HV_MONTHS.indexOf(r[1].toLowerCase()); return i < 0 ? '' : r[0] + '-' + ('0' + (i + 1)).slice(-2); };
  hvCbkRows_(15329, 36, ym).forEach(function (r) { put('cbk:inflationAvg', month(r), hvNum_(r[2])); put('cbk:inflation', month(r), hvNum_(r[3])); });
  hvCbkRows_(16369, 36, ym).forEach(function (r) { ['deposit', 'savings', 'lending', 'overdraft'].forEach(function (k, i) { var v = hvNum_(r[2 + i]); put('cbk:' + k, month(r), v > 0 ? v : null); }); });
  hvCbkRows_(15312, 36, ym).forEach(function (r) { var v = hvNum_(r[5]); put('cbk:remittances', month(r), v > 0 ? div(v) : null); });
  hvCbkRows_(15357, 36, ym).forEach(function (r) { [['imports', 4], ['exports', 7], ['tradeBalance', 8]].forEach(function (k) { var v = hvNum_(r[k[1]]); put('cbk:' + k[0], month(r), v === null ? null : div(v)); }); });
  var n = hvPut_(ss, HV.tabs.month, got, cat), q = {};
  hvCbkRows_(38909, 20, ym).forEach(function (r) { var v = hvNum_(r[3]); if (v !== null && /^Q[1-4]$/.test(r[1])) (q['cbk:gdp'] = q['cbk:gdp'] || {})[r[0] + '-' + r[1]] = v; });
  return n + hvPut_(ss, HV.tabs.gdp, q, cat) + ' values changed';
}
function hvBonds_(ss) {
  var sh = ss.getSheetByName(HV.tabs.bonds); if (!sh) return 'no worksheet';
  var w = 8, have = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, w).getValues().map(function (r) { return r.map(hvText_); }) : [], seen = {};
  var key = function (r) { return r[0] + '|' + r[1]; }; have.forEach(function (r) { seen[key(r)] = 1; });
  var add = hvCbkRows_(15318, 40).map(function (r) { return [hvDay_(r[0]), r[1], r[2], hvNum_(r[3]), hvNum_(r[4]), hvDay_(r[5]), hvNum_(r[6]), hvNum_(r[7])].map(function (x) { return x === null ? '' : x; }); }).filter(function (r) { return r[0] && !seen[key(r)]; });
  if (add.length) {
    add.sort(function (a, b) { return a[0] < b[0] ? -1 : 1; }); var at = sh.getLastRow() + 1;
    if (sh.getMaxRows() < at + add.length) sh.insertRowsAfter(sh.getMaxRows(), add.length + 50);
    sh.getRange(at, 1, add.length, 3).setNumberFormat('@'); sh.getRange(at, 6, add.length, 1).setNumberFormat('@');
    sh.getRange(at, 1, add.length, w).setValues(add);
  }
  return add.length + ' new results';
}

// ---------- Yahoo Finance ----------
function hvYahoo_(ss, cat, L, t0) {
  var all = cat.rows.filter(function (r) { return r[5] === 'Yahoo Finance' && r[6]; }), price = hvPrices_(L), more = 0, changed = 0, none = [];
  var P = PropertiesService.getScriptProperties(), miss = {}; try { miss = JSON.parse(P.getProperty('HV_MISSING') || '{}'); } catch (e) {}
  // New York sessions (futures, currencies) end at 07:59 Nairobi time in winter, which is why the morning run is at 08:15.
  // A symbol Yahoo did not know is asked for again after a week, or every time when the store already has days of it.
  // 1. the last six weeks of every series, worksheet by worksheet; 2. the full history of series that never had it
  var fresh = all.filter(function (r) { return !r[9] && (r[12] > 0 || !(miss[r[0]] > Date.now() - 7 * 864e5)); }), old = all.filter(function (r) { return r[9]; });
  var recent = hvFetch_(old, function () { return Math.floor(Date.now() / 1000) - 42 * 86400; }, t0); more += recent.left;
  var tabs = {}; old.forEach(function (r) { if (recent.got[r[0]]) (tabs[r[3]] = tabs[r[3]] || {})[r[0]] = recent.got[r[0]]; });
  Object.keys(tabs).forEach(function (tab) {
    // stored prices that no longer match Yahoo's mean a split: the whole series is fetched again (never for series with imported history)
    var off = hvMoved_(ss, tab, tabs[tab]);
    off.forEach(function (id) { if (!cat.by[id][7]) { delete tabs[tab][id]; cat.by[id][9] = ''; fresh.push(cat.by[id]); } });
    changed += hvPut_(ss, tab, tabs[tab], cat);
  });
  var full = hvFetch_(fresh, function () { return Math.floor(Date.parse(HV.start) / 1000); }, t0), by = {}; more += full.left;
  fresh.forEach(function (r) {
    var g = full.got[r[0]]; if (!g) { if (full.none[r[0]]) { miss[r[0]] = Date.now(); none.push(r[0]); } return; }
    var d = Object.keys(g).sort().pop(), now = price[r[0]];
    if (now > 0 && !(Math.abs(g[d] / now - 1) < 0.3)) { miss[r[0]] = Date.now(); none.push(r[0] + ' (another instrument)'); return; }
    if (r[7]) Object.keys(g).forEach(function (k) { if (k <= r[8]) delete g[k]; });   // imported days stay as they are
    (by[r[3]] = by[r[3]] || {})[r[0]] = g;
  });
  Object.keys(by).forEach(function (tab) {
    // old values go only when the scale changed (a split): Yahoo keeps just a few days of some indices, which must not replace a longer history
    changed += hvPut_(ss, tab, by[tab], cat, hvMoved_(ss, tab, by[tab]).filter(function (id) { return !cat.by[id][7]; }));
    Object.keys(by[tab]).forEach(function (id) { cat.by[id][9] = 'yes'; });
    hvSaveFlags_(ss, cat);
  });
  P.setProperty('HV_MISSING', JSON.stringify(miss));
  return { more: more > 0, text: all.length + ' series, ' + changed + ' values changed' + (more ? ', ' + more + ' still to fetch' : '') + (none.length ? ', not on Yahoo: ' + none.join(', ') : '') };
}
/** saves the "Full history" marks at once, so a run that is cut short does not fetch the same history again */
function hvSaveFlags_(ss, cat) {
  var sh = ss.getSheetByName(HV.cat), have = Math.min(sh.getLastRow() - 1, cat.rows.length);
  if (have > 0) sh.getRange(2, 10, have, 1).setValues(cat.rows.slice(0, have).map(function (r) { return [r[9]]; }));
}
function hvFetch_(list, from, t0) {
  var got = {}, none = {}, left = 0;
  for (var i = 0; i < list.length; i += 10) {
    var part = list.slice(i, i + 10); if (Date.now() - t0 > HV.budgetMs) { left += part.length; continue; }
    var res; try {
      res = UrlFetchApp.fetchAll(part.map(function (r) { return { url: 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(r[6]) + '?interval=1d&period1=' + from(r) + '&period2=' + (Math.floor(Date.now() / 1000) + 86400), muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } }; }));
    } catch (e) { left += part.length; continue; }
    res.forEach(function (r, k) {
      var id = part[k][0]; if (r.getResponseCode() === 404) { none[id] = 1; return; }
      try { var o = hvChart_(JSON.parse(r.getContentText()), Date.now()); if (Object.keys(o).length) got[id] = hvClean_(o); else none[id] = 1; } catch (e) { left++; }
    });
    Utilities.sleep(250);
  }
  return { got: got, none: none, left: left };
}
/**
 * Daily closes by day of the exchange; a session that is still open is left out until it has closed.
 * Yahoo gives one UTC offset, today's. In winter a summer day that starts at midnight (futures, currencies) reads 23:00 the day before, hence the extra hour.
 */
function hvChart_(j, now) {
  var r = j.chart.result[0], m = r.meta || {}, off = m.gmtoffset || 0, c = (r.indicators.quote[0] || {}).close || [], out = {}, s = m.currentTradingPeriod && m.currentTradingPeriod.regular;
  var open = s && now / 1000 < s.end ? s.start : Infinity;
  (r.timestamp || []).forEach(function (t, i) { if (typeof c[i] === 'number' && isFinite(c[i]) && t < open) out[new Date((t + off + 3600) * 1000).toISOString().slice(0, 10)] = Number(c[i].toPrecision(8)); });
  return out;
}
/** Yahoo has rare one-day errors (a price in cents): a day 2.5 times off both the five before and the five after it is blanked. */
function hvClean_(o) {
  var d = Object.keys(o).sort(), med = function (a) { a = a.map(function (k) { return o[k]; }).filter(function (v) { return v > 0; }).sort(function (x, y) { return x - y; }); return a.length ? a[Math.floor(a.length / 2)] : 0; };
  d.forEach(function (k, i) {
    var a = med(d.slice(Math.max(0, i - 5), i)), z = med(d.slice(i + 1, i + 6)); if (!(o[k] > 0) || !a || !z || Math.max(a / z, z / a) > 1.6) return;
    if (Math.max(o[k] / a, a / o[k]) > 2.5 && Math.max(o[k] / z, z / o[k]) > 2.5) o[k] = '';
  });
  return o;
}
function hvMoved_(ss, tab, got) {
  var sh = ss.getSheetByName(tab); if (!sh) return []; var T = hvOpen_(sh), n = Math.min(60, T.dates.length); if (!n || !T.ids.length) return [];
  var at = T.dates.length - n, v = sh.getRange(3 + at, 2, n, T.ids.length).getValues();
  return Object.keys(got).filter(function (id) {
    var c = T.ids.indexOf(id), both = 0, off = 0; if (c < 0) return false;
    for (var i = 0; i < n; i++) { var g = got[id][T.dates[at + i]], h = v[i][c]; if (g > 0 && h > 0) { both++; if (Math.abs(g / h - 1) > 0.03) off++; } }
    return both > 3 && off > both / 2;
  });
}

// ---------- worksheets ----------
/** ids (row 2) and dates (column A, from row 3) of a worksheet */
function hvOpen_(sh) {
  var w = sh.getLastColumn(), h = sh.getLastRow();
  var top = w > 1 ? sh.getRange(1, 2, 2, w - 1).getValues() : [[], []];
  return { names: top[0].map(String), ids: top[1].map(String), dates: h > 2 ? sh.getRange(3, 1, h - 2, 1).getValues().map(function (r) { return hvText_(r[0]); }) : [] };
}
/**
 * Merges got = {id: {date: value}} into a worksheet and returns how many values changed. '' blanks a value.
 * Only the rows from the first changed date down are rewritten. wipe: ids whose old values are dropped first.
 */
function hvPut_(ss, tab, got, cat, wipe) {
  var ids = Object.keys(got).filter(function (id) { return Object.keys(got[id]).length; }); if (!ids.length) return 0; wipe = wipe || [];
  var P = PropertiesService.getScriptProperties(), sh = ss.getSheetByName(tab);
  if (!sh) { sh = ss.insertSheet(tab, ss.getNumSheets()); sh.getRange(1, 1, 2, 1).setValues([['Date'], ['Series id']]); sh.setFrozenRows(2); sh.setFrozenColumns(1); }
  var T = hvOpen_(sh), repair = P.getProperty('HV_OPEN') === tab, old = T.ids.length;   // repair: an earlier write was cut short
  ids.forEach(function (id) { if (T.ids.indexOf(id) < 0) { T.ids.push(id); T.names.push((cat.by[id] && cat.by[id][1]) || id); } });
  var min = '9999'; ids.forEach(function (id) { Object.keys(got[id]).forEach(function (d) { if (d < min) min = d; }); });
  if (repair || wipe.length) min = '';
  var at = 0; while (at < T.dates.length && T.dates[at] < min) at++;
  var w = T.ids.length, by = {}, n = T.dates.length - at, changed = T.ids.length > old ? 1 : 0;
  var first = ''; var touch = function (d) { if (!first || d < first) first = d; };   // the first date whose row differs
  var blank = function () { var r = []; for (var i = 0; i < w; i++) r.push(''); return r; };
  if (n > 0 && old) sh.getRange(3 + at, 2, n, old).getValues().forEach(function (r, i) {
    var d = T.dates[at + i]; if (!d) return; var row = by[d] || (by[d] = blank()); for (var c = 0; c < old; c++) if (r[c] !== '') row[c] = r[c];
  });
  wipe.forEach(function (id) { var c = T.ids.indexOf(id); Object.keys(by).forEach(function (d) { if (by[d][c] !== '' && !(d in got[id])) { by[d][c] = ''; changed++; touch(d); } }); });
  ids.forEach(function (id) { var c = T.ids.indexOf(id), g = got[id]; Object.keys(g).forEach(function (d) {
    if (!by[d]) { if (g[d] === '') return; by[d] = blank(); }
    if (by[d][c] !== g[d]) { by[d][c] = g[d]; changed++; touch(d); }
  }); });
  if (!changed && !repair) return 0;
  var days = Object.keys(by).sort(), out = days.map(function (d) { return [d].concat(by[d]); });
  if (!repair && first) { var k = 0; while (k < days.length && days[k] < first) k++; at += k; out = out.slice(k); }   // rows above it stay untouched
  var need = 2 + at + out.length;
  if (sh.getMaxRows() < need) sh.insertRowsAfter(sh.getMaxRows(), need - sh.getMaxRows() + 200);
  if (sh.getMaxColumns() < w + 1) sh.insertColumnsAfter(sh.getMaxColumns(), w + 1 - sh.getMaxColumns());
  P.setProperty('HV_OPEN', tab);
  if (w > old) sh.getRange(1, 1, 2, w + 1).setNumberFormat('@').setValues([['Date'].concat(T.names), ['Series id'].concat(T.ids)]);
  if (out.length) sh.getRange(3 + at, 1, out.length, 1).setNumberFormat('@');
  for (var i = 0; i < out.length; i += 800) { var part = out.slice(i, i + 800); sh.getRange(3 + at + i, 1, part.length, w + 1).setValues(part); }
  var extra = sh.getLastRow() - need; if (extra > 0) sh.getRange(need + 1, 1, extra, w + 1).clearContent();
  SpreadsheetApp.flush(); P.deleteProperty('HV_OPEN');
  return changed;
}

// ---------- values ----------
var HV_BOOK = null;
function hvBook_() { return HV_BOOK || (HV_BOOK = HV.sheetId ? SpreadsheetApp.openById(HV.sheetId) : SpreadsheetApp.getActive()); }
function hvJson_(url) { var r = UrlFetchApp.fetch(url, { muteHttpExceptions: true, headers: { 'User-Agent': HV.ua } }); if (r.getResponseCode() !== 200) throw new Error('HTTP ' + r.getResponseCode() + ' for ' + url.split('?')[0]); return JSON.parse(r.getContentText()); }
function hvNum_(x) { var s = String(x == null ? '' : x).replace(/,/g, '').trim(); return /^-?\d*\.?\d+(e[+-]?\d+)?$/i.test(s) ? parseFloat(s) : null; }
function hvDay_(x) { var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(x).trim()); return m ? m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) : ''; }
/** cell as text; a cell that Sheets turned into a date comes back as yyyy-MM-dd */
function hvText_(x) { return x && typeof x.getTime === 'function' ? Utilities.formatDate(x, hvBook_().getSpreadsheetTimeZone(), 'yyyy-MM-dd') : x === null || x === undefined ? '' : typeof x === 'number' ? x : String(x).trim(); }
