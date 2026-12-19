/**
 * CbkFeeds.gs — Central Bank of Kenya fixed income + macro data for the "Live NSE Data v1" sheet.
 *
 * Adds these tabs (header in row 1, newest row first, dates as text yyyy-MM-dd / yyyy-MM / yyyy-Qn):
 *   CBK_TBills       Date | Issue No | Tenor (days) | Rate %                      (weekly auctions, ~1 year)
 *   CBK_Bonds        Auction Date | Issue | ISIN | Tenor (years) | Amount (KES m) | Maturity | Coupon % | Yield %
 *   CBK_CBR          Date | Central Bank Rate %
 *   CBK_Inflation    Month | Annual average % | 12-month %
 *   CBK_BankRates    Month | Deposit % | Savings % | Lending % | Overdraft %
 *   CBK_Remittances  Month | North America | Europe | Rest of world | Total (USD '000)
 *   CBK_GDP          Quarter | GDP at market prices (KES m) | Real growth %
 *   CBK_Trade        Month | Commercial imports | Government imports | Total imports | Domestic exports | Re-exports | Total exports | Trade balance (KES m)
 *   CBK_FX           Date | Code | Currency | Rate | Previous | Change %          (all CBK indicative rates, newest day)
 *
 * Source: the tables behind centralbank.go.ke/statistics (public WordPress endpoint, no key).
 * The website reads CBK_FX always, and the other tabs when its own CBK request fails.
 * Keep tab names and column ORDER stable: scripts/fetch-data.mjs (CBK_TABS) reads them by position.
 *
 * Setup (once): paste this file into Extensions > Apps Script as a new file "CbkFeeds",
 * save, pick cbkInstallTrigger in the toolbar and press Run (allow access when asked).
 * It runs cbkRefresh now and then every 6 hours. If the (very large) workbook times out on a tab,
 * it retries that tab, and schedules one more full try 10 minutes later.
 */

var CBK = {
  base: 'https://centralbank.go.ke',
  ua: 'Mozilla/5.0 (compatible; NSE-Live-Sheet/1.0)',
  tables: [
    { key: 'tbills', tab: 'CBK_TBills', id: 16267, len: 160, head: ['Date', 'Issue No', 'Tenor (days)', 'Rate %'], dateCols: [0], textCols: [1] },
    { key: 'bonds', tab: 'CBK_Bonds', id: 15318, len: 120, head: ['Auction Date', 'Issue', 'ISIN', 'Tenor (years)', 'Amount (KES m)', 'Maturity', 'Coupon %', 'Yield %'], dateCols: [0, 5], textCols: [1, 2] },
    { key: 'cbr', tab: 'CBK_CBR', id: 15360, len: 60, head: ['Date', 'Central Bank Rate %'], dateCols: [0] },
    { key: 'inflation', tab: 'CBK_Inflation', id: 15329, len: 60, monthly: true, head: ['Month', 'Annual average %', '12-month %'] },
    { key: 'bankRates', tab: 'CBK_BankRates', id: 16369, len: 60, monthly: true, head: ['Month', 'Deposit %', 'Savings %', 'Lending %', 'Overdraft %'] },
    { key: 'remittances', tab: 'CBK_Remittances', id: 15312, len: 36, monthly: true, head: ['Month', 'North America', 'Europe', 'Rest of world', "Total (USD '000)"] },
    { key: 'gdpQuarterly', tab: 'CBK_GDP', id: 38909, len: 16, quarterly: true, keep: 4, head: ['Quarter', 'GDP at market prices (KES m)', 'Real growth %'] },
    { key: 'trade', tab: 'CBK_Trade', id: 15357, len: 36, monthly: true, head: ['Month', 'Commercial imports', 'Government imports', 'Total imports', 'Domestic exports', 'Re-exports', 'Total exports', 'Trade balance (KES m)'] }
  ]
};
var CBK_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

