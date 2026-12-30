/**
 * OfficialClose.gs - v1.4 (30 Dec 2026, evening: offSync no longer asks Google for every column's date; v1.3 waits an hour longer from 4 Jan; Idd and other expected holidays; v1.2 adds a trading day the 15:20 archive missed; v1.1 rebuilt Indicators after corrections)
 * Official NSE closing data for the "Live NSE Data v1" workbook.
 *
 * WHY   DigiTrader shows the LAST TRADE. The official NSE close is the day's volume-weighted average price
 *       (turnover / shares, rounded to the price tick; under 100 shares the previous close stands).
 *       The NSE publishes it in the Daily Price List, about 40 minutes after the market closes. The website's
 *       robot reads that list and saves the numbers in OFF_CFG.URL; this file brings them into the workbook.
 * WHAT  - offSync        : corrects Hist_Price, Hist_Volume and Hist_ChangePct for every day the lists cover
 *                          (from 10 Dec 2026), hourly on weekdays. Only cells that differ are changed.
 *                          A day with no column at all (login locked, 28 and 29 Dec 2026) gets one, in date order.
 *       - offDay_(key)   : official day record for the PDF report (NSE_Market_PDF_Report.gs v6.4).
 *       - offRetryPdf    : tries the daily PDF again every 10 minutes while the list is not out yet.
 *       - trading hours  : from 4 Jan 2027 the NSE closes at 16:00; close, archive and labels move one hour.
 * SETUP Paste as a new script file, save, run offSetup once.
 * It never touches RefBridge, the tape, the credentials or the script lock.
 */
var OFF_CFG = {
  URL: 'https://ericmkmarkets.github.io/nse-market-site/data/official.json',
  FROM: '2026-12-10',                 // earlier history came from Refinitiv, which already holds official closes
  WAIT_UNTIL_MIN: 17 * 60 + 10,       // the PDF waits for the list until 17:10 EAT (an hour later with the 16:00 close), then goes out marked provisional
  // Dates that wait for a gazette notice (same list as site/assets/js/nse-days.js; add the next year's every December).
  // The market counts as open on them until DigiTrader shows no trade of the day by QUIET_FROM_MIN.
  EXPECTED: { '2027-03-09': 'Idd-ul-Fitr', '2027-03-10': 'Idd-ul-Fitr', '2027-05-17': 'Idd-ul-Adha', '2027-08-10': 'General election' },
  QUIET_FROM_MIN: 10 * 60 + 30,
  LONG_DAY_FROM: '2027-01-04'         // first session with a 16:00 close
};

