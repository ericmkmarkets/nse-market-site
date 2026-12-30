/**
 * RefBackup.gs v1 (2026-12-30): the sheet's second price source.
 *
 * DigiTrader stays first. When tick_ cannot get prices from it (feed error or login lock), the views below show
 * Refinitiv's prices from Ref_Prices (written by the laptop about every 5 minutes, 09:25-15:10, and after the close).
 * Those are DELAYED (Workspace marks every Nairobi share "/d"), so the views switch only once Refinitiv is ahead of
 * DigiTrader's last good pull; until then the older DigiTrader prices are still the fresher ones.
 * They go back to DigiTrader at its next good pull. The source and its time are always written next to the prices.
 *
 * Writes ONLY: Live_Prices, Market_View, the grey Watchlist / Portfolio columns, Dashboard D8:D9.
 * NEVER writes Raw_Tables, the Hist_ tabs, the trade tape, Dashboard A:C or the site's price cache. The public website
 * reads those, and Refinitiv prices are for the sheet only.
 */
var BK = {
  TAB: 'Live_Prices',
  ALIAS: { KQNA: 'KQ', KUR: 'KURV' },     // Refinitiv ticker -> the sheet's ticker
  DELAY_MIN: 15,                          // assumed Refinitiv delay (the usual exchange delay; measure it in trading hours)
  OLD_MIN: 15,                            // older than this in trading hours = the laptop has stopped sending
  MIN_ROWS: 20                            // fewer prices than this = a half-written tab, wait for the next minute
};

function bkStampMs_(v) {
  if (v instanceof Date) return v.getTime();
  var m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})/.exec(String(v || ''));
  return m ? new Date(m[1] + 'T' + m[2] + ':00+03:00').getTime() : NaN;
}

/** Nearest NSE price step (0.01 under 10, 0.05 under 50, 0.25 above): undoes the rounding of the change %. */
function bkTick_(x) { var t = x < 10 ? 0.01 : x < 50 ? 0.05 : 0.25; return Math.round(Math.round(x / t) * t * 100) / 100; }

/** Ref_Prices as {SYM: {last, chg, prev, vol, ...}} plus the time it was sent. Null when there is nothing usable. */
function bkRead_() {
  var sh = ss_().getSheetByName('Ref_Prices'); if (!sh || sh.getLastRow() < 2) return null;
  var g = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues(), h = g[0].map(String);
  var c = { s: h.indexOf('Symbol'), l: h.indexOf('Last'), p: h.indexOf('Change %'), v: h.indexOf('Volume'), t: h.indexOf('Timestamp EAT'), d: h.indexOf('Trade time EAT') };
  if (c.s < 0 || c.l < 0 || c.p < 0 || c.t < 0) return null;
  var q = {}, ms = NaN, n = 0, trade = NaN;
  g.slice(1).forEach(function (r) {
    var s = String(r[c.s] || '').trim().toUpperCase(), last = num_(r[c.l]), chg = num_(r[c.p]), t = bkStampMs_(r[c.t]);
    if (!s || !(last > 0)) return;
    if (isFinite(t) && !(t < ms)) ms = t;
    var d = c.d >= 0 ? bkStampMs_(r[c.d]) : NaN; if (isFinite(d) && !(d < trade)) trade = d;
    q[BK.ALIAS[s] || s] = { trade: d, name: '', last: last, chg: chg, prev: isFinite(chg) && chg > -100 ? bkTick_(last / (1 + chg / 100)) : NaN, vol: c.v >= 0 ? num_(r[c.v]) : NaN };
    n++;
  });
  return n >= BK.MIN_ROWS && isFinite(ms) ? { q: q, ms: ms, trade: trade } : null;
}

function bkNote_(text, bad) {
  sheet_(CFG.SHEETS.DASH).getRange('D8:D9').setValues([['Prices shown in ' + BK.TAB + ' and ' + UPG.MKT + ':'], [text]]).setFontColor(bad ? '#C00000' : CFG.PRIMARY).setFontFamily(CFG.FONT).setFontSize(CFG.FONT_SIZE);
}

function bkList_(q, source, note, own) {
  var sect = upgSectorMap_(), syms = Object.keys(q).sort();
  render_(sheet_(BK.TAB), [
    { type: 'band', title: 'LIVE PRICES - source: ' + source },
    { type: 'text', lines: [note] },
    { type: 'table', title: 'All shares', headers: ['Symbol', 'Sector', 'Last price', 'Change %', 'Prev close', 'Volume', 'Source'], vary: true,
      rows: syms.map(function (s) { var x = q[s]; return [s, sect[s] || '', upgR2_(x.last), upgR2_(x.chg), upgR2_(x.prev), isFinite(x.vol) ? x.vol : '', x.src || own]; }) }
  ], {});
}

/** After every good DigiTrader pull. */
function bkMain_(tables, now) {
  var q = upgQuotes_(tables); if (!Object.keys(q).length) return;
  var back = P_().getProperty('BK_ON'); if (back) { P_().deleteProperty('BK_ON'); log_('INFO', 'DigiTrader is back: prices come from it again.'); }
  bkList_(q, 'DigiTrader (main), ' + now.label, 'If DigiTrader stops, this tab and ' + UPG.MKT + ' switch to Refinitiv by themselves.', 'DigiTrader');
  bkNote_('DigiTrader, ' + now.label, false);
}