function cbkRefresh() {
  var ss = SpreadsheetApp.getActive();
  var log = [], failed = 0;
  var lock = LockService.getDocumentLock();
  CBK.tables.forEach(function (t) {
    try {
      var rows = cbkFetchTable_(t);
      if (!rows.length) throw new Error('no rows');
      cbkRetry_(function () { cbkWrite_(ss, t.tab, t.head, rows); }, lock);
      log.push(t.tab + ' ' + rows.length);
    } catch (e) { failed++; log.push(t.tab + ' FAILED: ' + e.message); }
  });
  try { var n = cbkFx_(ss, lock); log.push('CBK_FX ' + n); } catch (e) { failed++; log.push('CBK_FX FAILED: ' + e.message); }
  // the workbook is very large and busy (the live tick writes every minute): try again soon if anything failed
  if (failed) cbkRetryLater_(); else cbkClearRetry_();
  console.log(log.join(' | '));
  return log;
}

// Write one tab at a time: wait for the live tick's lock, flush, and retry a timeout up to 4 times.
function cbkRetry_(fn, lock) {
  var last;
  for (var i = 0; i < 4; i++) {
    var got = false;
    try {
      got = lock.tryLock(60000);
      fn();
      SpreadsheetApp.flush();
      return;
    } catch (e) { last = e; Utilities.sleep(4000 * (i + 1)); }
    finally { if (got) lock.releaseLock(); }
  }
  throw last;
}
function cbkRetryLater_() {
  cbkClearRetry_();
  ScriptApp.newTrigger('cbkRefresh').timeBased().after(10 * 60 * 1000).create();
}
function cbkClearRetry_() {
  // keep the 6-hourly trigger (its id is saved by cbkInstallTrigger); remove one-off retries
  var keep = PropertiesService.getScriptProperties().getProperty('CBK_TRIGGER_ID');
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'cbkRefresh' && t.getUniqueId() !== keep) ScriptApp.deleteTrigger(t); });
}

function cbkPost_(payload) {
  var r = UrlFetchApp.fetch(CBK.base + '/wp-admin/admin-ajax.php', {
    method: 'post', payload: payload, muteHttpExceptions: true, followRedirects: true,
    headers: { 'User-Agent': CBK.ua, 'Accept': 'application/json' }
  });
  if (r.getResponseCode() !== 200) throw new Error('HTTP ' + r.getResponseCode());
  return JSON.parse(r.getContentText());
}

function cbkFetchTable_(t) {
  var p = { action: 'statistics_datatable', post_id: String(t.id), draw: '1', start: '0', length: String(t.len), 'order[0][column]': '0', 'order[0][dir]': 'desc' };
  if (t.monthly || t.quarterly) { p['order[1][column]'] = '1'; p['order[1][dir]'] = 'desc'; }
  var j = cbkPost_(p);
  if (!j || !j.data) throw new Error('no data');
  var out = j.data.map(function (r) {
    r = r.map(cbkStrip_);
    var row;
    if (t.monthly) { var mi = CBK_MONTHS.indexOf(String(r[1]).toLowerCase()); if (mi < 0) return null; row = [r[0] + '-' + ('0' + (mi + 1)).slice(-2)].concat(r.slice(2)); }
    else if (t.quarterly) row = [r[0] + '-' + r[1]].concat(r.slice(2));
    else row = r.slice();
    (t.dateCols || []).forEach(function (c) { row[c] = cbkIso_(row[c]); });
    row = row.slice(0, t.head.length);
    return row.map(function (v, i) {
      if (i === 0 || (t.dateCols || []).indexOf(i) >= 0 || (t.textCols || []).indexOf(i) >= 0) return String(v);
      var n = parseFloat(String(v).replace(/,/g, ''));
      return isFinite(n) ? n : '';
    });
  }).filter(function (r) { return r && r[0]; });
  out.sort(function (a, b) { return a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0; });
  return out;
}