/* ------------------------------- the data ---------------------------------- */
var OFF_STORE_ = null;
function offStore_(fresh) {
  if (OFF_STORE_ && !fresh) return OFF_STORE_;
  try {
    var r = UrlFetchApp.fetch(OFF_CFG.URL + '?t=' + Date.now(), { muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) throw new Error('HTTP ' + r.getResponseCode());
    var j = JSON.parse(r.getContentText()); if (!j || !j.days) throw new Error('unexpected content');
    OFF_STORE_ = j;
  } catch (e) { log_('WARN', 'Official closes not available: ' + e.message); if (!OFF_STORE_) OFF_STORE_ = { days: {} }; }
  return OFF_STORE_;
}
/** {rows:{SYM:[close, prev, high, low, volume, flag]}, idx, mcapBn, turnover, ...} once that day's price list has been read; else null. */
function offDay_(key) {
  var d = offStore_().days[key];
  return d && d.url && d.rows && Object.keys(d.rows).length >= 45 ? d : null;
}
function offDays_() { return Object.keys(offStore_().days).filter(function (d) { return d >= OFF_CFG.FROM && offDay_(d); }).sort(); }

/* ----------------------------- history sheets ------------------------------ */
/** Time trigger (hourly) and safe to run by hand. Returns a short status. */
function offSync() {
  var n = nowEAT_(), days = offDays_();
  if (!days.length) return 'no official days yet';
  var ended = days.filter(function (d) { return d < n.key || n.mins >= 18 * 60 + 5; }), added = [];   // the script's own archive may still run until 18:00
  var out = [
    [CFG.SHEETS.HP, function (r) { return r[0]; }, 0.0001],
    [CFG.SHEETS.HV, function (r) { return typeof r[4] === 'number' ? r[4] : null; }, 0.5],
    [CFG.SHEETS.HC, function (r) { return r[0] > 0 && r[1] > 0 ? r[0] / r[1] - 1 : null; }, 0.000001]
  ].map(function (x) {
    offAdd_(x[0], ended).forEach(function (d) { if (added.indexOf(d) < 0) added.push(d); });
    return offFix_(x[0], days, x[1], x[2]);                                // fills the new columns too
  });
  if (added.length) log_('INFO', 'Trading days missing from the history sheets, added from the NSE price lists: ' + added.join(', '));
  var total = out.reduce(function (s, x) { return s + x.cells; }, 0);
  var msg = 'Official closes ' + days[0] + ' to ' + days[days.length - 1] + ': ' + out.map(function (x) { return x.name + ' ' + x.cells; }).join(', ') + ' cells corrected.';
  if (total) {
    log_('INFO', msg);
    // The 15:20 archive built the Indicators tab from last trades; build it again from the corrected closes.
    try { if (typeof upgRefreshIndicators === 'function') upgRefreshIndicators(); } catch (e) { log_('WARN', 'Indicators after official closes: ' + e.message); }
  }
  return msg;
}
/** Day of a date in Kenya (three hours ahead of UTC all year). Utilities.formatDate takes about a millisecond a call: minutes for 4,000 columns on three tabs. */
function offKey_(d) { return new Date(d.getTime() + 3 * 3600000).toISOString().slice(0, 10); }
/** Gives every day in `days` that has no column an empty dated one, in date order. Returns the days added. */
function offAdd_(name, days) {
  var sh = ss_().getSheetByName(name), added = []; if (!sh) return added;
  var lc = sh.getLastColumn(); if (sh.getLastRow() < 2 || lc < 4 || String(sh.getRange(1, 2).getValue()).trim() !== 'Latest historical value') return added;
  var hdr = sh.getRange(1, 4, 1, lc - 3).getValues()[0]; if (!hdr.every(function (h) { return h instanceof Date; })) return added;
  var keys = hdr.map(offKey_);
  days.slice().sort().forEach(function (d) {
    if (keys.indexOf(d) >= 0 || d < keys[0]) return;
    var i = keys.length; while (i > 0 && keys[i - 1] > d) i--;             // goes after keys[i - 1], whose format it takes
    sh.insertColumnAfter(i + 3);
    sh.getRange(1, i + 3, sh.getLastRow(), 1).copyFormatToRange(sh, i + 4, i + 4, 1, sh.getLastRow());
    sh.getRange(1, i + 4).setValue(Utilities.parseDate(d, 'Africa/Nairobi', 'yyyy-MM-dd'));
    keys.splice(i, 0, d); added.push(d);
  });
  return added;
}
function offFix_(name, days, pick, tol) {
  var res = { name: name, cells: 0 }, sh = ss_().getSheetByName(name); if (!sh) return res;
  var lr = sh.getLastRow(), lc = sh.getLastColumn(); if (lr < 2 || lc < 4) return res;
  if (String(sh.getRange(1, 2).getValue()).trim() !== 'Latest historical value') { log_('WARN', name + ': layout not recognised, left alone.'); return res; }
  var want = {}; days.forEach(function (d) { want[d] = 1; });
  var hdr = sh.getRange(1, 4, 1, lc - 3).getValues()[0], syms = sh.getRange(2, 1, lr - 1, 1).getValues(), lastCol = 0;
  hdr.forEach(function (h, i) { if (h instanceof Date) lastCol = i + 4; });
  hdr.forEach(function (h, i) {
    if (!(h instanceof Date)) return;
    var day = offKey_(h); if (!want[day]) return;
    var rows = offDay_(day).rows, rg = sh.getRange(2, i + 4, lr - 1, 1), v = rg.getValues(), hit = 0;
    v.forEach(function (c, k) {
      var r = rows[String(syms[k][0] || '').trim().toUpperCase()]; if (!r) return;
      var x = pick(r); if (x === null || !isFinite(x)) return;
      var old = c[0] === '' || c[0] === null ? NaN : Number(c[0]);
      if (!isFinite(old) || Math.abs(old - x) > tol) { c[0] = x; hit++; }
    });
    if (!hit) return;
    rg.setValues(v); res.cells += hit;
    if (i + 4 === lastCol) sh.getRange(2, 2, lr - 1, 1).setValues(v);      // column B = latest historical value
  });
  return res;
}

/* -------------------------------- triggers --------------------------------- */
function offEnsureTrigger_() {
  var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'offSync'; });
  if (!has) ScriptApp.newTrigger('offSync').timeBased().everyHours(1).create();
}
/** Called by the report when the price list is not out yet: one more try in 10 minutes. */
function offRetryLater_() {
  offClearRetry_();
  ScriptApp.newTrigger('offRetryPdf').timeBased().after(10 * 60 * 1000).create();
}
function offClearRetry_() { ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'offRetryPdf') ScriptApp.deleteTrigger(t); }); }
function offRetryPdf() { offClearRetry_(); scheduledMarketPdf_(); }