/** When DigiTrader gave nothing. Returns one sentence for the alert e-mail. */
function bkShow_(now, open) {
  var r = bkRead_(), p = P_(), day = function (ms) { return nowEAT_(new Date(ms)).key; }, lab = function (ms) { return nowEAT_(new Date(ms)).label.slice(0, 16) + ' EAT'; };
  var m = /(\d{4}-\d{2}-\d{2} \d{2}:\d{2})(:\d{2})? EAT/.exec(String(sheet_(CFG.SHEETS.RAW).getRange('A1').getValue())), dtMs = m ? bkStampMs_(m[1]) : 0, dtLabel = m ? m[1] + ' EAT' : 'an unknown time';
  // Refinitiv counts only if sent today, ahead of DigiTrader's last good pull, and (where trade times are given) with a trade today.
  if (!r || day(r.ms) !== now.key || r.ms - BK.DELAY_MIN * 60000 <= dtMs || (isFinite(r.trade) && day(r.trade) !== now.key)) {
    var on = /^(\d+)\|/.exec(p.getProperty('BK_ON') || '');      // Refinitiv is on screen already (the tab is being rewritten, or it is the next morning): leave it
    if (on) return 'The sheet still shows Refinitiv prices fetched ' + lab(Number(on[1])) + '.';
    if (p.getProperty('BK_ON') !== 'none' + dtMs) { p.setProperty('BK_ON', 'none' + dtMs); bkNote_('DigiTrader, last good pull ' + dtLabel + '. Refinitiv has nothing newer yet.', true); }
    return 'The sheet still shows the last DigiTrader prices (' + dtLabel + '), because Refinitiv has nothing newer yet.';
  }
  var old = open && Date.now() - r.ms > BK.OLD_MIN * 60000, sig = r.ms + '|' + old;
  var source = 'Refinitiv (backup, delayed), fetched ' + lab(r.ms) + (isFinite(r.trade) ? ', newest trade ' + lab(r.trade).slice(11) : '') + (old ? ' - OLD: the laptop has stopped sending' : '');
  var said = 'The sheet now shows Refinitiv prices in ' + BK.TAB + ' and ' + UPG.MKT + ' (delayed, fetched ' + lab(r.ms) + '). The website does not use them.';
  if (p.getProperty('BK_ON') === sig) return said;              // already on screen
  if (!/^\d+\|/.test(p.getProperty('BK_ON') || '')) log_('INFO', 'DigiTrader gave no prices: the sheet shows Refinitiv instead (fetched ' + lab(r.ms) + ').');

  var dt = upgQuotes_(pdfReadTables_(CFG.SHEETS.RAW));
  Object.keys(r.q).forEach(function (s) { var x = r.q[s]; if (isFinite(x.trade) && day(x.trade) !== now.key) { if (isFinite(x.chg)) x.chg = 0; x.prev = NaN; x.vol = 0; } });   // no trade today: the move and volume belong to an earlier day
  var q = {}, known = Object.keys(dt), gone = [];
  Object.keys(r.q).forEach(function (s) { if (!known.length || dt[s]) q[s] = r.q[s]; });        // the sheet's own counters only
  known.forEach(function (s) { if (!q[s] && dt[s].last > 0) { gone.push(s); q[s] = { name: '', last: dt[s].last, chg: NaN, prev: NaN, vol: NaN, src: 'DigiTrader ' + dtLabel }; } });
  bkList_(q, source, gone.length ? 'Not on Refinitiv, so they keep their last DigiTrader price: ' + gone.join(', ') + '.' : 'DigiTrader is not answering.', 'Refinitiv');
  safe_('Market_View (backup)', function () {
    var B = upgMarketBlocks_([], q, ''); B[0].title = 'MARKET & SECTOR VIEW - source: ' + source;
    // The blocks of this tab are Google Sheets Tables at fixed rows: keep one row for every sector DigiTrader fills, or the write fails.
    var sect = upgSectorMap_(), tab = B.filter(function (b) { return /^Sectors/.test(b.title); })[0], have = {};
    tab.rows.forEach(function (x) { have[x[0]] = 1; });
    known.forEach(function (s) { var k = sect[s] || 'Unclassified (add to Sectors tab)'; if (isFinite(dt[s].chg) && !have[k]) { have[k] = 1; tab.rows.push([k, 0, 0, 0, '', 'Not on Refinitiv', '']); } });
    render_(sheet_(UPG.MKT), B, {}); SpreadsheetApp.flush();
  });
  safe_('Portfolio (backup)', function () { upgPortfolio_(q); });
  safe_('Watchlist (backup)', function () {
    var f = old ? [] : upgWatchlist_(q, now); if (!f.length) return;
    MailApp.sendEmail(CFG.ALERT_EMAILS, '[NSE Dashboard] Watchlist: ' + f.length + ' alert(s)', f.join('\n') + '\n\nPrices: ' + source + '. Each alert is sent once per counter per day.');
    log_('MAIL', 'Watchlist alerts (backup prices): ' + f.join(' | '));
  });
  bkNote_(source, true);
  p.setProperty('BK_ON', sig);
  return said;
}
/** Editor: do it now, at any hour (used to check the switch outside trading hours). */
function bkSwitchNow() { P_().deleteProperty('BK_ON'); console.log(bkShow_(nowEAT_(), false)); }