function cbkFx_(ss, lock) {
  var page = UrlFetchApp.fetch(CBK.base + '/exchange-rates/', { muteHttpExceptions: true, headers: { 'User-Agent': CBK.ua } }).getContentText();
  var m = /forexData\s*=\s*\{[^}]*"nonce":"([a-f0-9]+)"/.exec(page);
  if (!m) throw new Error('nonce not found (page did not load)');
  var j = cbkPost_({ action: 'forex_get_rates_frontend_table', nonce: m[1], draw: '1', start: '0', length: '120', 'order[0][column]': '0', 'order[0][dir]': 'desc', 'columns[0][data]': 'rate_date', 'columns[1][data]': 'currency_name', 'columns[2][data]': 'exchange_rate' });
  var rows = (j.data || []).map(function (r) {
    var at = r.DT_RowAttr || {};
    return { date: at['data-date'] || cbkIso_(cbkStrip_(r.rate_date)), code: at['data-currency'] || '', name: cbkStrip_(r.currency_name), rate: parseFloat(cbkStrip_(r.exchange_rate).replace(/,/g, '')) };
  }).filter(function (r) { return r.date && isFinite(r.rate); });
  var days = rows.map(function (r) { return r.date; }).filter(function (d, i, a) { return a.indexOf(d) === i; }).sort().reverse();
  if (!days.length) throw new Error('no rates');
  var prev = {}; rows.filter(function (r) { return r.date === days[1]; }).forEach(function (r) { prev[r.code || r.name] = r.rate; });
  var out = rows.filter(function (r) { return r.date === days[0]; }).map(function (r) {
    var p = prev[r.code || r.name];
    return [r.date, r.code, cbkTitle_(r.name), r.rate, p || '', p ? Math.round((r.rate / p - 1) * 1e6) / 1e4 : ''];
  });
  cbkRetry_(function () { cbkWrite_(ss, 'CBK_FX', ['Date', 'Code', 'Currency', 'Rate', 'Previous', 'Change %'], out); }, lock || LockService.getDocumentLock());
  return out.length;
}

function cbkWrite_(ss, name, head, rows) {
  var sh = ss.getSheetByName(name) || ss.insertSheet(name, ss.getNumSheets());
  var width = head.length;
  var data = [head].concat(rows.map(function (r) { while (r.length < width) r.push(''); return r.slice(0, width); }));
  // whole block as text-or-number in one call; text columns stay text so "2026-12" or "2,713" are not converted
  var fmt = data.map(function (r, ri) { return r.map(function (v, c) { return ri === 0 || typeof rows[0][c] === 'string' ? '@' : 'General'; }); });
  var rng = sh.getRange(1, 1, data.length, width);
  rng.setNumberFormats(fmt).setValues(data);
  var extra = sh.getLastRow() - data.length;
  if (extra > 0) sh.getRange(data.length + 1, 1, extra, width).clearContent();
  if (sh.getFrozenRows() !== 1) { sh.setFrozenRows(1); sh.getRange(1, 1, 1, width).setFontWeight('bold'); }
}

function cbkStrip_(s) { return String(s == null ? '' : s).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\u2014/g, '').trim(); }
function cbkIso_(s) { var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(s)); return m ? m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) : String(s); }
function cbkTitle_(s) { return String(s).toLowerCase().replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); }).replace(/\bUs\b/, 'US').replace(/\bUae\b/, 'UAE').replace(/\bKes\b/, 'KES'); }

/** Run once: refresh now and every 6 hours. Safe to run again (replaces its own trigger). */
function cbkInstallTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'cbkRefresh') ScriptApp.deleteTrigger(t); });
  var t = ScriptApp.newTrigger('cbkRefresh').timeBased().everyHours(6).create();
  PropertiesService.getScriptProperties().setProperty('CBK_TRIGGER_ID', t.getUniqueId());
  return cbkRefresh();
}