/* ------------------------------ trading hours ------------------------------ */
/** The NSE closes at 16:00 from 4 Jan 2027 (15:00 before). Moves the close, the corrections window and the archive. */
function offHours_(key) {
  var h = key >= OFF_CFG.LONG_DAY_FROM ? 16 : 15;
  CFG.CLOSE = h * 60; CFG.CORRECTIONS_END = h * 60 + 15; CFG.ARCHIVE_FROM = h * 60 + 20;
  return h;
}
/** Minute of the day until which the report waits for the price list. */
function offWaitMin_(key) { return OFF_CFG.WAIT_UNTIL_MIN + (key >= OFF_CFG.LONG_DAY_FROM ? 60 : 0); }
/** True when the rest of this run should be skipped: an expected holiday and no trade dated today. Called by tick_ with the fresh tables.
 *  With a list of older trades only, the day is marked closed. With no list at all nothing is proven, but nothing is archived either
 *  (if the market did trade, offSync adds the day from the price list). */
function offQuiet_(now, tables, archiveDue) {
  if (!OFF_CFG.EXPECTED[now.key] || now.mins < OFF_CFG.QUIET_FROM_MIN) return false;
  var t = tables.filter(function (x) { return /live trades/i.test(x.name) && x.rows && x.rows.length; })[0], col = t ? t.headers.indexOf('Transaction Time') : -1;
  var days = col < 0 ? [] : t.rows.map(function (r) { return r[col] instanceof Date ? Utilities.formatDate(r[col], 'Africa/Nairobi', 'yyyy-MM-dd') : String(r[col]).slice(0, 10); }).filter(function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(d); });
  if (days.indexOf(now.key) >= 0) return false;
  if (!days.length) return !!archiveDue;
  P_().setProperty('QUIET_DAY', now.key);
  log_('INFO', OFF_CFG.EXPECTED[now.key] + ': no trades today, so the market counts as closed.');
  return true;
}
var OFF_BASE_STATE_ = null;
try {
  OFF_BASE_STATE_ = marketState_;
  marketState_ = function (now, manual, override) {
    var h = offHours_(now.key), idd = OFF_CFG.EXPECTED[now.key], quiet = idd && P_().getProperty('QUIET_DAY') === now.key;
    var st = OFF_BASE_STATE_(now, manual, override || quiet);
    if (quiet && !st.dayOpen) st.reason = 'Public holiday: ' + idd;
    if (h !== 15) st.phase = String(st.phase).replace(/15:00/g, h + ':00').replace(/15:20/g, h + ':20');
    return st;
  };
} catch (e) { OFF_BASE_STATE_ = null; }                                    // offSetup reports it

/** Run once after pasting (and any time as a check). */
function offSetup() {
  var L = [];
  offEnsureTrigger_();
  offStore_(true); L.push('Official days available: ' + (offDays_().join(', ') || 'none'));
  L.push(offSync());
  var st = marketState_({ key: '2027-01-04', y: 2027, dow: 1, mins: 15 * 60 + 30 }, {}, false);
  L.push(st.marketOpenNow ? 'Trading hours: 16:00 close from 4 Jan 2027 is ready.' : 'Trading hours: NOT ready. Move OfficialClose below Code in the file list, save, and run offSetup again.');
  offHours_(nowEAT_().key);
  L.push(typeof rptProvisional_ === 'function' ? 'PDF report: v6.4 found.' : 'PDF report: paste NSE_Market_PDF_Report.gs v6.4 too.');
  var msg = L.join('\n'); console.log(msg); log_('INFO', 'offSetup: ' + L.join(' | ')); return msg;
}
