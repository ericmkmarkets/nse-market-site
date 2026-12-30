/**
 * TapeArchive.gs: keeps the trade-by-trade tab (An_Live_Trades) of the "Live NSE Data v1" sheet from filling the workbook.
 *
 * Every finished month is copied to a spreadsheet of its own, "NSE live trades 2026-11", with the same ten columns. The copy is
 * then read back and compared with the original, block by block. The live tab, and everything that reads it, stays as it is.
 *
 * Nothing is removed from the live tab until its owner says so once: tapeAllowClearing (it asks) or the script property
 * TAPE_MAY_CLEAR = yes. From then on a month is removed when its copy has been checked again and it ended KEEP_DAYS or more ago.
 *
 * Setup (once): add this file to the sheet's script project, save, pick tapeInstall, Run. It then looks once a night at about
 * 22:00 EAT and carries on by itself when one run is too short. Months already copied are in the script property TAPE_MONTHS.
 */
var TA = { tab: 'An_Live_Trades', cols: 10, block: 10000, budgetMs: 240 * 1000, KEEP_DAYS: 45, zone: 'Africa/Nairobi', name: 'NSE live trades ' };

function tapeInstall() {
  taStop_('tapeArchive');
  ScriptApp.newTrigger('tapeArchive').timeBased().everyDays(1).atHour(22).inTimezone(TA.zone).create();
  return tapeArchive();
}
function tapeArchive() {
  var t0 = Date.now(), P = PropertiesService.getScriptProperties(), lock = LockService.getUserLock(), out = []; // its own lock: the live prices do not wait for it
  if (!lock.tryLock(1000)) return ['already running'];
  try {
    taStop_('tapeArchiveMore');
    var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName(TA.tab); if (!sh || sh.getLastRow() < 2) return ['no trades'];
    var done = JSON.parse(P.getProperty('TAPE_MONTHS') || '{}'), months = taMonths_(sh), now = taMonth_(new Date());
    for (var i = 0; i < months.length; i++) {
      var m = months[i]; if (m.month >= now) continue;
      var d = done[m.month]; if (d && d.checked && (d.cleared || d.rows === m.rows)) continue;
      if (!d) d = done[m.month] = { id: taFile_(ss, m.month), copied: 0 };
      if (d.checked && d.rows !== m.rows) { d.checked = false; d.copied = Math.min(d.copied, m.rows); d.passed = 0; } // trades came in late
      if (!taCopy_(ss, sh, m, d, t0, function () { P.setProperty('TAPE_MONTHS', JSON.stringify(done)); })) {
        ScriptApp.newTrigger('tapeArchiveMore').timeBased().after(60 * 1000).create(); out.push(m.month + ': ' + d.copied + ' of ' + m.rows + ' copied, ' + (d.passed || 0) + ' checked, carrying on'); break;
      }
      out.push(m.month + ': ' + m.rows + ' trades copied and checked');
    }
    if (P.getProperty('TAPE_MAY_CLEAR') === 'yes' && Date.now() - t0 < TA.budgetMs / 2) out = out.concat(taClear_(ss, sh, done, P));
    return out.length ? out : ['nothing new'];
  } finally { lock.releaseLock(); if (out.length) taLog_(out.join('. ')); }
}
function tapeArchiveMore() { return tapeArchive(); }

/** Menu or editor: lets checked months be removed from the live tab, now and every month from here on. */
function tapeAllowClearing() {
  var ui; try { ui = SpreadsheetApp.getUi(); } catch (e) { ui = null; }
  if (ui && ui.alert('Remove old months from the live tab?', 'Each month is removed only after its copy has been compared with it, and at least ' + TA.KEEP_DAYS + ' days after it ended. The copies stay in your Drive.', ui.ButtonSet.YES_NO) !== ui.Button.YES) return 'left as it was';
  PropertiesService.getScriptProperties().setProperty('TAPE_MAY_CLEAR', 'yes'); return 'allowed';
}

/** The months in the tab, oldest first: { month, from (row), rows }. Trades are added in the order they are seen, so a month is one block. */
function taMonths_(sh) {
  var last = sh.getLastRow(), out = [];
  for (var r = 2; r <= last; r += 50000) sh.getRange(r, 1, Math.min(50000, last - r + 1), 1).getValues().forEach(function (v, i) {
    var m = v[0] instanceof Date ? taMonth_(v[0]) : /^\d{4}-\d\d/.test(v[0]) ? String(v[0]).slice(0, 7) : '', p = out[out.length - 1];
    if (!p || (m && m !== p.month)) out.push({ month: m, from: r + i, rows: 1 }); else p.rows++;
  });
  out.forEach(function (x, i) { if (!x.month || (i && x.month <= out[i - 1].month)) throw new Error('the trades are not in order of time near row ' + x.from + ', so nothing was copied'); });
  return out;
}
function taFile_(ss, month) {
  var dst = SpreadsheetApp.create(TA.name + month); dst.setSpreadsheetTimeZone(ss.getSpreadsheetTimeZone()); dst.getSheets()[0].setName(TA.tab); return dst.getId();
}
/** Copies block by block, then reads both sides again and compares. False when the time is up; what is done is remembered. */
function taCopy_(ss, sh, m, d, t0, save) {
  var to = SpreadsheetApp.openById(d.id).getSheetByName(TA.tab);
  if (to.getMaxColumns() > TA.cols) to.deleteColumns(TA.cols + 1, to.getMaxColumns() - TA.cols);
  if (to.getMaxRows() < m.rows + 1) to.insertRowsAfter(to.getMaxRows(), m.rows + 1 - to.getMaxRows());
  if (!d.copied) { to.getRange(1, 1, 1, TA.cols).setValues(sh.getRange(1, 1, 1, TA.cols).getValues()).setFontWeight('bold'); to.setFrozenRows(1); }
  while (d.copied < m.rows) {
    if (Date.now() - t0 > TA.budgetMs) { save(); return false; }
    var n = Math.min(TA.block, m.rows - d.copied), a = sh.getRange(m.from + d.copied, 1, n, TA.cols), v = a.getValues();
    // text stays text: without this the sheet would turn "2026-11-17 09:31" into a date
    var f = a.getNumberFormats().map(function (row, i) { return row.map(function (x, j) { return typeof v[i][j] === 'string' && v[i][j] !== '' ? '@' : x === '@' ? 'General' : x; }); });
    to.getRange(2 + d.copied, 1, n, TA.cols).setNumberFormats(f).setValues(v); d.copied += n; d.passed = Math.min(d.passed || 0, d.copied - n); save();
  }
  SpreadsheetApp.flush();
  while ((d.passed || 0) < m.rows) {
    if (Date.now() - t0 > TA.budgetMs) { save(); return false; }
    var k = Math.min(TA.block, m.rows - (d.passed || 0));
    if (!taSame_(sh.getRange(m.from + (d.passed || 0), 1, k, TA.cols), to.getRange(2 + (d.passed || 0), 1, k, TA.cols))) { d.copied = d.passed || 0; d.tries = (d.tries || 0) + 1; save(); if (d.tries > 3) throw new Error(m.month + ': the copy differs from the tab near row ' + (m.from + d.copied)); return taCopy_(ss, sh, m, d, t0, save); }
    d.passed = (d.passed || 0) + k; save();
  }
  if (to.getLastRow() !== m.rows + 1) throw new Error(m.month + ': the copy has ' + (to.getLastRow() - 1) + ' trades, the tab ' + m.rows);
  d.rows = m.rows; d.checked = true; delete d.tries; save(); return true;
}
function taSame_(a, b) {
  var key = function (v) { return JSON.stringify(v.map(function (r) { return r.map(function (x) { return x instanceof Date ? 'd' + x.getTime() : x; }); })); };
  return key(a.getValues()) === key(b.getValues());
}
/** Removes the oldest checked month, one a night. The live prices wait while it happens (same lock), and the copy is compared once more. */
function taClear_(ss, sh, done, P) {
  var m = taMonths_(sh)[0], d = m && done[m.month]; if (!d || !d.checked || d.rows !== m.rows) return [];
  var p = m.month.split('-').map(Number); if (Date.now() - Date.UTC(p[0], p[1], 1) < TA.KEEP_DAYS * 864e5 || m.month >= taMonth_(new Date())) return [];
  var to = SpreadsheetApp.openById(d.id).getSheetByName(TA.tab);
  for (var i = 0; i < m.rows; i += TA.block) { var n = Math.min(TA.block, m.rows - i); if (!taSame_(sh.getRange(m.from + i, 1, n, TA.cols), to.getRange(2 + i, 1, n, TA.cols))) throw new Error(m.month + ': the copy no longer matches, so nothing was removed'); }
  var lock = LockService.getScriptLock(); if (!lock.tryLock(20000)) return ['the live prices were busy, trying again tomorrow'];
  try {
    if (taMonth_(sh.getRange(m.from, 1).getValue()) !== m.month || taMonth_(sh.getRange(m.from + m.rows - 1, 1).getValue()) !== m.month) throw new Error('the tab changed while checking, so nothing was removed');
    if (sh.getLastRow() === m.from + m.rows - 1) return []; // never empty the tab
    P.deleteProperty('TAPE_DAY_START'); sh.deleteRows(m.from, m.rows); SpreadsheetApp.flush();
    d.cleared = Utilities.formatDate(new Date(), TA.zone, 'yyyy-MM-dd'); P.setProperty('TAPE_MONTHS', JSON.stringify(done));
  } finally { lock.releaseLock(); }
  return [m.month + ': ' + m.rows + ' trades removed from the live tab, copy checked'];
}
/** Kenya is three hours ahead of UTC all year. Worked out here because Utilities.formatDate takes about a millisecond a call, minutes for a full tab. */
function taMonth_(d) { return new Date(d.getTime() + 3 * 3600000).toISOString().slice(0, 7); }
function taStop_(fn) { ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === fn) ScriptApp.deleteTrigger(t); }); }
function taLog_(s) { if (typeof log_ === 'function') log_('INFO', 'Trade archive: ' + s); else console.log(s); }
