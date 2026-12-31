/*******************************************************************************
 * NSE_Market_PDF_Report.gs  -  v8.2 "NSE Market Pulse" (2026-12-31)
 *
 * v8.2: faster (dates of trades by arithmetic, markets refreshed only when older than 20 minutes), the Log says how long each part took,
 * and a run that Google stops at six minutes is tried again ten minutes later. The first full trading day with five pages hit that limit.
 *
 * v8.1: a share with no DigiTrader price and no trade today shows its last NSE price, not Refinitiv's.
 *
 * v8.0: five pages instead of seven. The headline leads with the NASI and never cuts a name; turnover is compared with its
 * 20-session average; the days ahead (dividends, book closures, auctions, results) replace the list of exchanges; activity shares a page with
 * the second half of the sectors; world indices, commodities and crypto share one page. Market values and ratios missing from the
 * sheet are the site's last good ones (data/latest.json), with their date.
 *
 * v7.1: PDF and e-mail take the website's look (DESIGN.md there): paper, charcoal frame, one orange, a photograph per page,
 * Playfair Display, Libre Baskerville, Lora and Roboto, the day in one sentence. Sources are named once, under "About the data". Data code is the same as
 * v6.4, except that "most traded" and its shares now cover ordinary shares only, like the equity turnover figure.
 *
 * v6.4: after the close, prices, changes, volumes, index levels, market cap, turnover and deals are the OFFICIAL
 * ones from the NSE Daily Price List (OfficialClose.gs). The daily run waits for the list (10-minute retries until
 * 17:10 EAT, 18:10 from 4 Jan 2027); if it never comes, closes are worked out from the trade tape by the NSE rule and marked provisional.
 * "Equity turnover" now covers ordinary shares only. Report e-mail hooks (MailRelay.gs). 16:00 close from 4 Jan 2027.
 *
 * v6.3: indices whose feed still holds the previous close (NSE 20 / NSE 25 at 16:00) show that last published
 * change, muted and dated, instead of a blank / n/a (PDF tiles, e-mail table, summary text).
 *
 * v6.2: the e-mail that carries the PDF is now an HTML summary (colour-coded tables: indices, breadth,
 * turnover, movers, NASI drivers, most traded, sectors, beyond the NSE); plain text kept as fallback.
 *
 * v6.1: photos placed over the grid (IMAGE() gave #REF! in the export), taller rows for serif figures,
 * short company names, NASI/NSE 20/NSE 25 from nse.co.ke (tab NSE_Indices) so indices stay current without the laptop.
 *
 * An A4 PDF built automatically after every trading day and e-mailed:
 *   1. Market Pulse    - headline, index blocks with sparklines, totals, breadth bar, auto-written highlights, top gainers /
 *                        losers / most traded, index contributors, rates & FX, the days ahead, largest companies.
 *   2. Heatmap         - every listed counter as a tile coloured by its 1-week move (suspended counters flagged).
 *   3. Sectors         - price, d/d, w/w, weekly VWAP, 60-day range bar, YTD, P/E, dividend yield, weekly volume and turnover.
 *   4. Sectors, activity - the other sectors, last five sessions, asset classes, most traded of the week, foreign flows, sources.
 *   5. World           - indices, commodities and top coins; only when the Global_* or Mkt_* tabs exist.
 *
 * How it works (no manual step):
 *   - Trigger scheduledMarketPdf_ runs at ~16:00 and ~17:30 EAT (installed by itself).
 *     On a trading day, once the archive is done and the NSE price list is out, it builds the pages in a separate
 *     "report builder" spreadsheet (so the main workbook gets no new tabs), exports that
 *     file to PDF, saves it in Drive folder "NSE Market Reports" and e-mails it.
 *   - Daily per-counter volume / turnover / deals / VWAP come from the trade tape
 *     (An_Live_Trades) and are kept in the builder's hidden sheet data_daily. The first
 *     run rebuilds every past day in the tape (resumable if it runs out of time).
 *   - Index levels come from NSE_Indices (nse.co.ke, via MktFeeds.gs) or Ref_Indices (Refinitiv), kept in data_index,
 *     so sparklines grow by one point a day.
 *
 * Reads (never writes): Raw_Tables, Ref_Prices, Ref_Fundamentals, Ref_Indices, Sectors,
 * Macro, Hist_Price, Hist_Price_2005_Import, Global_* tabs, Mkt_* tabs, the trade tape.
 * Uses helpers from Code.gs (ss_, P_, log_, say_, num_, findCol_, nowEAT_, marketState_,
 * manualHolidays_, tick_, CFG) and Upgrades.gs (upgQuotes_, upgSeries_, upgSectorMap_, tapeSS_).
 * Keeps the function names Code.gs / Upgrades.gs call: pdfReadTables_, pdfSendNow_,
 * scheduledMarketPdf_, installMarketPdfTrigger_.
 * Informational only, not investment advice.
 ******************************************************************************/

/** Shared look, the website's light theme (DESIGN.md in the site's repository): paper, charcoal frame, one orange, photographs. */
const RPT_T = {
  char: '#17171A', umber: '#231D19', page: '#FCFAF6', tint: '#F3EDE2', line: '#DDD2BF', ink: '#17171A', mute: '#6A6359', railText: '#CFC7BA',
  cream: '#F3EDE2', orange: '#FF6B1A', brass: '#C8A96A',                                        // blocks: dark ink on these three, cream on umber
  accent: '#D9520B', link: '#B8430A', up: '#17704A', down: '#B8322A', upBg: '#DDEBDD', downBg: '#F6DDD6', flat: '#D8CDB9',
  // Sheets shows Playfair's own figures, which hang below the line, so figures that stand alone use Libre Baskerville
  title: 'Playfair Display', head: 'Libre Baskerville', text: 'Lora', font: 'Roboto',
  lh: { 'Playfair Display': 1.34, 'Libre Baskerville': 1.24, Lora: 1.28, Roboto: 1.18 },        // height of one line, in ems
  photos: 'https://ericmkmarkets.github.io/nse-market-site/assets/report/',                     // site/assets/report in the repository
  data: 'https://ericmkmarkets.github.io/nse-market-site/data/latest.json'                      // the site's own file: last good ratios, dates ahead
};
const PDF_REPORT_CFG = {
  SHEET: 'PDF_Market_Report',                 // legacy name, no longer created in the main workbook
  FOLDER: 'NSE Market Reports',
  BUILDER_NAME: 'NSE Market Pulse - report builder (auto, do not edit)',
  RECIPIENTS: '',                             // who always gets the scheduled PDF; keep the live script's own line when pasting
  EMAIL_SCHEDULED: true,                      // scheduled run also e-mails the PDF (false = Drive only)
  TIME_ZONE: 'Africa/Nairobi',
  RUN_HOURS: [16, 17],                        // daily triggers (EAT); the second is a retry
  RUN_UNTIL_MIN: 19 * 60,                     // never build after 19:00 EAT
  FONT: RPT_T.font,                           // the website's font; Hadassah Friedlaender is not a Google font, so Sheets can't render it
  MKT_STALE_MIN: 180,                         // Mkt_* data older than this is flagged in the PDF
  HEATMAP_BASIS: 'week',                      // 'week' (5 sessions, like the reference) or 'day'
  HEAT_CAP: 5,                                // tiles: beyond +/-5% = darkest shade
  SUSPENDED: ['ARM', 'BAMB', 'CABL', 'DCON', 'MSC', 'TCL'],   // known suspended counters (edit as NSE lifts/adds)
  ASSET_CLASS: { LAPR: 'REITs', ALP: 'REITs', TRFC: 'REITs', GLD: 'ETFs', SMWF: 'ETFs', WSAB: 'ETFs', DNTE: 'GDRs' },
  SECTOR_FALLBACK: {                          // used only when the Sectors tab has no entry
    LAPR: 'Real Estate Investment Trusts', ALP: 'Real Estate Investment Trusts', TRFC: 'Real Estate Investment Trusts',
    WSAB: 'Exchange Traded Funds', GLD: 'Exchange Traded Funds', SMWF: 'Exchange Traded Funds', DNTE: 'Global Depository Receipts',
    ARM: 'Construction & Allied', BAMB: 'Construction & Allied', CABL: 'Construction & Allied', DCON: 'Commercial & Services',
    MSC: 'Manufacturing & Allied', TCL: 'Investment', KURV: 'Investment', HBE: 'Commercial & Services', NBV: 'Commercial & Services',
    'KPLC-P4': 'Energy & Petroleum', 'KPLC-P7': 'Energy & Petroleum', SKL: 'Commercial & Services', QMRT: 'Commercial & Services'
  },
  TICKER_ALIAS: { KQNA: 'KQ', KUR: 'KURV' },  // other feeds' codes -> DigiTrader code (same counter listed twice otherwise)
  INDICES: [['NASI', 'NSE All Share Index'], ['NSE 20', 'NSE 20 Share Index'], ['NSE 25', 'NSE 25 Share Index'], ['NSE 10', 'NSE 10 Share Index']]
};

const RPT_C = {
  ink: RPT_T.ink, mute: RPT_T.mute, line: RPT_T.line, white: RPT_T.page, up: RPT_T.up, down: RPT_T.down,
  // heat map steps, 0 to cap: under 1/5, under 3/5, under the cap, the cap or more
  heat: { up: ['#CFE9D3', '#7CC592', '#268050', '#0B4F31'], down: ['#FAD3CA', '#F08D7C', '#CC3F31', '#7F1518'], flat: '#B4B4B4', susp: '#000000', nodata: '#E4E4E4' }
};
// colours of changes come from the cell font colour (palette), not from the number format
const RPT_NF = {
  pct: '"▲ "0.00%;"▼ "0.00%;0.00%',
  px: '#,##0.00', int: '#,##0', mn: '#,##0.00', bn: '#,##0.00', x1: '0.0"x"', pct1: '0.0%', bps: '"+"0.0;"−"0.0;0.0'
};

/* ============================== legacy helpers ============================== */
/** Kept: Upgrades.gs reads Raw_Tables through this. Title row, header row, rows until a blank row. */
function pdfReadTables_(sheetName) {
  const sh = ss_().getSheetByName(sheetName); if (!sh || sh.getLastRow() < 3) return [];
  const g = sh.getDataRange().getValues(), out = [];
  for (let r = 0; r < g.length - 2; r++) {
    const title = String(g[r][0] || '').trim(); if (!title) continue;
    const hr = g[r + 1] || [], last = hr.reduce(function (m, v, i) { return v !== '' && v !== null ? i : m; }, -1); if (last < 1) continue;
    const headers = hr.slice(0, last + 1).map(function (v) { return String(v || '').trim(); }), rows = []; let j = r + 2;
    while (j < g.length) { const row = g[j].slice(0, last + 1); if (row.every(function (v) { return v === '' || v === null; })) break; rows.push(row); j++; }
    if (rows.length) { out.push({ name: title.replace(/\s+\(\d+\s+rows?\)$/i, ''), headers: headers, rows: rows }); r = j; }
  }
  return out;
}
function pdfNum_(v) { const n = num_(v); return isNaN(n) ? NaN : n; }

/* ================================ triggers =================================== */
function installMarketPdfTrigger_() {
  const have = {};
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() !== 'scheduledMarketPdf_') return;
    have[t.getUniqueId()] = 1;
  });
  const n = Object.keys(have).length;
  if (n >= PDF_REPORT_CFG.RUN_HOURS.length) return;
  // keep the existing 16:00 trigger; add the missing ones
  PDF_REPORT_CFG.RUN_HOURS.slice(n).forEach(function (h) {
    ScriptApp.newTrigger('scheduledMarketPdf_').timeBased().everyDays(1).atHour(h).nearMinute(h === 16 ? 0 : 30).inTimezone(PDF_REPORT_CFG.TIME_ZONE).create();
  });
}

/** Time trigger. Builds, saves and e-mails once per trading day, after the archive. */
function scheduledMarketPdf_() {
  try { installMarketPdfTrigger_(); } catch (e) { log_('WARN', 'PDF trigger check: ' + e.message); }
  try { if (typeof mktEnsureTrigger_ === 'function') mktEnsureTrigger_(); } catch (e) { log_('WARN', 'Markets trigger check: ' + e.message); }
  try { if (typeof offEnsureTrigger_ === 'function') offEnsureTrigger_(); } catch (e) { log_('WARN', 'Official close trigger check: ' + e.message); }
  const n = nowEAT_(), p = P_();
  if (p.getProperty('PDF_DONE') === n.key) return;
  const old = p.getProperty('PDF_STAGE') || ''; if (p.getProperty('PDF_BUSY') && old.indexOf(n.key) === 0) log_('WARN', 'The last PDF run was stopped before it finished; seconds: ' + old.slice(11));
  if (n.mins > PDF_REPORT_CFG.RUN_UNTIL_MIN) return;
  const d = ss_().getSheetByName(CFG.SHEETS.DASH), st = marketState_(n, manualHolidays_(), d && d.getRange('B7').getValue() === true);
  if (!st.dayOpen) { log_('INFO', 'Scheduled PDF skipped: ' + st.reason); return; }
  if (p.getProperty('ARCHIVED') !== n.key) { try { tick_(true); } catch (e) { log_('WARN', 'PDF: tick before report failed: ' + e.message); } }
  if (p.getProperty('ARCHIVED') !== n.key && rptOff_(n.key)) log_('WARN', 'Scheduled PDF: ' + n.key + ' was not archived (feed down?). Building from the NSE price list.');
  else if (p.getProperty('ARCHIVED') !== n.key) {
    log_('WARN', 'Scheduled PDF waiting: ' + n.key + ' not archived yet (retry at the next PDF trigger).');
    if (rptWaits_(n)) offRetryLater_();
    return;
  }
  if (rptWaits_(n)) { log_('INFO', 'Scheduled PDF: the NSE price list for ' + n.key + ' is not out yet; next try in 10 minutes.'); offRetryLater_(); return; }
  if (Date.now() - Number(p.getProperty('PDF_BUSY') || 0) < 6 * 60000) return;         // another scheduled run is building it
  p.setProperty('PDF_BUSY', String(Date.now()));
  try { if (typeof offRetryLater_ === 'function') offRetryLater_(); } catch (e) { log_('WARN', 'PDF retry timer: ' + e.message); }   // if Google stops this run, the next one starts in ten minutes; after a good run it finds PDF_DONE and ends
  let f = null;
  try { f = exportMarketPdf_(n.key, 'scheduled'); } finally { p.deleteProperty('PDF_BUSY'); }
  if (!f) return;                                   // backfill still running; next trigger continues
  p.setProperty('PDF_DONE', n.key); p.setProperty('PDF_LAST_URL', f.getUrl());
  log_('INFO', 'Market PDF saved to Drive: ' + f.getName());
  if (PDF_REPORT_CFG.EMAIL_SCHEDULED) { if (typeof mpSendDaily_ === 'function') mpSendDaily_(f, n); else rptMail_(f, n); }
}

/* ---------------------------- official closes (v6.4) -------------------------- */
/** Official record of a day from the NSE Daily Price List (OfficialClose.gs), or null. Row = [close, prev, high, low, volume, flag]. */
function rptOff_(key) { return typeof offDay_ === 'function' ? offDay_(key) : null; }
/** True while the scheduled report should still wait for today's official list. */
function rptWaits_(n) { return typeof offRetryLater_ === 'function' && n.mins < offWaitMin_(n.key) && !rptOff_(n.key); }
/** Price, previous close and change from DigiTrader, else today's recorded trades, else the last NSE price with no change for the day
 *  (nobody saw it trade, which is not the same as unchanged). Refinitiv's price is never shown: the report goes to subscribers. */
function rptPrice_(q, t, last) {
  const price = q.last > 0 ? q.last : (t ? t.close : last), prev = q.prev > 0 ? q.prev : last;
  return { price: price, prev: prev, chg: isFinite(q.chg) ? q.chg / 100 : ((q.last > 0 || t) && price > 0 && prev > 0 ? price / prev - 1 : NaN) };
}
/** NSE price tick, used to round the volume-weighted average price. */
function rptTick_(p) { return p < 5 ? 0.01 : p < 10 ? 0.02 : p < 50 ? 0.05 : p < 500 ? 0.25 : p < 1000 ? 1 : 5; }
/** Close by the NSE rule from the recorded trades: VWAP rounded to the tick; under 100 shares the previous close stands. */
function rptProvisional_(t, prev, last) {
  if (!t || !(t.vol > 0)) return prev > 0 ? prev : last;
  if (t.vol < 100 && prev > 0) return prev;
  const v = t.val / t.vol, k = rptTick_(v); return Math.round(Math.round(v / k) * k * 100) / 100;
}

/** Menu item / Dashboard tick box (Code.gs). Builds now and e-mails. */
function pdfSendNow_(quiet) {
  const n = nowEAT_(), suffix = 'manual_' + p2_(n.hh) + p2_(n.mm);
  const f = exportMarketPdf_(n.key, suffix, { force: true });
  if (!f) { if (!quiet) say_('The first run is still rebuilding history from the trade tape. Run it again in a minute.'); return ''; }
  rptMail_(f, n);
  P_().setProperty('PDF_LAST_URL', f.getUrl());
  if (!quiet) say_('Market PDF sent to the configured addresses. Drive copy: ' + f.getUrl());
  return f.getUrl();
}
/** Run from the editor to test: builds the PDF and saves it to Drive, no e-mail. */
function pdfPreviewNow() {
  const n = nowEAT_(), f = exportMarketPdf_(n.key, 'preview_' + p2_(n.hh) + p2_(n.mm), { force: true });
  const msg = f ? 'Preview saved: ' + f.getUrl() : 'History rebuild still running; run pdfPreviewNow again.';
  log_('INFO', 'PDF preview: ' + msg); console.log(msg); return msg;
}

function rptMail_(f, n) {
  const s = JSON.parse(P_().getProperty('PDF_LAST_SUMMARY') || '{}');
  const date = rptLongDate_(n.key), url = f.getUrl();
  const body = ['NSE Market Pulse for ' + date + ' is attached.', '']
    .concat(s.lines || []).concat(['', 'Drive copy: ' + url, '', 'Generated automatically by the NSE Live workbook. Informational only, not investment advice.']).join('\n');
  const opt = { attachments: [f.getBlob()], name: 'NSE Market Pulse' };
  try { if (s.t) opt.htmlBody = rptMailHtml_(s, date, url); } catch (e) { log_('WARN', 'HTML e-mail body failed, sending plain text: ' + e.message); }
  GmailApp.sendEmail(PDF_REPORT_CFG.RECIPIENTS, 'NSE Market Pulse | ' + date + (s.subject ? ' | ' + s.subject : ''), body, opt);
  log_('MAIL', 'Market PDF e-mailed: ' + f.getName());
}

/* ============================ HTML e-mail (v7.1) ============================= */
// Email-client safe: tables + inline styles only, the website's fonts where the app allows them (Georgia, Times and Arial otherwise), 600px wide, the board and
// the two-column blocks stack on phones (inline-block). Colours = the website's (RPT_T).
// MailRelay.gs (mpCompose_) swaps three exact strings in here: ">Market Pulse<", "Today's report is attached as a PDF. The key numbers:"
// and the table row that holds "Open the PDF in Drive".
function rptMailEsc_(x) { return String(x === undefined || x === null ? '' : x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function rptMailHtml_(s, date, url) {
  const C = RPT_T, t = s.t, E = rptMailEsc_, SANS = 'Roboto,Arial,Helvetica,sans-serif', TITLE = "'Playfair Display',Georgia,'Times New Roman',serif", HEAD = "'Libre Baskerville',Georgia,'Times New Roman',serif",
    FIG = "'Playfair Display','Times New Roman',Times,serif;font-variant-numeric:lining-nums", TEXT = 'Lora,Georgia,serif', T0 = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"';
  const ok = function (x) { return x !== null && x !== undefined && x !== '' && isFinite(x); };  // r() stores NaN as null; isFinite(null) is true
  const col = function (x) { return !ok(x) || x === 0 ? C.mute : x > 0 ? C.up : C.down; };
  const arrow = function (x) { return x > 0 ? '▲ ' : x < 0 ? '▼ ' : ''; };
  const muted = function (html, sz) { return '<span style="color:' + C.mute + ';' + (sz ? 'font-size:' + sz + 'px;' : '') + '">' + html + '</span>'; };
  const pct = function (x, dp) { return ok(x) ? '<span style="color:' + col(x) + ';font-weight:bold;white-space:nowrap;">' + arrow(x) + rptPctS_(x, dp) + '</span>' : muted('n/a'); };
  const num = function (x, dp) { return ok(x) ? Number(x).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp }) : 'n/a'; };
  const head = function (txt) { return '<div style="font:bold 16px ' + HEAD + ';color:' + C.ink + ';margin:0 0 6px 0;">' + E(txt) + '</div>'; };
  const th = function (txt, al) { return '<th align="' + (al || 'left') + '" style="font:12px ' + SANS + ';color:' + C.mute + ';padding:4px 6px 6px 0;border-bottom:1px solid ' + C.line + ';">' + txt + '</th>'; };
  const td = function (html, al) { return '<td align="' + (al || 'left') + '" style="font:14px ' + SANS + ';color:' + C.ink + ';padding:8px 6px 8px 0;border-bottom:1px solid ' + C.line + ';">' + html + '</td>'; };
  const table = function (hd, rows) { return T0 + ' style="border-collapse:collapse;"><tr>' + hd + '</tr>' + rows.join('') + '</table>'; };
  const row = function (inner, pad) { return '<tr><td class="mp-pad" style="padding:' + (pad || '0 24px 24px 24px') + ';">' + inner + '</td></tr>'; };
  const half = function (inner) { return '<div class="mp-half" style="display:inline-block;vertical-align:top;width:100%;max-width:270px;margin:0 5px 12px 0;">' + inner + '</div>'; };
  // Colour block with a tab, like the website's board
  const block = function (hue, label, big, l1, l2) {
    const fc = C.ink;
    return half('<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="background:' + hue + ';border-radius:10px 10px 0 0;padding:8px 14px 2px 14px;font:bold 14px ' + TEXT + ';color:' + fc + ';">' + E(label) + '</td></tr></table>' +
      T0 + '><tr><td height="70" valign="top" style="background:' + hue + ';border-radius:0 10px 10px 10px;padding:6px 14px 12px 14px;font:13px ' + SANS + ';color:' + fc + ';">' +
      '<div style="font:bold 28px ' + FIG + ';color:' + fc + ';white-space:nowrap;">' + big + '</div><div style="font-weight:bold;margin-top:2px;">' + l1 + '</div><div style="font-size:12px;margin-top:6px;">' + l2 + '</div></td></tr></table>');
  };
  const out = [], nasi = t.idx && t.idx[0], b = t.br;
  out.push('<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>NSE Market Pulse</title><style>@import url("https://fonts.googleapis.com/css2?family=Libre+Baskerville:wght@700&family=Lora:wght@400;700&family=Playfair+Display:wght@700&family=Roboto:wght@400;700&display=swap");@media (max-width:560px){.mp-half{max-width:100%!important;margin-right:0!important}.mp-pad{padding-right:24px!important}}</style></head>');
  out.push('<body style="margin:0;padding:0;background:' + C.tint + ';">' + T0 + ' style="background:' + C.tint + ';"><tr><td align="center" style="padding:16px 8px;">');
  out.push('<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:' + C.page + ';border-collapse:collapse;">');
  // charcoal frame: mark, name, date, then the day's sentence on the photograph (plain charcoal where pictures are blocked)
  const bar = function (h, c) { return '<td valign="bottom" style="padding:0 2px 0 0;"><div style="width:6px;height:' + h + 'px;background:' + c + ';font-size:0;line-height:0;">&nbsp;</div></td>'; };
  out.push('<tr><td style="background:' + C.char + ';padding:14px 24px;">' + T0 + '><tr><td width="30"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>' + bar(10, C.cream) + bar(15, C.brass) + bar(22, C.orange) + '</tr></table></td>' +
    '<td style="font:bold 18px ' + TITLE + ';color:' + C.cream + ';">Market Pulse</td><td align="right" style="font:12px ' + TEXT + ';color:' + C.railText + ';">' + E(date) + '</td></tr></table></td></tr>');
  if (t.hl) out.push('<tr><td background="' + C.photos + 'email.jpg" bgcolor="' + C.char + '" valign="middle" height="170" style="background-color:' + C.char + ';background-image:url(' + C.photos + 'email.jpg);background-size:cover;background-position:right center;padding:20px 24px;border-bottom:3px solid ' + C.orange + ';">' +
    '<div style="font:bold 27px/35px ' + TITLE + ';font-variant-numeric:lining-nums;color:' + C.cream + ';max-width:470px;text-shadow:0 1px 6px #17171A;">' + E(t.hl) + '</div></td></tr>');
  out.push(row('<div style="font:15px/22px ' + TEXT + ';color:' + C.mute + ';">Today\'s report is attached as a PDF. The key numbers:</div>', '20px 24px 16px 24px'));
  // board
  const tiles = [];
  if (nasi) tiles.push(block(C.orange, 'NASI' + (nasi.e ? ' (estimate)' : ''), num(nasi.l, 2), ok(nasi.c) ? arrow(nasi.c) + rptPctS_(nasi.c) : ok(nasi.lc) ? arrow(nasi.lc) + rptPctS_(nasi.lc) + (nasi.d ? ' on ' + E(nasi.d) : '') : '&nbsp;', ok(nasi.w) ? rptPctS_(nasi.w, 1) + ' over five sessions' : '&nbsp;'));
  if (b) tiles.push(block(C.cream, 'Breadth', b.g + ' <span style="font:16px ' + SANS + ';">up</span>&nbsp; ' + b.l + ' <span style="font:16px ' + SANS + ';">down</span>', b.f + ' unchanged', b.s ? b.s + ' suspended' : '&nbsp;'));
  if (t.to) tiles.push(block(C.cream, 'Equity turnover', E(rptMn_(t.to.v)), t.to.av ? E(t.to.av.charAt(0).toUpperCase() + t.to.av.slice(1)) + ' its 20-day average' : ok(t.to.ch) ? arrow(t.to.ch) + rptPctS_(t.to.ch, 1) + ' on the previous session' : '&nbsp;', num(t.to.d, 0) + ' deals'));
  if (t.usd) tiles.push(block(C.brass, 'USD/KES', num(t.usd.v, 2), 'Shillings per US dollar', t.usd.d ? E(t.usd.d) : '&nbsp;'));
  if (tiles.length) out.push(row(tiles.join(''), '0 19px 12px 24px'));
  // indices
  if (t.idx && t.idx.length) out.push(row(head('Indices') + table(th('Index') + th('Level', 'right') + th('Day', 'right') + th('5 sessions', 'right'),
    t.idx.map(function (x) { return '<tr>' + td('<b>' + E(x.n) + '</b>' + (x.e ? ' ' + muted('est.', 12) : '')) + td(num(x.l, 2) + (x.d ? '<br>' + muted(E(x.d) + ' close', 12) : ''), 'right') + td(ok(x.c) ? pct(x.c) : ok(x.lc) ? muted(rptPctS_(x.lc)) : pct(x.c), 'right') + td(pct(x.w, 1), 'right') + '</tr>'; }))));
  // gainers / losers: tinted rows
  const movers = function (title, L, bg) {
    const c = function (html, al) { return '<td align="' + (al || 'left') + '" style="font:14px ' + SANS + ';color:' + C.ink + ';background:' + bg + ';padding:8px 8px;border-bottom:3px solid ' + C.page + ';">' + html + '</td>'; };
    return L && L.length ? half(head(title) + T0 + ' style="border-collapse:collapse;">' + L.map(function (x) { return '<tr>' + c('<b>' + E(x.s) + '</b>') + c(num(x.p, 2), 'right') + c(pct(x.c), 'right') + '</tr>'; }).join('') + '</table>') : '';
  };
  const mv = movers('Top gainers', t.gn, C.upBg) + movers('Top losers', t.ls, C.downBg);
  if (mv) out.push(row(mv + (t.lim && t.lim.length ? '<div style="font:13px/18px ' + SANS + ';color:' + C.ink + ';"><b>At or near the 10% daily limit:</b> ' + E(t.lim.join(', ')) + '</div>' : ''), '0 19px 20px 24px'));
  // NASI drivers
  if ((t.sup && t.sup.length) || (t.drg && t.drg.length)) {
    const list = function (L, none) { return L && L.length ? L.map(function (c) { return '<span style="white-space:nowrap;"><b>' + E(c.s) + '</b> ' + pct(c.c, 1) + '</span>'; }).join(' &nbsp; ') : muted(none); };
    out.push(row(head('What moved the NASI') + T0 + ' style="border-collapse:collapse;"><tr>' + td('Support') + td(list(t.sup, 'no large company gave meaningful support'), 'right') + '</tr><tr>' + td('Drags') + td(list(t.drg, 'none'), 'right') + '</tr></table>'));
  }
  // most traded
  if (t.act && t.act.length) out.push(row(head('Most traded') + table(th('Stock') + th('Turnover', 'right') + th('Share of equities', 'right') + th('Day', 'right'),
    t.act.map(function (c) { return '<tr>' + td('<b>' + E(c.s) + '</b>') + td(E(rptMn_(c.v)), 'right') + td(ok(c.sh) ? (c.sh * 100).toFixed(1) + '%' : 'n/a', 'right') + td(pct(c.c), 'right') + '</tr>'; }))));
  // sectors + foreign
  const extra = [];
  if (t.sec) extra.push('<tr>' + td('Strongest over five sessions') + td('<b>' + E(t.sec.hi.n) + '</b> ' + pct(t.sec.hi.w, 1), 'right') + '</tr><tr>' + td('Weakest over five sessions') + td('<b>' + E(t.sec.lo.n) + '</b> ' + pct(t.sec.lo.w, 1), 'right') + '</tr>');
  if (t.fx) extra.push('<tr>' + td('Foreign investors') + td('Net <b style="color:' + (t.fx.net >= 0 ? C.up : C.down) + ';">' + (t.fx.net >= 0 ? 'buyers' : 'sellers') + '</b> of ' + E(rptMn_(Math.abs(t.fx.net))) + (ok(t.fx.part) ? '<br>' + muted((t.fx.part * 100).toFixed(1) + '% participation', 12) : ''), 'right') + '</tr>');
  if (extra.length) out.push(row(head(t.sec ? (t.fx ? 'Sectors and foreign flows' : 'Sectors') : 'Foreign flows') + T0 + ' style="border-collapse:collapse;">' + extra.join('') + '</table>'));
  // commodities and crypto
  if (t.mkt && t.mkt.length) out.push(row(head('Commodities and crypto') + table(th('Market') + th('Price (USD)', 'right') + th('Change', 'right'),
    t.mkt.map(function (m) { return '<tr>' + td('<b>' + E(m.n) + '</b>' + (m.u ? ' ' + muted('per ' + E(m.u === 'bbl' ? 'barrel' : m.u === 'oz' ? 'ounce' : m.u), 12) : '')) + td(num(m.p, m.dp), 'right') + td(pct(m.c) + (m.h ? ' ' + muted('24h', 12) : ''), 'right') + '</tr>'; }))));
  // button + footer
  out.push('<tr><td style="padding:0 24px 24px 24px;"><a href="' + E(url) + '" style="display:inline-block;background:' + C.orange + ';color:' + C.ink + ';text-decoration:none;font:bold 15px ' + TEXT + ';padding:12px 20px;border-radius:6px;">Open the PDF in Drive</a></td></tr>');
  out.push('<tr><td style="padding:14px 24px 20px 24px;border-top:1px solid ' + C.line + ';font:13px/19px ' + TEXT + ';color:' + C.mute + ';">' + (t.at ? 'Updated at ' + E(t.at.length > 5 ? t.at : t.at + ' EAT') + '. ' : '') +
    (nasi && nasi.e ? 'NASI is estimated from today\'s prices until the official close is published. ' : '') + 'For information only, not investment advice.</td></tr>');
  out.push('</table></td></tr></table></body></html>');
  return out.join('');
}
/** Compact numbers for the HTML e-mail, saved with the summary (Script property, keep it small). */
function rptMailData_(D, con, secs) {
  const r = function (x, dp) { return isFinite(x) ? +(+x).toFixed(dp === undefined ? 6 : dp) : null; };
  const t = { at: Utilities.formatDate(new Date(), PDF_REPORT_CFG.TIME_ZONE, 'dd/MM/yyyy; HH:mm:ss') + ' EAT', hl: rptHeadline_(D) };
  const usd = D.macro.filter(function (m) { return /usd\/kes/i.test(m[0]); })[0]; if (usd) t.usd = { v: r(usd[1], 2), d: usd[2] };
  t.idx = D.indices.slice(0, 3).filter(function (x) { return x && isFinite(x.lvl); }).map(function (x) { return { n: x.name || x.key, l: r(x.lvl, 2), c: r(x.chg), lc: r(x.lastChg), d: x.asOf ? rptShortDay_(x.asOf) : '', w: r(x.w), e: x.src === 'Estimate' ? 1 : 0 }; });
  t.br = { g: D.gain.length, l: D.lose.length, f: D.flat.length, s: D.counters.filter(function (c) { return c.susp; }).length };
  if (D.totVal > 0) {
    const pv = D.prevSession ? D.prevSession.val : NaN;
    t.to = { v: r(D.eq.val, 0), pv: r(pv, 0), ch: r(pv > 0 ? D.eq.val / pv - 1 : NaN), av: rptAgainst_(D.eq.val / D.usual), d: D.eq.deals };
    t.act = D.active.slice(0, 5).map(function (c) { return { s: c.sym, v: r(c.val, 0), sh: r(c.val / D.eq.val), c: r(c.chg) }; });
  }
  const mv = function (c) { return { s: c.sym, p: r(c.price, 2), c: r(c.chg) }; };
  t.gn = D.gain.slice(0, 5).map(mv); t.ls = D.lose.slice(0, 5).map(mv);
  t.lim = D.counters.filter(function (c) { return !c.susp && Math.abs(c.chg) >= 0.095; }).map(function (c) { return c.sym; });
  t.sup = con.length > 3 ? con.filter(function (c) { return c.contrib > 0.5; }).slice(0, 3).map(function (c) { return { s: c.sym, c: r(c.chg) }; }) : [];
  t.drg = con.length > 3 ? con.filter(function (c) { return c.contrib < -0.5; }).reverse().slice(0, 3).map(function (c) { return { s: c.sym, c: r(c.chg) }; }) : [];
  if (secs.length >= 2) t.sec = { hi: { n: secs[0].name, w: r(secs[0].w) }, lo: { n: secs[secs.length - 1].name, w: r(secs[secs.length - 1].w) } };
  if (D.hasForeign) { const fb = rptSum_(D.counters, 'fb'), fs = rptSum_(D.counters, 'fs'); t.fx = { net: r(fb - fs, 0), part: r(D.totVal > 0 ? (fb + fs) / (2 * D.totVal) : NaN) }; }
  if (D.mkt && D.mkt.any) {
    const pick = [['BZ=F', 'Brent crude', 'bbl', 2], ['CL=F', 'WTI crude', 'bbl', 2], ['GC=F', 'Gold', 'oz', 0], ['SI=F', 'Silver', 'oz', 2], ['BTC', 'Bitcoin', '', 0], ['ETH', 'Ether', '', 0]];
    t.mkt = [];
    pick.forEach(function (k) {
      const crypto = k[0] === 'BTC' || k[0] === 'ETH', m = (crypto ? D.mkt.cry : D.mkt.com).filter(function (x) { return x.sym === k[0]; })[0];
      if (m && isFinite(m.price)) t.mkt.push({ n: k[1], u: k[2], p: r(m.price, k[3]), dp: k[3], c: r(m.chg), h: crypto ? 1 : 0 });
    });
  }
  return t;
}

/* ============================ build + export ================================= */
function pdfFolder_() {
  const p = P_(); let id = p.getProperty('PDF_FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { p.deleteProperty('PDF_FOLDER_ID'); } }
  const f = DriveApp.createFolder(PDF_REPORT_CFG.FOLDER); p.setProperty('PDF_FOLDER_ID', f.getId()); return f;
}
function rptBuilder_() {
  const p = P_(); let id = p.getProperty('RPT_BUILDER_ID'), ss = null;
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) {
    ss = SpreadsheetApp.create(PDF_REPORT_CFG.BUILDER_NAME);
    try { DriveApp.getFileById(ss.getId()).moveTo(pdfFolder_()); } catch (e) { log_('WARN', 'Builder move: ' + e.message); }
    p.setProperty('RPT_BUILDER_ID', ss.getId());
    ss.getSheets()[0].setName('p1');
  }
  try { ss.setSpreadsheetLocale('en_US'); ss.setSpreadsheetTimeZone(PDF_REPORT_CFG.TIME_ZONE); } catch (e) { }
  return ss;
}

/** Returns the saved PDF File, or null when the one-time history rebuild needs another run. */
function exportMarketPdf_(dateKey, suffix, opt) {
  opt = opt || {};
  if (typeof mpLocked_ === 'function' && !opt.mpLocked) return mpLocked_(dateKey, suffix, opt);
  const t0 = Date.now(), took = []; let tl = t0;
  const mark = function (what) { const t = Date.now(); took.push(what + ' ' + Math.round((t - tl) / 1000)); tl = t; P_().setProperty('PDF_STAGE', dateKey + ' ' + took.join(', ')); };   // survives a run that Google stops
  const bss = rptBuilder_(); mark('open');
  if (typeof mktRefresh === 'function' && !rptMktFresh_(P_().getProperty('MKT_LAST_RUN'), Date.now())) { try { mktRefresh(false); } catch (e) { log_('WARN', 'PDF: markets refresh failed: ' + e.message); } }
  mark('markets');
  const done = rptBackfill_(bss, t0);
  if (!done) { log_('INFO', 'PDF: history rebuild from the trade tape continues next run.'); return null; }
  const D = rptCollect_(bss, dateKey); mark('figures');
  if (!opt.noStore) { rptStoreToday_(bss, D); mark('store'); }
  const pages = [rptPage1_(D), rptPage2_(D)].concat(rptPage3_(D));
  if (D.global.any || D.mkt.any) pages.push(rptWorld_(D));
  const total = pages.length;
  pages.forEach(function (pg, i) { pg.footer(i + 1, total, D); pg.flush(bss, i); mark('page ' + (i + 1)); });
  const keep = {}; pages.forEach(function (pg) { keep[pg.name] = 1; });
  bss.getSheets().forEach(function (sh) {
    const nm = sh.getName();
    if (/^data_/.test(nm)) { if (!sh.isSheetHidden()) sh.hideSheet(); }
    else if (!keep[nm]) bss.deleteSheet(sh);            // stray tabs would print as extra pages
  });
  SpreadsheetApp.flush(); mark('write');
  const url = 'https://docs.google.com/spreadsheets/d/' + bss.getId() + '/export?format=pdf&size=A4&portrait=true&scale=4' +
    '&gridlines=false&printtitle=false&sheetnames=false&pagenum=UNDEFINED&fzr=false&horizontal_alignment=CENTER&vertical_alignment=TOP' +
    '&top_margin=0.30&bottom_margin=0.30&left_margin=0.30&right_margin=0.30';
  let res = null;
  for (let a = 0; a < 3; a++) {
    res = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    if (res.getResponseCode() === 200) break;
    Utilities.sleep(4000 * (a + 1));
  }
  if (res.getResponseCode() !== 200) throw new Error('PDF export failed (HTTP ' + res.getResponseCode() + ')');
  const name = 'NSE_Market_Pulse_' + dateKey + '_' + suffix + '.pdf';
  P_().setProperty('PDF_LAST_SUMMARY', JSON.stringify(D.summary));
  mark('export');
  log_('INFO', 'PDF built in ' + Math.round((Date.now() - t0) / 1000) + ' s (' + D.counters.length + ' counters; seconds: ' + took.join(', ') + ').');
  return pdfFolder_().createFile(res.getBlob().setName(name));
}

/* ============================= data: trade tape ============================== */
const RPT_DAILY_HDR = ['Date', 'Symbol', 'Name', 'Open', 'High', 'Low', 'Close', 'VWAP', 'Volume', 'Turnover', 'Deals', 'Foreign buy', 'Foreign sell'];

function rptDataSheet_(bss, name, hdr) {
  let sh = bss.getSheetByName(name);
  if (!sh) { sh = bss.insertSheet(name, bss.getSheets().length); sh.getRange(1, 1, 1, hdr.length).setValues([hdr]); sh.hideSheet(); }
  return sh;
}
function rptDayKey_(v) {
  if (v instanceof Date) return rptTimeStr_(v).slice(0, 10);
  const s = String(v || ''); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '';
}
function rptTimeStr_(v) {
  if (v instanceof Date) { const t = v.getTime(); return isFinite(t) ? new Date(t + 10800000).toISOString().slice(0, 19).replace('T', ' ') : ''; }   // Kenya is UTC+3 all year; Utilities.formatDate costs about 1 ms a call, and there is one per trade
  return String(v || '');
}
/** Were the Mkt_* tabs filled less than 20 minutes ago (stamp in EAT)? Their own timer runs every 15. */
function rptMktFresh_(stamp, now) {
  const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})$/.exec(String(stamp || '')), age = m ? now - Date.parse(m[1] + 'T' + m[2] + '+03:00') : NaN;
  return age > -60000 && age < 20 * 60000;
}
function rptTitle_(s) {
  return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim().replace(/\b([a-z])/g, function (m) { return m.toUpperCase(); })
    .replace(/\b(Plc|Ltd|Co|Etf|Reit|Usd|Kes)\b/g, function (m) { return m === 'Plc' ? 'PLC' : m === 'Etf' ? 'ETF' : m === 'Reit' ? 'REIT' : m === 'Usd' ? 'USD' : m === 'Kes' ? 'KES' : m; });
}
/** Aggregates tape rows into {day: {SYM: agg}}. Rows: [obs, id, time, sym, name, price, qty, chg, book, key]. */
function rptAggTape_(rows, onlyDay, out, seen) {
  out = out || {}; seen = seen || {};
  rows.forEach(function (r) {
    const day = rptDayKey_(r[2]); if (!day) return;
    if (onlyDay && day !== onlyDay) return;
    const obs = rptDayKey_(r[0]); if (obs && obs !== day) return;             // carried-over trades shown before the open
    const sym = String(r[3] || '').trim().toUpperCase(); if (!sym) return;
    const fp = [sym, rptTimeStr_(r[2]), r[5], r[6], r[8]].join('|'); if (seen[fp]) return; seen[fp] = 1;
    const px = num_(r[5]), q = num_(r[6]); if (!(px > 0 && q > 0)) return;
    const t = rptTimeStr_(r[2]), d = out[day] = out[day] || {};
    const a = d[sym] = d[sym] || { name: rptTitle_(r[4]), open: px, openT: t, high: px, low: px, close: px, closeT: t, vol: 0, val: 0, deals: 0 };
    if (t < a.openT) { a.open = px; a.openT = t; }
    if (t >= a.closeT) { a.close = px; a.closeT = t; }
    if (px > a.high) a.high = px; if (px < a.low) a.low = px;
    a.vol += q; a.val += px * q; a.deals += 1;
  });
  return out;
}
function rptAggRows_(day, agg, fx) {
  return Object.keys(agg).sort().map(function (s) {
    const a = agg[s], f = (fx && fx[s]) || {};
    return [day, s, a.name, a.open, a.high, a.low, a.close, a.vol ? Math.round(a.val / a.vol * 10000) / 10000 : '', a.vol, Math.round(a.val * 100) / 100, a.deals,
      isFinite(f.buy) ? f.buy : '', isFinite(f.sell) ? f.sell : ''];
  });
}
/** One-time (resumable) rebuild of data_daily from every past day in the tape. Returns true when complete. */
function rptBackfill_(bss, t0) {
  const p = P_(); if (p.getProperty('RPT_BACKFILL_DONE') === '1') return true;
  const dd = rptDataSheet_(bss, 'data_daily', RPT_DAILY_HDR);
  const have = {}; if (dd.getLastRow() > 1) dd.getRange(2, 1, dd.getLastRow() - 1, 1).getValues().forEach(function (r) { have[rptDayKey_(r[0])] = 1; });
  const tss = typeof tapeSS_ === 'function' ? tapeSS_() : ss_(), tape = tss.getSheetByName(CFG.SHEETS.TRADES);
  if (!tape || tape.getLastRow() < 2) { p.setProperty('RPT_BACKFILL_DONE', '1'); return true; }
  const today = nowEAT_().key, last = tape.getLastRow(), CH = 25000;
  let row = Number(p.getProperty('RPT_BACKFILL_ROW') || '2');
  const stash = JSON.parse(CacheService.getScriptCache().get('RPT_BF_PART') || '{}');   // partial day carried between chunks
  let agg = stash.agg || {}, seen = {};
  while (row <= last) {
    if (Date.now() - t0 > 240000) {                                                       // stay well inside the 6-min limit
      p.setProperty('RPT_BACKFILL_ROW', String(row));
      try { CacheService.getScriptCache().put('RPT_BF_PART', JSON.stringify({ agg: agg }), 21600); } catch (e) { }
      return false;
    }
    const n = Math.min(CH, last - row + 1), v = tape.getRange(row, 1, n, 10).getValues();
    rptAggTape_(v, '', agg, seen);
    row += n;
    // flush finished days (all days except the newest seen, which may continue in the next chunk)
    const days = Object.keys(agg).sort(), keep = row <= last ? days[days.length - 1] : '';
    const rows = [];
    days.forEach(function (d) { if (d === keep || d >= today) return; if (!have[d]) rows.push.apply(rows, rptAggRows_(d, agg[d])); have[d] = 1; delete agg[d]; });
    if (rows.length) dd.getRange(dd.getLastRow() + 1, 1, rows.length, RPT_DAILY_HDR.length).setValues(rows);
  }
  p.setProperty('RPT_BACKFILL_DONE', '1'); p.deleteProperty('RPT_BACKFILL_ROW');
  try { CacheService.getScriptCache().remove('RPT_BF_PART'); } catch (e) { }
  log_('INFO', 'PDF: rebuilt daily trading history from the trade tape.');
  return true;
}
/** Today's trades only (fast: today's block at the bottom of the tape). */
function rptTodayTape_(dateKey) {
  const tss = typeof tapeSS_ === 'function' ? tapeSS_() : ss_(), sh = tss.getSheetByName(CFG.SHEETS.TRADES);
  if (!sh || sh.getLastRow() < 2) return {};
  const last = sh.getLastRow(), mark = (P_().getProperty('TAPE_DAY_START') || '').split('|');
  let start = (mark[0] === dateKey && mark[2] === tss.getId()) ? Number(mark[1]) : 0;
  if (!(start >= 2 && start <= last)) {
    start = last + 1; let end = last;
    while (end >= 2) {
      const s0 = Math.max(2, end - 4999), a = sh.getRange(s0, 1, end - s0 + 1, 1).getValues(); let older = false;
      for (let i = a.length - 1; i >= 0; i--) { if (rptDayKey_(a[i][0]) !== dateKey) { older = true; break; } start = s0 + i; }
      if (older) break; end = s0 - 1;
    }
  }
  if (start > last) return {};
  return rptAggTape_(sh.getRange(start, 1, last - start + 1, 10).getValues(), dateKey)[dateKey] || {};
}

/* ============================== data: collect ================================ */
function rptSheetGrid_(name) { const sh = ss_().getSheetByName(name); return sh && sh.getLastRow() > 0 ? sh.getDataRange().getValues() : []; }
function rptHeaderMap_(g) {
  const out = []; if (!g.length) return out;
  const h = g[0], idx = {};
  h.forEach(function (x, i) { idx[String(x).toLowerCase().replace(/[^a-z0-9%]+/g, ' ').trim()] = i; });
  return { h: h, find: function (al) { return findCol_(h, al); }, rows: g.slice(1) };
}

function rptCollect_(bss, dateKey) {
  const D = { key: dateKey, now: nowEAT_(), notes: [] };
  const off = D.off = rptOff_(dateKey), closed = dateKey < D.now.key || D.now.mins >= CFG.CLOSE;
  D.basis = off ? 'official' : closed ? 'provisional' : 'live';
  D.feedStamp = (ss_().getSheetByName(CFG.SHEETS.RAW) || { getRange: function () { return { getDisplayValue: function () { return ''; } }; } }).getRange('A1').getDisplayValue();
  const feedDay = (/\d{4}-\d{2}-\d{2}/.exec(D.feedStamp) || [''])[0], tables = off && feedDay && feedDay < dateKey ? [] : pdfReadTables_(CFG.SHEETS.RAW);   // the feed stopped on an earlier day: its prices and foreign flows are not today's
  const q = typeof upgQuotes_ === 'function' ? upgQuotes_(tables) : {};
  const sect = typeof upgSectorMap_ === 'function' ? upgSectorMap_() : {};

  // ---- foreign flows (only when DigiTrader Market Watch with foreign columns is present) ----
  D.fx = {}; D.hasForeign = false;
  tables.filter(function (t) { return /market watch/i.test(t.name); }).forEach(function (t) {
    const s = findCol_(t.headers, ['symbol', 'ticker']), b = findCol_(t.headers, ['foreign buy']), se = findCol_(t.headers, ['foreign sell']);
    if (s < 0 || (b < 0 && se < 0)) return;
    t.rows.forEach(function (r) {
      const k = String(r[s] || '').trim().toUpperCase(); if (!k) return;
      const fb = b >= 0 ? num_(r[b]) : NaN, fs = se >= 0 ? num_(r[se]) : NaN;
      if (isFinite(fb) || isFinite(fs)) { D.fx[k] = { buy: isFinite(fb) ? fb : 0, sell: isFinite(fs) ? fs : 0 }; D.hasForeign = true; }
    });
  });

  // ---- Refinitiv ----
  const rp = rptHeaderMap_(rptSheetGrid_('Ref_Prices')), rf = rptHeaderMap_(rptSheetGrid_('Ref_Fundamentals')), ri = rptHeaderMap_(rptSheetGrid_('Ref_Indices'));
  const refPx = {}, fund = {};
  if (rp.rows) { const s = rp.find(['symbol']), l = rp.find(['last', 'price']), v = rp.find(['volume']); rp.rows.forEach(function (r) { const k = String(r[s] || '').trim().toUpperCase(); if (k) refPx[k] = { last: num_(r[l]), vol: v >= 0 ? num_(r[v]) : NaN }; }); }
  if (rf.rows) {
    const s = rf.find(['symbol']), pe = rf.find(['p e', 'pe']), pb = rf.find(['p b', 'pb']), dy = rf.find(['dividend yield', 'yield']), mc = rf.find(['market cap', 'mkt cap']), eps = rf.find(['eps']);
    rf.rows.forEach(function (r) { const k = String(r[s] || '').trim().toUpperCase(); if (k) fund[k] = { pe: pe >= 0 ? num_(r[pe]) : NaN, pb: pb >= 0 ? num_(r[pb]) : NaN, dy: dy >= 0 ? num_(r[dy]) : NaN, mcap: mc >= 0 ? num_(r[mc]) : NaN, eps: eps >= 0 ? num_(r[eps]) : NaN }; });
  }

  // ---- figures the sheet lacks: the site's last good ones ----
  const site = rptSite_();
  D.lastGood = rptLastGood_(fund, site); D.ahead = rptAhead_(site, dateKey);

  // ---- one code per counter ----
  [q, refPx, fund, sect].forEach(function (o) { Object.keys(PDF_REPORT_CFG.TICKER_ALIAS).forEach(function (a) { const k = PDF_REPORT_CFG.TICKER_ALIAS[a]; if (o[a] !== undefined) { if (o[k] === undefined) o[k] = o[a]; delete o[a]; } }); });
  Object.keys(sect).forEach(function (k) { if (/unclassified|^other$/i.test(String(sect[k]))) delete sect[k]; });

  // ---- universe ----
  const today = rptTodayTape_(dateKey);
  const universe = {};
  [q, refPx, fund, sect, today].forEach(function (o) { Object.keys(o).forEach(function (k) { if (/^[A-Z0-9][A-Z0-9.\-]{1,9}$/.test(k)) universe[k] = 1; }); });
  PDF_REPORT_CFG.SUSPENDED.forEach(function (k) { universe[k] = 1; });
  ['NASI', 'NSE 20', 'NSE 25', 'NSE 10', 'NSE20', 'NSE25', 'NSE10'].forEach(function (k) { delete universe[k]; });

  // ---- daily history (data_daily) + price series ----
  const dd = rptDataSheet_(bss, 'data_daily', RPT_DAILY_HDR);
  const hist = {}; // day -> sym -> row
  if (dd.getLastRow() > 1) dd.getRange(2, 1, dd.getLastRow() - 1, RPT_DAILY_HDR.length).getValues().forEach(function (r) {
    const d = rptDayKey_(r[0]); if (!d || d >= dateKey) return; (hist[d] = hist[d] || {})[String(r[1]).toUpperCase()] = r;
  });
  // sessions no report was built for (login locked, 28 and 29 Dec 2026): the price list fills them, so "five sessions" are five sessions
  const first = Object.keys(hist).sort()[0];
  if (first && typeof offDays_ === 'function') offDays_().forEach(function (d) { if (d > first && d < dateKey && !hist[d]) hist[d] = {}; });
  // past days: the official close and volume replace what the tape gave
  Object.keys(hist).forEach(function (d) {
    const o = rptOff_(d); if (!o) return;
    Object.keys(o.rows).forEach(function (s) {
      const x = o.rows[s], r = hist[d][s]; if (typeof x[4] !== 'number' || (!r && !(x[4] > 0))) return;
      hist[d][s] = r ? r.slice() : [d, s, '', '', '', '', '', '', 0, 0, 0, '', ''];
      hist[d][s][6] = x[0]; hist[d][s][7] = x[0]; hist[d][s][8] = x[4]; hist[d][s][9] = x[4] * x[0];
    });
  });
  const days = Object.keys(hist).sort();
  D.prevDays = days;                                    // trading days before today, ascending
  const ser = typeof upgSeries_ === 'function' ? upgSeries_() : {};
  // add VWAP from data_daily for dates the history sheets miss (17-Nov..10-Dec gap)
  days.forEach(function (d) {
    const t = Utilities.parseDate(d, PDF_REPORT_CFG.TIME_ZONE, 'yyyy-MM-dd').getTime();
    Object.keys(hist[d]).forEach(function (s) {
      const r = hist[d][s], v = num_(r[7]) > 0 ? num_(r[7]) : num_(r[6]); if (!(v > 0)) return;
      const a = ser[s] = ser[s] || [], j = a.findIndex(function (x) { return Math.abs(x[0] - t) < 43200000; });
      if (j < 0) a.push([t, v]);
      else if (num_(r[8]) > 0 && Math.abs(a[j][1] / v - 1) > 0.15) a[j] = [a[j][0], v];   // recorded trades beat a bad history cell
    });
  });
  days.forEach(function (d) {                           // official closes beat every other source in the price series
    const o = rptOff_(d); if (!o) return; const t = Utilities.parseDate(d, PDF_REPORT_CFG.TIME_ZONE, 'yyyy-MM-dd').getTime();
    Object.keys(o.rows).forEach(function (s) { const a = ser[s] = ser[s] || [], j = a.findIndex(function (x) { return Math.abs(x[0] - t) < 43200000; }); if (j < 0) a.push([t, o.rows[s][0]]); else a[j] = [a[j][0], o.rows[s][0]]; });
  });
  const tToday = Utilities.parseDate(dateKey, PDF_REPORT_CFG.TIME_ZONE, 'yyyy-MM-dd').getTime();
  Object.keys(ser).forEach(function (s) { ser[s] = ser[s].filter(function (x) { return x[0] < tToday - 43200000; }).sort(function (a, b) { return a[0] - b[0]; }); });
  const yStart = new Date(Number(dateKey.slice(0, 4)), 0, 1).getTime();
  const d5 = days.length >= 5 ? days[days.length - 5] : '';            // close five sessions ago (w/w), else same weekday last week
  const wkCut = d5 ? Utilities.parseDate(d5, PDF_REPORT_CFG.TIME_ZONE, 'yyyy-MM-dd').getTime() + 43200000 : tToday - 7 * 86400000, wkFloor = wkCut - 11 * 86400000;
  const last5 = days.slice(-4).concat([dateKey]);       // rolling five sessions incl. today
  D.week = last5;

  const asOf = function (a, t, floor) { let v = NaN; for (let i = a.length - 1; i >= 0; i--) { if (a[i][0] <= t) { if (!floor || a[i][0] >= floor) v = a[i][1]; break; } } return v; };

  D.counters = Object.keys(universe).sort().map(function (s) {
    const qq = q[s] || {}, tt = today[s], f = fund[s] || {}, rpx = refPx[s] || {}, a = ser[s] || [];
    const susp = PDF_REPORT_CFG.SUSPENDED.indexOf(s) >= 0;
    const histLast = a.length ? a[a.length - 1][1] : NaN;
    const px = rptPrice_(qq, tt, histLast); let price = px.price, prev = px.prev, chg = px.chg;
    const ox = off && off.rows[s], last = price;
    if (ox) { price = ox[0]; if (ox[1] > 0) prev = ox[1]; chg = price > 0 && prev > 0 ? price / prev - 1 : NaN; }
    else if (D.basis === 'provisional' && tt) { price = rptProvisional_(tt, prev, last); chg = price > 0 && prev > 0 ? price / prev - 1 : NaN; }
    const vol = ox && typeof ox[4] === 'number' ? ox[4] : (tt ? tt.vol : 0), val = ox && typeof ox[4] === 'number' ? ox[4] * ox[0] : (tt ? tt.val : 0);   // the close is the VWAP, so close x volume = turnover
    const wkRef = asOf(a, wkCut, wkFloor), ytdRef = asOf(a, yStart - 1);
    let w = price > 0 && wkRef > 0 ? price / wkRef - 1 : NaN;
    if (w < -0.41 || w > 0.62) { D.notes.push(s + ' w/w ' + (w * 100).toFixed(1) + '% dropped (outside the 5-session limit band)'); w = NaN; }
    const ytd = price > 0 && ytdRef > 0 ? price / ytdRef - 1 : NaN;
    const c60 = a.slice(-59).map(function (x) { return x[1]; }).concat(price > 0 ? [price] : []);
    const lo60 = c60.length > 5 ? Math.min.apply(null, c60) : NaN, hi60 = c60.length > 5 ? Math.max.apply(null, c60) : NaN;
    let wv = 0, wt = 0, wd = 0, wfb = 0, wfs = 0;
    last5.forEach(function (d) {
      const r = d === dateKey ? (tt || vol > 0 ? ['', s, '', '', '', '', price, '', vol, val, tt ? tt.deals : 0, (D.fx[s] || {}).buy, (D.fx[s] || {}).sell] : null) : (hist[d] || {})[s];
      if (!r) return; wv += num_(r[8]) || 0; wt += num_(r[9]) || 0; wd += num_(r[10]) || 0; wfb += num_(r[11]) || 0; wfs += num_(r[12]) || 0;
    });
    let mcap = f.mcap > 0 ? f.mcap : NaN;
    const capRef = f.capDay ? (f.capDay < dateKey ? asOf(a, Utilities.parseDate(f.capDay, PDF_REPORT_CFG.TIME_ZONE, 'yyyy-MM-dd').getTime() + 43200000) : NaN) : rpx.last;
    if (mcap > 0 && capRef > 0 && price > 0) mcap = mcap * price / capRef;              // re-price to today's close
    const name = (tt && tt.name) || rptNameFromHist_(hist, s) || s;
    return {
      sym: s, name: name, sector: sect[s] || PDF_REPORT_CFG.SECTOR_FALLBACK[s] || 'Other / unclassified',
      cls: PDF_REPORT_CFG.ASSET_CLASS[s] || 'Equities', susp: susp,
      price: price, prev: prev, chg: chg, w: w, ytd: ytd, lo60: lo60, hi60: hi60, spark: c60.slice(-30),
      vol: vol, val: val, deals: tt ? tt.deals : 0, vwapD: vol > 0 ? val / vol : NaN, last: last,
      wVol: wv, wVal: wt, wDeals: wd, wVwap: wv ? wt / wv : NaN, wFb: wfb, wFs: wfs,
      fb: (D.fx[s] || {}).buy, fs: (D.fx[s] || {}).sell,
      pe: f.pe, pb: f.pb, dy: f.dy, mcap: mcap, prevMcap: mcap > 0 && isFinite(chg) ? mcap / (1 + chg) : NaN
    };
  }).filter(function (c) { return c.susp || c.price > 0; });

  // ---- daily totals (today + previous sessions): ordinary shares, official where the price list is in ----
  const isEq = function (s) { return !PDF_REPORT_CFG.ASSET_CLASS[s]; };
  const offTot = function (d) {
    const o = rptOff_(d); if (!o || !(o.turnover > 0)) return null;
    const f = function (k) { return d === dateKey ? rptSum_(D.counters.filter(function (c) { return isEq(c.sym); }), k === 11 ? 'fb' : 'fs') : Object.keys(hist[d] || {}).filter(isEq).reduce(function (s, x) { return s + (num_(hist[d][x][k]) || 0); }, 0); };
    return { day: d, vol: o.shares, val: o.turnover, deals: o.deals, fb: f(11), fs: f(12) };
  };
  D.sessions = last5.map(function (d) {
    const ot = offTot(d); if (ot) return ot;
    if (d === dateKey) {
      const L = D.counters.filter(function (c) { return isEq(c.sym); }); return { day: d, vol: rptSum_(L, 'vol'), val: rptSum_(L, 'val'), deals: rptSum_(L, 'deals'), fb: rptSum_(L, 'fb'), fs: rptSum_(L, 'fs') };
    }
    const h = hist[d] || {}, k = Object.keys(h).filter(isEq);
    return { day: d, vol: k.reduce(function (s, x) { return s + (num_(h[x][8]) || 0); }, 0), val: k.reduce(function (s, x) { return s + (num_(h[x][9]) || 0); }, 0), deals: k.reduce(function (s, x) { return s + (num_(h[x][10]) || 0); }, 0), fb: k.reduce(function (s, x) { return s + (num_(h[x][11]) || 0); }, 0), fs: k.reduce(function (s, x) { return s + (num_(h[x][12]) || 0); }, 0) };
  });
  // sessions whose trades were not (all) recorded live: deals and foreign flows by stock leave them out
  D.unseen = last5.filter(function (d) {
    const o = rptOff_(d); if (!o || !(o.deals > 0)) return false;
    const got = d === dateKey ? rptSum_(D.counters.filter(function (c) { return isEq(c.sym); }), 'deals') : Object.keys(hist[d] || {}).filter(isEq).reduce(function (s, x) { return s + (num_(hist[d][x][10]) || 0); }, 0);
    return got < o.deals * 0.5;
  });
  D.turn20 = days.slice(-19).map(function (d) { const ot = offTot(d); if (ot) return ot.val; const h = hist[d]; return Object.keys(h).filter(isEq).reduce(function (s, x) { return s + (num_(h[x][9]) || 0); }, 0); }).concat([D.sessions[D.sessions.length - 1].val]);
  D.usual = rptUsual_(D.turn20);
  D.prevSession = D.sessions.length > 1 ? D.sessions[D.sessions.length - 2] : null;
  D.eq = D.sessions[D.sessions.length - 1];             // today's equity totals (turnover, shares, deals)
  if (off && off.turnoverPrev > 0) D.prevSession = Object.assign({}, D.prevSession || {}, { val: off.turnoverPrev, vol: off.sharesPrev, deals: off.dealsPrev });

  // ---- market cap & indices ----
  const capL = D.counters.filter(function (c) { return c.mcap > 0 && !c.susp && c.cls === 'Equities'; });   // NASI = ordinary shares; GDR/ETF/REIT caps (e.g. DNTE's whole-company cap) would swamp it
  D.mcap = rptSum_(capL, 'mcap'); D.prevMcapSum = rptSum_(capL.filter(function (c) { return c.prevMcap > 0; }), 'prevMcap');
  D.capChg = D.prevMcapSum > 0 ? rptSum_(capL.filter(function (c) { return c.prevMcap > 0; }), 'mcap') / D.prevMcapSum - 1 : NaN;
  capL.forEach(function (c) { c.contrib = D.prevMcapSum > 0 && c.prevMcap > 0 ? (c.mcap - c.prevMcap) / D.prevMcapSum * 10000 : NaN; });   // bps of NASI move
  D.capKes = off && off.mcapBn > 0 ? off.mcapBn * 1e9 : D.mcap; D.capDay = off && off.mcapBn > 0 && off.mcapBnPrev > 0 ? off.mcapBn / off.mcapBnPrev - 1 : D.capChg;
  D.indices = rptIndices_(bss, ri, D);

  // ---- macro + global ----
  D.macro = [];
  const mg = rptSheetGrid_(CFG.SHEETS.MACRO);
  mg.forEach(function (r) { const lab = String(r[0] || '').trim(), v = num_(r[1]); if (lab && isFinite(v) && !/^indicator$/i.test(lab)) D.macro.push([lab, v, r[2] instanceof Date ? Utilities.formatDate(r[2], PDF_REPORT_CFG.TIME_ZONE, 'd MMM yyyy') : String(r[2] || '')]); });
  D.global = rptGlobal_();
  D.mkt = rptMarkets_();

  // ---- ranks ----
  const live = D.counters.filter(function (c) { return !c.susp && isFinite(c.chg); });
  D.gain = live.filter(function (c) { return c.chg > 0; }).sort(function (a, b) { return b.chg - a.chg; });
  D.lose = live.filter(function (c) { return c.chg < 0; }).sort(function (a, b) { return a.chg - b.chg; });
  D.flat = live.filter(function (c) { return c.chg === 0; });
  D.active = D.counters.filter(function (c) { return c.val > 0 && c.cls === 'Equities'; })   // same basis as the equity turnover headline
    .sort(function (a, b) { return b.val - a.val; });
  D.activeW = D.counters.filter(function (c) { return c.wVal > 0; }).sort(function (a, b) { return b.wVal - a.wVal; });
  D.totVal = rptSum_(D.counters, 'val'); D.totWVal = rptSum_(D.counters, 'wVal');
  D.summary = rptSummary_(D);
  return D;
}
/** The website's data file, or null: the report is complete without it. */
function rptSite_() {
  try {
    const r = UrlFetchApp.fetch(RPT_T.data + '?t=' + Date.now(), { muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) throw new Error('HTTP ' + r.getResponseCode());
    return JSON.parse(r.getContentText());
  } catch (e) { log_('WARN', 'PDF: site data not available: ' + e.message); return null; }
}
/** Fills market values, P/E and yields the sheet lacks (laptop off: whole columns are blank). A column is replaced only when it holds
 *  fewer than half of the site's figures, so one company without a P/E stays without. Returns {mcap, pe, dy: day} for what was filled. */
function rptLastGood_(fund, site) {
  const out = {}, E = site && site.sections && site.sections.equities; if (!E || !E.rows) return out;
  [['mcap', 'mc'], ['pe', 'pe'], ['dy', 'dy']].forEach(function (k) {
    const day = (E.fundamentalsDates || {})[k[1]], has = E.rows.filter(function (r) { return typeof r[k[1]] === 'number'; }); if (!day || !has.length) return;
    if (Object.keys(fund).filter(function (s) { return isFinite(fund[s][k[0]]); }).length >= has.length / 2) return;
    has.forEach(function (r) { const f = fund[r.s] = fund[r.s] || { pe: NaN, pb: NaN, dy: NaN, mcap: NaN, eps: NaN }; f[k[0]] = r[k[1]]; if (k[0] === 'mcap') f.capDay = day; });
    out[k[0]] = day;
  });
  return out;
}
/** The site's list of coming dates, today and the 13 days after it. */
function rptAhead_(site, key) {
  const L = site && Array.isArray(site.ahead) ? site.ahead : [], end = new Date(Date.parse(key) + 14 * 86400000).toISOString().slice(0, 10);
  return L.filter(function (x) { return x && typeof x.d === 'string' && x.t && x.d >= key && x.d < end; });
}
/** Average turnover of the sessions before today (the last figure is today's). NaN with fewer than five. */
function rptUsual_(turn) {
  const v = turn.slice(0, -1).filter(function (x) { return x > 0; });
  return v.length < 5 ? NaN : v.reduce(function (a, b) { return a + b; }, 0) / v.length;
}
function rptAgainst_(ratio) { if (!isFinite(ratio)) return ''; const p = Math.round((ratio - 1) * 100); return p ? Math.abs(p) + '% ' + (p > 0 ? 'above' : 'below') : 'in line with'; }
function rptNameFromHist_(hist, s) { const ds = Object.keys(hist).sort(); for (let i = ds.length - 1; i >= 0; i--) { const r = hist[ds[i]][s]; if (r && r[2]) return String(r[2]); } return ''; }
function rptSum_(L, k) { return L.reduce(function (s, c) { const v = c[k]; return s + (isFinite(v) ? v : 0); }, 0); }

/** Index levels: Refinitiv (Ref_Indices) with stale-value detection; NASI falls back to a cap-weighted estimate. */
function rptIndices_(bss, ri, D) {
  const di = rptDataSheet_(bss, 'data_index', ['Date', 'Index', 'Level', 'Change', 'Source']);
  const hist = {};
  if (di.getLastRow() > 1) di.getRange(2, 1, di.getLastRow() - 1, 5).getValues().forEach(function (r) { const d = rptDayKey_(r[0]); if (d && d < D.key) (hist[String(r[1])] = hist[String(r[1])] || []).push([d, num_(r[2])]); });
  Object.keys(hist).forEach(function (k) { hist[k].sort(function (a, b) { return a[0] < b[0] ? -1 : 1; }); });
  const ref = {};
  if (ri.rows) {
    const n = ri.find(['index']), l = ri.find(['level', 'last', 'value']), c = ri.find(['change %', 'change']), ts = ri.find(['close date', 'timestamp', 'time', 'as of']);
    ri.rows.forEach(function (r) { const k = String(r[n] || '').trim(); if (k) ref[k.replace(/^NSE\s?(\d+)$/i, 'NSE $1')] = { lvl: num_(r[l]), chg: c >= 0 ? num_(r[c]) / 100 : NaN, ts: ts >= 0 ? rptDayKey_(r[ts]) : '', src: 'Refinitiv' }; });
  }
  // nse.co.ke end-of-day levels (tab NSE_Indices from MktFeeds.gs): used when at least as recent as Refinitiv
  const nx = rptHeaderMap_(rptSheetGrid_('NSE_Indices'));
  if (nx.rows) {
    const n = nx.find(['index']), l = nx.find(['level']), c = nx.find(['change %']), ts = nx.find(['as of']);
    nx.rows.forEach(function (r) {
      const k = String(r[n] || '').trim(), t = rptDayKey_(r[ts]), v = num_(r[l]); if (!k || !t || !(v > 0) || t > D.key) return;
      if (!ref[k] || !ref[k].ts || t >= ref[k].ts) ref[k] = { lvl: v, chg: num_(r[c]) / 100, ts: t, src: 'NSE' };
    });
  }
  // official levels (NSE Daily Price List): today's beat every feed, earlier days repair data_index below
  const offIdx = function (day) { const o = rptOff_(day); return o && o.idx ? o.idx : {}; };
  Object.keys(offIdx(D.key)).forEach(function (k) { const x = offIdx(D.key)[k]; ref[k] = { lvl: x.l, chg: x.c === null ? NaN : x.c / (x.l - x.c), ts: D.key, src: 'NSE', off: true }; });
  // the nse.co.ke home page can show a change over two sessions: take the one-day change from that day's list
  Object.keys(ref).forEach(function (k) { const x = ref[k].ts && offIdx(ref[k].ts)[k]; if (x) { ref[k].lvl = x.l; if (x.c !== null) ref[k].chg = x.c / (x.l - x.c); } });
  // a feed close for an earlier day replaces whatever data_index holds for that day (often an estimate)
  const fixRows = [];
  Object.keys(ref).forEach(function (k) {
    const f = ref[k]; if (!f.ts || f.ts >= D.key || !(f.lvl > 0)) return;
    const h = hist[k] = (hist[k] || []).filter(function (p) { return p[0] !== f.ts; }); h.push([f.ts, f.lvl]); h.sort(function (a, b) { return a[0] < b[0] ? -1 : 1; });
    fixRows.push([f.ts, k, f.lvl, isFinite(f.chg) ? f.chg : '', f.src]);
  });
  (typeof offDays_ === 'function' ? offDays_() : []).filter(function (d) { return d < D.key; }).forEach(function (d) {
    const ix = offIdx(d);
    Object.keys(ix).forEach(function (k) {
      const h = hist[k] = (hist[k] || []).filter(function (p) { return p[0] !== d; }); h.push([d, ix[k].l]); h.sort(function (a, b) { return a[0] < b[0] ? -1 : 1; });
      for (let i = fixRows.length - 1; i >= 0; i--) if (fixRows[i][0] === d && fixRows[i][1] === k) fixRows.splice(i, 1);
      fixRows.push([d, k, ix[k].l, ix[k].c === null ? '' : ix[k].c / (ix[k].l - ix[k].c), 'NSE']);
    });
  });
  let feedStale = false;                              // the bridge fetches all indices the same way: if NASI is stale, so are the rest
  const out = PDF_REPORT_CFG.INDICES.concat([['M.CAP', 'Market capitalisation (KES bn)']]).map(function (x) {
    const k = x[0], h = hist[k] || [], prevLvl = h.length ? h[h.length - 1][1] : NaN;
    let lvl = NaN, chg = NaN, src = (ref[k] && ref[k].src) || 'Refinitiv', stale = false, lastChg = NaN, asOf = '';
    if (k === 'M.CAP') { lvl = D.capKes / 1e9; chg = D.capDay; src = D.capKes === D.mcap ? 'Computed' : 'NSE'; }
    else if (ref[k] && ref[k].off) { lvl = ref[k].lvl; chg = ref[k].chg; }
    else if (ref[k]) {
      lvl = ref[k].lvl; chg = ref[k].chg;
      if ((ref[k].ts && ref[k].ts !== D.key) || (isFinite(prevLvl) && Math.abs(lvl - prevLvl) < 1e-9)) stale = true;
      if (k === 'NASI' && src === 'Refinitiv' && isFinite(D.capChg) && isFinite(chg) && Math.abs(chg - D.capChg) > 0.004) stale = true;
      if (k === 'NASI') feedStale = stale; else if (feedStale) stale = true;
    }
    if (stale) {
      if (k === 'NASI' && isFinite(D.capChg)) {
        const base = isFinite(prevLvl) ? prevLvl : lvl;                // stale feed = previous close
        lvl = base * (1 + D.capChg); chg = D.capChg; src = 'Estimate'; stale = false;
      } else { src = src + ' (close ' + (ref[k].ts || 'n/a') + ')'; lastChg = isFinite(chg) ? chg : NaN; asOf = ref[k].ts || ''; chg = NaN; }   // v6.3: keep the last published move, shown dated
    } else if (isFinite(prevLvl) && isFinite(lvl) && k !== 'M.CAP' && !(src === 'NSE' && isFinite(chg))) chg = lvl / prevLvl - 1;   // NSE publishes its own change
    const series = h.map(function (p) { return p[1]; }).filter(function (v) { return isFinite(v); }).slice(-59).concat(isFinite(lvl) ? [lvl] : []);
    const wkRef = (function () { const cut = Utilities.formatDate(new Date(Utilities.parseDate(D.key, PDF_REPORT_CFG.TIME_ZONE, 'yyyy-MM-dd').getTime() - 7 * 86400000), PDF_REPORT_CFG.TIME_ZONE, 'yyyy-MM-dd'); let v = NaN; h.forEach(function (p) { if (p[0] <= cut) v = p[1]; }); return v; })();
    const ytdRef = (function () { const y = D.key.slice(0, 4); let v = NaN; h.forEach(function (p) { if (p[0].slice(0, 4) < y) v = p[1]; }); return v; })();
    return { key: k, name: x[1], lvl: lvl, chg: chg, src: src, stale: stale, series: series, lastChg: lastChg, asOf: asOf, w: lvl > 0 && wkRef > 0 ? lvl / wkRef - 1 : NaN, ytd: lvl > 0 && ytdRef > 0 ? lvl / ytdRef - 1 : NaN };
  });
  out.fixRows = fixRows;
  out.storeRows = out.filter(function (i) { return isFinite(i.lvl) && !i.stale; }).map(function (i) { return [D.key, i.key, i.lvl, isFinite(i.chg) ? i.chg : '', i.src]; });
  return out;
}

/** Global_* tabs (written by the global-markets bridge): headers in row 1, % values in percent units. */
function rptGlobal_() {
  const rd = function (name) {
    const g = rptSheetGrid_(name); if (g.length < 2) return null;
    const h = g[0].map(function (x) { return String(x).trim(); });
    const col = function (al) { return findCol_(h, al); };
    return { h: h, col: col, rows: g.slice(1).filter(function (r) { return r.some(function (x) { return x !== '' && x !== null; }); }) };
  };
  const G = { countries: rd('Global_Countries'), indices: rd('Global_Indices'), exchanges: rd('Global_Exchanges'), hist: {} };
  const hh = rd('Global_Index_History');
  if (hh) {
    const rows = hh.rows.slice().sort(function (a, b) { return (a[0] instanceof Date ? a[0].getTime() : Date.parse(a[0])) - (b[0] instanceof Date ? b[0].getTime() : Date.parse(b[0])); });
    hh.h.forEach(function (name, j) { if (j === 0 || !name) return; G.hist[name] = rows.map(function (r) { return num_(r[j]); }).filter(function (v) { return isFinite(v); }).slice(-60); });
  }
  G.any = !!(G.countries || G.indices);
  return G;
}

/** Mkt_Commodities / Mkt_Crypto (MktFeeds.gs): header row 1, % in percent units. */
function rptMarkets_() {
  const rd = function (name) {
    const g = rptSheetGrid_(name); if (g.length < 2) return [];
    const h = g[0].map(function (x) { return String(x).trim(); });
    return g.slice(1).filter(function (r) { return r.some(function (x) { return x !== '' && x !== null; }); }).map(function (r) {
      const o = {}; h.forEach(function (k, i) { o[k] = r[i]; }); return o;
    });
  };
  const pc = function (v) { const n = num_(v); return isFinite(n) ? n / 100 : NaN; };
  const sp = function (v) { return String(v || '').split(',').map(Number).filter(function (x) { return isFinite(x); }); };
  const com = rd('Mkt_Commodities').map(function (o) {
    return { group: String(o['Group']), name: String(o['Name']), sym: String(o['Symbol']), price: num_(o['Price']), chg: pc(o['Change %']), w1: pc(o['1W %']), m1: pc(o['1M %']),
      ytd: pc(o['YTD %']), y1: pc(o['1Y %']), cur: String(o['Currency'] || ''), unit: String(o['Unit'] || ''), kes: num_(o['Price (KES)']), status: String(o['Status'] || ''),
      time: String(o['Market Time (EAT)'] || ''), upd: String(o['Last Updated (EAT)'] || ''), spark: sp(o['Spark 30D']) };
  }).filter(function (x) { return x.name && isFinite(x.price); });
  const cry = rd('Mkt_Crypto').map(function (o) {
    return { rank: num_(o['Rank']), name: String(o['Name']), sym: String(o['Symbol']), price: num_(o['Price (USD)']), chg: pc(o['Change % 24h']), w1: pc(o['7D %']), m1: pc(o['30D %']),
      ytd: pc(o['YTD %']), y1: pc(o['1Y %']), mcap: num_(o['Market Cap (USD)']), vol: num_(o['Volume 24h (USD)']), kes: num_(o['Price (KES)']), status: String(o['Status'] || ''),
      src: String(o['Source'] || ''), upd: String(o['Last Updated (EAT)'] || ''), spark: sp(o['Spark 7D']) };
  }).filter(function (x) { return x.name && isFinite(x.price); });
  const upd = com.concat(cry).map(function (x) { return x.upd; }).filter(Boolean).sort().pop() || '';
  const age = upd ? (Date.now() - Utilities.parseDate(upd.slice(0, 16), PDF_REPORT_CFG.TIME_ZONE, 'yyyy-MM-dd HH:mm').getTime()) / 60000 : Infinity;
  return { com: com, cry: cry, any: com.length > 0 || cry.length > 0, upd: upd, stale: age > PDF_REPORT_CFG.MKT_STALE_MIN };
}

function rptStoreToday_(bss, D) {
  const dd = rptDataSheet_(bss, 'data_daily', RPT_DAILY_HDR);
  // replace today's rows (manual runs during the day overwrite earlier ones)
  if (dd.getLastRow() > 1) {
    const v = dd.getRange(2, 1, dd.getLastRow() - 1, 1).getValues(); let first = -1;
    for (let i = 0; i < v.length; i++) if (rptDayKey_(v[i][0]) === D.key) { first = i; break; }
    if (first >= 0) dd.deleteRows(first + 2, dd.getLastRow() - first - 1);
  }
  const rows = D.counters.filter(function (c) { return c.vol > 0; }).map(function (c) {
    return [D.key, c.sym, c.name, '', '', '', c.price, isFinite(c.vwapD) ? Math.round(c.vwapD * 10000) / 10000 : '', c.vol, Math.round(c.val * 100) / 100, c.deals, isFinite(c.fb) ? c.fb : '', isFinite(c.fs) ? c.fs : ''];
  });
  if (rows.length) dd.getRange(dd.getLastRow() + 1, 1, rows.length, RPT_DAILY_HDR.length).setValues(rows);
  // data_index: drop today's rows and days the feed has corrected, then add them back (sorted)
  const di = rptDataSheet_(bss, 'data_index', ['Date', 'Index', 'Level', 'Change', 'Source']);
  const add = (D.indices.fixRows || []).concat(D.indices.storeRows), drop = {};
  add.forEach(function (x) { drop[x[0] + '|' + x[1]] = 1; });
  const keep = di.getLastRow() > 1 ? di.getRange(2, 1, di.getLastRow() - 1, 5).getValues().map(function (x) { return [rptDayKey_(x[0]), String(x[1]), x[2], x[3], x[4]]; })
    .filter(function (x) { return x[0] && x[0] !== D.key && !drop[x[0] + '|' + x[1]]; }) : [];
  const all = keep.concat(add).sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : (a[1] < b[1] ? -1 : 1); });
  if (di.getLastRow() > 1) di.getRange(2, 1, di.getLastRow() - 1, 5).clearContent();
  if (all.length) { di.getRange(2, 1, all.length, 1).setNumberFormat('@'); di.getRange(2, 1, all.length, 5).setValues(all); }
}

/* ============================ narrative (auto) =============================== */
function rptPctS_(x, dp) { if (!isFinite(x)) return 'n/a'; return (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x * 100).toFixed(dp === undefined ? 2 : dp) + '%'; }
function rptMn_(x) { return isFinite(x) ? 'KES ' + (x / 1e6).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' Mn' : 'n/a'; }
function rptSummary_(D) {
  const L = [], nasi = D.indices[0], n20 = D.indices[1], n25 = D.indices[2];
  if (nasi && isFinite(nasi.lvl)) L.push('NASI ' + (nasi.chg > 0 ? 'gained ' : nasi.chg < 0 ? 'lost ' : 'was flat at ') + (nasi.chg ? rptPctS_(Math.abs(nasi.chg)).replace('+', '') + ' to ' : '') + nasi.lvl.toFixed(2) + (nasi.src === 'Estimate' ? ' (estimate from today\'s prices)' : '') + (isFinite(n20.chg) ? '; NSE 20 ' + rptPctS_(n20.chg) : isFinite(n20.lastChg) ? '; NSE 20 ' + rptPctS_(n20.lastChg) + ' (' + rptShortDay_(n20.asOf) + ' close)' : '') + (isFinite(n25.chg) ? ', NSE 25 ' + rptPctS_(n25.chg) : isFinite(n25.lastChg) ? ', NSE 25 ' + rptPctS_(n25.lastChg) + ' (' + rptShortDay_(n25.asOf) + ' close)' : '') + '.');
  const g = D.gain.length, l = D.lose.length;
  L.push('Breadth was ' + (g > l ? 'positive' : g < l ? 'negative' : 'even') + ': ' + g + ' gainers, ' + l + ' losers and ' + D.flat.length + ' unchanged' + (PDF_REPORT_CFG.SUSPENDED.length ? ' (' + D.counters.filter(function (c) { return c.susp; }).length + ' suspended)' : '') + '.');
  const con = D.counters.filter(function (c) { return isFinite(c.contrib); }).sort(function (a, b) { return b.contrib - a.contrib; });
  if (con.length > 3) {
    const up = con.filter(function (c) { return c.contrib > 0.5; }).slice(0, 3), dn = con.filter(function (c) { return c.contrib < -0.5; }).reverse().slice(0, 3);
    const f = function (c) { return c.sym + ' (' + rptPctS_(c.chg, 1) + ')'; };
    if (up.length || dn.length) L.push((up.length ? 'Support came from ' + up.map(f).join(', ') : 'No large cap gave meaningful support') + (dn.length ? '; the biggest drags were ' + dn.map(f).join(', ') : '') + '.');
  }
  if (D.totVal > 0) {
    const pv = D.prevSession ? D.prevSession.val : NaN, ag = rptAgainst_(D.eq.val / D.usual);
    L.push('Equity turnover was ' + rptMn_(D.eq.val) + (ag ? ', ' + ag + ' its 20-session average' : '') + (isFinite(pv) ? ' (previous session ' + rptMn_(pv) + ')' : '') + ', across ' + D.eq.deals.toLocaleString('en-US') + ' deals.');
    const t2 = D.active.slice(0, 2); if (t2.length === 2) L.push(t2[0].sym + ' and ' + t2[1].sym + ' were the most traded, together ' + ((t2[0].val + t2[1].val) / D.eq.val * 100).toFixed(1) + '% of equity turnover.');
  }
  if (D.gain.length && D.lose.length) {
    const near = D.counters.filter(function (c) { return !c.susp && Math.abs(c.chg) >= 0.095; }).map(function (c) { return c.sym; });
    L.push('Top gainer ' + D.gain[0].sym + ' (' + rptPctS_(D.gain[0].chg) + '), top loser ' + D.lose[0].sym + ' (' + rptPctS_(D.lose[0].chg) + ')' + (near.length ? '; at or near the 10% daily limit: ' + near.join(', ') : '') + '.');
  }
  const secs = rptSectors_(D).filter(function (s) { return isFinite(s.w) && s.n >= 2; }).sort(function (a, b) { return b.w - a.w; });
  if (secs.length >= 2) L.push('Over five sessions ' + secs[0].name + ' led (' + rptPctS_(secs[0].w, 1) + ') and ' + secs[secs.length - 1].name + ' lagged (' + rptPctS_(secs[secs.length - 1].w, 1) + ')' + (isFinite(nasi.w) ? '; NASI ' + rptPctS_(nasi.w, 1) + ' on the week' : '') + '.');
  if (D.hasForeign) {
    const fb = rptSum_(D.counters, 'fb'), fs = rptSum_(D.counters, 'fs'), part = D.totVal > 0 ? (fb + fs) / (2 * D.totVal) : NaN;
    L.push('Foreign investors were net ' + (fb >= fs ? 'buyers' : 'sellers') + ' of ' + rptMn_(Math.abs(fb - fs)) + (isFinite(part) ? ', with ' + (part * 100).toFixed(1) + '% participation' : '') + '.');
  }
  if (D.mkt && D.mkt.any) {
    const f = function (sym, arr) { return arr.filter(function (x) { return x.sym === sym; })[0]; }, B = f('BZ=F', D.mkt.com), G = f('GC=F', D.mkt.com), C = f('BTC', D.mkt.cry);
    const usd = function (x, dp) { return '$' + x.price.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp }); };
    const parts = [];
    if (B) parts.push('Brent ' + usd(B, 2) + ' (' + rptPctS_(B.chg) + ')');
    if (G) parts.push('gold ' + usd(G, 0) + '/oz (' + rptPctS_(G.chg) + ')');
    if (C) parts.push('bitcoin ' + usd(C, 0) + ' (' + rptPctS_(C.chg) + ' in 24h)');
    if (parts.length) L.push('Beyond the NSE: ' + parts.join(', ') + '.');
  }
  let t = null; try { t = rptMailData_(D, con, secs); } catch (e) { log_('WARN', 'E-mail table data failed: ' + e.message); }
  return { lines: L, t: t, subject: nasi && isFinite(nasi.lvl) ? 'NASI ' + nasi.lvl.toFixed(2) + ' (' + rptPctS_(nasi.chg) + ')' : '' };
}
/** Sector aggregates: cap-weighted w/w (equal-weighted if no caps), turnover share. */
function rptSectors_(D) {
  const by = {};
  D.counters.forEach(function (c) { (by[c.sector] = by[c.sector] || []).push(c); });
  return Object.keys(by).map(function (k) {
    const L = by[k], cw = L.filter(function (c) { return isFinite(c.w) && c.mcap > 0 && !c.susp; }), ew = L.filter(function (c) { return isFinite(c.w) && !c.susp; });
    const capW = rptSum_(cw, 'mcap');
    const w = capW > 0 ? cw.reduce(function (s, c) { return s + c.w * c.mcap; }, 0) / capW : (ew.length ? ew.reduce(function (s, c) { return s + c.w; }, 0) / ew.length : NaN);
    const d = (function () { const x = L.filter(function (c) { return isFinite(c.chg) && c.mcap > 0 && !c.susp; }), m = rptSum_(x, 'mcap'); return m > 0 ? x.reduce(function (s, c) { return s + c.chg * c.mcap; }, 0) / m : NaN; })();
    return { name: k, list: L, n: L.length, w: w, d: d, val: rptSum_(L, 'wVal'), mcap: rptSum_(L, 'mcap') };
  }).sort(function (a, b) { return b.mcap - a.mcap || (a.name < b.name ? -1 : 1); });
}

/* =========================== page canvas (cells) ============================= */
function RptPage_(name, widths) {
  this.name = name; this.w = widths; this.C = {}; this.M = []; this.H = {}; this.B = []; this.I = []; this.maxR = 0; this.defH = 16;
}
const RPT_SIGNED = [RPT_NF.pct, RPT_NF.bps, '#,##0.00;(#,##0.00)', '#,##0;(#,##0)'];
RptPage_.prototype.put = function (r, c, v, st) {
  st = st || {};
  if (!st.fc && typeof v === 'number' && isFinite(v) && RPT_SIGNED.indexOf(st.nf) >= 0) st.fc = rptChgFc_(v);   // green / red / grey from the palette
  this.C[r + ',' + c] = { v: v, st: st }; this.maxR = Math.max(this.maxR, r + ((st.span && st.span[0]) || 1) - 1);
  if (st.span && (st.span[0] > 1 || st.span[1] > 1)) this.M.push([r, c, st.span[0], st.span[1]]);
  if (st.fill) for (let i = 0; i < (st.span ? st.span[0] : 1); i++) for (let j = 0; j < (st.span ? st.span[1] : 1); j++) if (i || j) this.C[(r + i) + ',' + (c + j)] = { v: '', st: { bg: st.bg } };
  return this;
};
RptPage_.prototype.h = function (r, px) { this.H[r] = px; this.maxR = Math.max(this.maxR, r); return this; };
/** Lines: 'SOLID' = under the block, 'ROWS' = under every row, 'GAP' = white space right of the block. */
RptPage_.prototype.box = function (r, c, nr, nc, color, style) { this.B.push([r, c, nr, nc, color, style || 'SOLID']); return this; };
/** Photograph (site/assets/report/<name>.jpg) over the grid, w x h px, its left edge dx px into column c. Text must not run under it. */
RptPage_.prototype.photo = function (r, c, name, w, h, dx, dy) { this.I.push([r, c, name, w, h, dx || 0, dy || 0]); return this; };
RptPage_.prototype.footer = function (i, n, D) {
  const r = this.maxR + 2, W = this.w.length;
  this.h(r - 1, 8);
  this.put(r - 1, 1, '', { span: [1, W], fill: true });
  this.box(r - 1, 1, 1, W, RPT_T.line);
  this.put(r, 1, 'Market Pulse, ' + rptLongDate_(D.key) + '. For information only, not investment advice.', { span: [1, W - 2], sz: 7, fc: RPT_C.mute, fill: true });
  this.put(r, W - 1, 'Page ' + i + ' of ' + n, { span: [1, 2], sz: 7, fc: RPT_C.mute, ha: 'right', fill: true });
  this.h(r, 20);
};
RptPage_.prototype.flush = function (bss, index) {
  let sh = bss.getSheetByName(this.name);
  if (!sh) sh = bss.insertSheet(this.name, index);
  else { if (sh.isSheetHidden()) sh.showSheet(); bss.setActiveSheet(sh); bss.moveActiveSheet(index + 1); }
  const R = this.maxR, Cn = this.w.length;
  sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).breakApart();
  sh.clear(); sh.clearConditionalFormatRules();
  if (sh.getMaxRows() < R) sh.insertRowsAfter(sh.getMaxRows(), R - sh.getMaxRows());
  if (sh.getMaxColumns() < Cn) sh.insertColumnsAfter(sh.getMaxColumns(), Cn - sh.getMaxColumns());
  if (sh.getMaxRows() > R) sh.deleteRows(R + 1, sh.getMaxRows() - R);
  if (sh.getMaxColumns() > Cn) sh.deleteColumns(Cn + 1, sh.getMaxColumns() - Cn);
  try { sh.getImages().forEach(function (im) { im.remove(); }); } catch (e) { }
  const V = [], BG = [], FC = [], FW = [], FS = [], NF = [], HA = [], VA = [], WR = [], FF = [];
  for (let r = 1; r <= R; r++) {
    const v = [], bg = [], fc = [], fw = [], fs = [], nf = [], ha = [], va = [], wr = [], ff = [];
    for (let c = 1; c <= Cn; c++) {
      const cell = this.C[r + ',' + c], st = cell ? cell.st : {}; let val = cell ? cell.v : '';
      if (typeof val === 'number' && !isFinite(val)) val = '';
      v.push(val === null || val === undefined ? '' : val);
      bg.push(st.bg || RPT_C.white); fc.push(st.fc || RPT_C.ink); fw.push(st.b ? 'bold' : 'normal'); fs.push(Math.max(6, Math.round(st.sz || 8)));
      nf.push(st.nf || (typeof val === 'number' ? '#,##0.00' : (typeof val === 'string' && val.charAt(0) === '=' ? 'General' : '@')));
      ha.push(st.ha || (typeof val === 'number' ? 'right' : 'left')); va.push(st.va || 'middle'); wr.push(!!st.wrap); ff.push(st.ff || PDF_REPORT_CFG.FONT);
    }
    V.push(v); BG.push(bg); FC.push(fc); FW.push(fw); FS.push(fs); NF.push(nf); HA.push(ha); VA.push(va); WR.push(wr); FF.push(ff);
  }
  const rg = sh.getRange(1, 1, R, Cn);
  rg.setNumberFormats(NF).setValues(V).setBackgrounds(BG).setFontColors(FC).setFontWeights(FW).setFontSizes(FS)
    .setHorizontalAlignments(HA).setVerticalAlignments(VA).setWraps(WR).setFontFamilies(FF);
  this.M.forEach(function (m) { sh.getRange(m[0], m[1], m[2], m[3]).merge(); });
  const BS = SpreadsheetApp.BorderStyle;
  this.B.forEach(function (b) {
    const g = sh.getRange(b[0], b[1], b[2], b[3]);
    if (b[5] === 'GAP') g.setBorder(null, null, null, true, null, null, b[4], BS.SOLID_THICK);
    else if (b[5] === 'WHITE') g.setBorder(null, null, true, null, null, b[2] > 1 ? true : null, b[4], BS.SOLID_MEDIUM);
    else g.setBorder(null, null, true, null, null, b[5] === 'ROWS' && b[2] > 1 ? true : null, b[4], BS.SOLID);
  });
  this.w.forEach(function (px, i) { sh.setColumnWidth(i + 1, px); });
  // The PDF export starts text 3 px below the top of its row and cuts what passes the bottom: keep room for one full line.
  for (const k in this.C) {
    const x = this.C[k], rr = +k.split(',')[0];
    if (x.v === '' || x.v === null || x.v === undefined || (typeof x.v === 'string' && x.v.charAt(0) === '=') || (x.st.span && x.st.span[0] > 1)) continue;
    this.H[rr] = Math.max(this.H[rr] || this.defH, Math.ceil(3 + Math.max(6, Math.round(x.st.sz || 8)) * 4 / 3 * (RPT_T.lh[x.st.ff || PDF_REPORT_CFG.FONT] || 1.35)));
  }
  let r = 1;
  while (r <= R) { const hh = this.H[r] || this.defH; let k = r; while (k + 1 <= R && (this.H[k + 1] || this.defH) === hh) k++; (sh.setRowHeightsForced ? sh.setRowHeightsForced(r, k - r + 1, hh) : sh.setRowHeights(r, k - r + 1, hh)); r = k + 1; }
  sh.setHiddenGridlines(true);
  try {                                        // the three-bar mark, placed over the charcoal bar; the page is complete without it
    sh.insertImage(Utilities.newBlob(Utilities.base64Decode(RPT_LOGO), 'image/png', 'mark.png'), 1, 1, 4, 7).setWidth(16).setHeight(16);
  } catch (e) { log_('WARN', 'PDF logo: ' + e.message); }
  this.I.forEach(function (im) {
    const b = rptPhoto_(im[2]); if (!b) return;       // no photograph: the charcoal behind it stays
    try { sh.insertImage(b, im[1], im[0], im[5], im[6]).setWidth(im[3]).setHeight(im[4]); } catch (e) { log_('WARN', 'PDF photo ' + im[2] + ': ' + e.message); }
  });
};
/** One download per photograph and run. null when the website does not have it. */
const RPT_PHOTO_ = {};
function rptPhoto_(name) {
  if (RPT_PHOTO_[name] !== undefined) return RPT_PHOTO_[name];
  let b = null;
  try {
    const r = UrlFetchApp.fetch(RPT_T.photos + name + '.jpg', { muteHttpExceptions: true });
    if (r.getResponseCode() === 200) b = r.getBlob().setName(name + '.jpg'); else log_('WARN', 'PDF photo ' + name + ': HTTP ' + r.getResponseCode());
  } catch (e) { log_('WARN', 'PDF photo ' + name + ': ' + e.message); }
  return (RPT_PHOTO_[name] = b);
}
const RPT_LOGO = 'iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAAAj0lEQVR4nO3Wuw0CMRAA0d2TUyKyC6iDTugB6jl6oBPqICAjogDTg23dYGle7s9ok834A/W21pZzub1zGf2ZvRlAM4BmAM0AmgE0A2hlxCXPx7Vpmzxf7tn79vQTMIBmAM0AmgE0A2glIuL7eTXtMofjqXuX6TX9BAygGUAzgGYAzQCaATQDaAbQDKAZQPsBBMMMZP/bWt8AAAAASUVORK5CYII=';

/* --------------------------------- widgets ----------------------------------- */
function rptLongDate_(key) { return Utilities.formatDate(Utilities.parseDate(key, PDF_REPORT_CFG.TIME_ZONE, 'yyyy-MM-dd'), PDF_REPORT_CFG.TIME_ZONE, 'EEEE, d MMMM yyyy'); }
/** 'yyyy-MM-dd' -> '18 Dec' (for dated, previous-close index changes). */
function rptShortDay_(key) { try { return Utilities.formatDate(Utilities.parseDate(key, PDF_REPORT_CFG.TIME_ZONE, 'yyyy-MM-dd'), PDF_REPORT_CFG.TIME_ZONE, 'd MMM'); } catch (e) { return String(key || ''); } }
/** Same wording as the website: 'Updated at 22/12/2026; 15:52:10 EAT'. */
function rptUpdated_(d) { return 'Updated at ' + Utilities.formatDate(d || new Date(), PDF_REPORT_CFG.TIME_ZONE, 'dd/MM/yyyy; HH:mm:ss') + ' EAT'; }
/** The day in one or two short sentences: the NASI first, as on the website's home page; without its change, the breadth and the first mover. */
function rptHeadline_(D) {
  const g = D.gain.length, l = D.lose.length, live = D.basis === 'live', top = D.gain[0] || D.lose[0], x = D.indices && D.indices[0];
  const be = function (n, up, past) { return n + (live ? (n === 1 ? ' is ' : ' are ') + up : ' ' + past); };
  if (x && isFinite(x.lvl) && isFinite(x.chg)) {
    const flat = Math.abs(x.chg) < 0.00005, up = x.chg > 0, by = (x.src === 'Estimate' ? ' about ' : ' ') + Math.abs(x.chg * 100).toFixed(2) + '%', lvl = x.lvl.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return 'The NASI ' + (flat ? (live ? 'is flat at ' : 'ended flat at ') : (live ? (up ? 'is up' : 'is down') : (up ? 'rose' : 'fell')) + by + (live ? ' at ' : ' to ')) + lvl + '. ' + be(g + (g === 1 ? ' stock' : ' stocks'), 'up', 'rose') + ' and ' + be(l, 'down', 'fell') + '.';
  }
  if (!top) return 'No NSE stock ' + (live ? 'has moved so far today.' : 'changed price today.');
  return be(g + ' NSE stock' + (g === 1 ? '' : 's'), 'up', 'rose') + ' and ' + be(l, 'down', 'fell') + ', with ' + rptShortName_(String(top.name).replace(/\s*\([A-Z]{2,5}\)/, ''), 60) + (g ? ' leading at ' : ' falling most at ') + rptPctS_(top.chg, 1) + '.';
}
/** Sheets can break a line inside '+20.8%'. When the last word lands near the edge (about 36 letters a line on page 1), it starts a new line. */
function rptKeepLast_(s) {
  const w = s.split(' '), last = w.pop(); let line = '';
  w.forEach(function (x) { line = line && (line + ' ' + x).length > 36 ? x : (line ? line + ' ' : '') + x; });
  return w.join(' ') + (/%/.test(last) && (line + ' ' + last).length > 31 ? '\n' : ' ') + last;
}
/** Charcoal frame as on the website: bar with mark, name and date, then title and time of the data beside the page's photograph,
 *  and an orange line. The title keeps to the first tc columns, because a picture in Sheets covers the cells under it. */
function rptHeader_(pg, title, D, photo, asOf, opt) {
  opt = opt || {};
  const W = pg.w.length, half = Math.ceil(W / 2), T = RPT_T, day = Utilities.formatDate(Utilities.parseDate(D.key, PDF_REPORT_CFG.TIME_ZONE, 'yyyy-MM-dd'), PDF_REPORT_CFG.TIME_ZONE, 'd MMM yyyy');
  const total = pg.w.reduce(function (a, b) { return a + b; }, 0), pw = opt.photoW || 310, th = opt.titleH || 40; let tc = 0, left = 0;
  while (left + pg.w[tc] <= total - pw + 1) left += pg.w[tc++];
  const when = asOf || ((D.basis === 'official' ? 'Official close, ' + day : D.basis === 'live' ? 'Prices during trading, ' + day : 'Provisional close, ' + day + ' (NSE price list not out yet)') + '. ' + rptUpdated_());
  pg.put(1, 1, '       Market Pulse', { span: [1, half], bg: T.char, fc: T.cream, b: true, sz: 12, ff: T.title, fill: true });
  pg.put(1, half + 1, rptLongDate_(D.key) + '  ', { span: [1, W - half], bg: T.char, fc: T.railText, sz: 8, ff: T.text, ha: 'right', fill: true });
  for (let r = 2; r <= 5; r++) pg.put(r, r === 3 || r === 4 ? tc + 1 : 1, '', { span: [1, r === 3 || r === 4 ? W - tc : W], bg: T.char, fill: true });
  pg.put(3, 1, title, { span: [1, tc], bg: T.char, fc: T.cream, b: true, sz: opt.sz || 20, ff: opt.ff || T.title, fill: true, wrap: true, va: 'middle' });
  pg.put(4, 1, when, { span: [1, tc], bg: T.char, fc: T.railText, sz: when.length > 88 ? 7 : 8, fill: true });
  pg.put(6, 1, '', { span: [1, W], bg: T.orange, fill: true });
  pg.h(1, 30).h(2, 8).h(3, th).h(4, 20).h(5, 10).h(6, 3).h(7, 10);
  pg.photo(2, tc + 1, photo, pw, th + 38, Math.max(0, total - left - pw));
  return 8;
}
/** Section title, with an optional note on the right for units. */
function rptSection_(pg, r, c, span, text, right) {
  pg.put(r, c, text, { span: [1, right ? span - right.span : span], sz: 11, b: true, ff: RPT_T.head, fill: true });
  if (right) pg.put(r, c + span - right.span, right.text, { span: [1, right.span], sz: 7, fc: RPT_C.mute, ha: 'right', fill: true });
  pg.h(r, 24);
  return r + 1;
}
/** Colour block with a tab, like the website's board: 5 rows x 3 columns. x = {label, tab, value, nf, chg, chgNote, note, spark} */
function rptTile_(pg, r, c, hue, x) {
  const fc = hue === RPT_T.umber ? RPT_T.cream : RPT_T.ink, tab = x.tab || 2, st = function (o) { return Object.assign({ bg: hue, fc: fc, fill: true, ha: 'left' }, o); };
  pg.put(r, c, ' ' + x.label, st({ span: [1, tab], b: true, sz: 8, ff: RPT_T.text, va: 'bottom' }));
  pg.put(r + 1, c, typeof x.value === 'number' && isFinite(x.value) ? x.value : 'n/a', st({ span: [1, 3], b: true, sz: x.photo ? 14 : 17, ff: RPT_T.head, nf: x.nf || '#,##0.00' }));
  pg.put(r + 2, c, isFinite(x.chg) ? ' ' + (x.chg > 0 ? '▲ ' : x.chg < 0 ? '▼ ' : '– ') + rptPctS_(x.chg) + (x.chgNote || '') : '', st({ span: [1, 3], b: !x.chgNote, sz: 8 }));
  pg.put(r + 3, c, rptSpark_(x.spark, fc) || '', st({ span: [1, 3] }));
  pg.put(r + 4, c, ' ' + (x.note || ''), st({ span: [1, 3], sz: 7, ff: RPT_T.text }));
  if (x.photo) pg.photo(r + 1, c + 1, x.photo, 66, 47, 56);     // right end of the value and change rows
  pg.box(r, c, 5, 3, RPT_T.page, 'GAP');
  pg.h(r, 18).h(r + 1, 32).h(r + 2, 15).h(r + 3, 22).h(r + 4, 16);
}
function rptIndexTile_(pg, r, c, ix) {
  const today = isFinite(ix.chg), note = [];
  if (isFinite(ix.w)) note.push('Week ' + rptPctS_(ix.w)); if (isFinite(ix.ytd)) note.push('YTD ' + rptPctS_(ix.ytd));
  if (ix.stale && ix.asOf && !isFinite(ix.lastChg)) note.push('close of ' + rptShortDay_(ix.asOf));
  rptTile_(pg, r, c, ix.key === 'NASI' ? RPT_T.orange : RPT_T.cream, { label: ix.key + (ix.src === 'Estimate' ? ' (estimate)' : ''), value: ix.lvl, chg: today ? ix.chg : ix.lastChg,
    chgNote: !today && ix.asOf ? ' on ' + rptShortDay_(ix.asOf) : '', spark: ix.series, note: note.join(', ') });
}
/** Small figure: label over value, change or date at the right, thin line under. 3 columns wide. */
function rptFigure_(pg, r, c, label, v, nf, side) {
  pg.put(r, c, label, { span: [1, 3], sz: 7, fc: RPT_C.mute, fill: true, va: 'bottom' });
  pg.put(r + 1, c, isFinite(v) ? v : 'n/a', { span: [1, 2], b: true, sz: 11, ff: RPT_T.head, nf: nf, ha: 'left', fill: true });
  pg.put(r + 1, c + 2, side === undefined || side !== side ? '' : side, { nf: RPT_NF.pct, sz: typeof side === 'number' ? 8 : 7, fc: typeof side === 'number' ? undefined : RPT_C.mute, ha: 'right' });
  pg.box(r + 1, c, 1, 3, RPT_T.line); pg.box(r, c, 2, 3, RPT_T.page, 'GAP');
  pg.h(r, 14).h(r + 1, 22);
}
/** Ranking like the website's gainers and losers: the tint behind each row is as long as the move. 6 columns wide. */
function rptRank_(pg, r, c, rows, bgOn) {
  const mx = rows.reduce(function (m, x) { return Math.max(m, Math.abs(x.chg)); }, 0);
  rows.forEach(function (x) {
    const n = mx > 0 ? Math.max(1, Math.round(6 * Math.abs(x.chg) / mx)) : 0, bg = function (k) { return k <= n ? bgOn : RPT_T.page; };
    pg.put(r, c, ' ' + x.sym, { b: true, bg: bg(1) });
    pg.put(r, c + 1, rptShortName_(x.name, 20), { span: [1, 2], fc: RPT_C.mute, sz: 7, bg: bg(n >= 3 ? 1 : 2), fill: true });
    pg.put(r, c + 3, x.price, { nf: RPT_NF.px, bg: bg(4) });
    pg.put(r, c + 4, '', { bg: bg(5) });
    pg.put(r, c + 5, x.chg, { nf: RPT_NF.pct, b: true, bg: bg(6) });
    r++;
  });
  if (rows.length) pg.box(r - rows.length, c, rows.length, 6, RPT_T.page, 'WHITE');
  else { pg.put(r, c, 'None today', { span: [1, 6], fc: RPT_C.mute, fill: true }); r++; }
  return r;
}
/** Simple table: cols = [{h, k(row)->value, span, nf, ha, color?}] */
function rptTable_(pg, r, c, cols, rows, opt) {
  opt = opt || {};
  let cc = c; const top = r;
  cols.forEach(function (col) { pg.put(r, cc, String(col.h), { span: [1, col.span || 1], sz: 7, fc: RPT_C.mute, ha: col.ha || (col.num ? 'right' : 'left'), fill: true }); cc += col.span || 1; });
  r++;
  rows.forEach(function (row) {
    let x = c;
    cols.forEach(function (col) {
      const st = { span: [1, col.span || 1], nf: col.nf, ha: col.ha, fill: true, b: !!col.b, sz: col.sz || opt.sz || 8 };
      if (col.fc) st.fc = col.fc(row);
      pg.put(r, x, col.k(row), st); x += col.span || 1;
    });
    r++;
  });
  if (!rows.length) { pg.put(r, c, opt.empty || 'No data today', { span: [1, cc - c], fc: RPT_C.mute, fill: true }); r++; }
  pg.box(top, c, r - top, cc - c, RPT_T.line, 'ROWS');
  return r;
}
/** Sparkline. Without a colour it is green when the series ends higher than it starts and red when lower, as on the website. */
function rptSpark_(vals, color, kind) {
  const v = (vals || []).filter(function (x) { return isFinite(x); }).map(function (x) { return Math.round(x * 10000) / 10000; });
  if (v.length < 2) return '';
  color = color || rptChgFc_(v[v.length - 1] - v[0]);
  const opt = kind === 'column' ? '{"charttype","column";"color","' + color + '";"empty","zero"}' : '{"charttype","line";"color","' + color + '";"linewidth",1.6}';
  return '=SPARKLINE({' + v.join(',') + '},' + opt + ')';
}
function rptRangeBar_(lo, hi, px) {
  if (!(hi > lo) || !(px > 0)) return '';
  const pos = Math.max(0, Math.min(1, (px - lo) / (hi - lo)));
  return '=SPARKLINE(' + (Math.round(pos * 1000) / 1000) + ',{"charttype","bar";"max",1;"color1","' + RPT_T.brass + '";"color2","' + RPT_T.line + '"})';
}
function rptMix_(a, b, t) {
  const p = function (h) { return [1, 3, 5].map(function (i) { return parseInt(h.substr(i, 2), 16); }); }, A = p(a), B = p(b);
  return '#' + A.map(function (x, i) { const v = Math.round(x + (B[i] - x) * t); return (v < 16 ? '0' : '') + v.toString(16); }).join('').toUpperCase();
}
function rptHeatColor_(x, cap) {
  const H = RPT_C.heat;
  if (!isFinite(x)) return H.nodata;
  if (Math.abs(x) < 0.00005) return H.flat;
  const t = Math.abs(x) * 100 / cap + 1e-9;
  return (x > 0 ? H.up : H.down)[t >= 1 ? 3 : t >= 0.6 ? 2 : t >= 0.2 ? 1 : 0];
}
/** White or ink, whichever has the higher contrast on this background. */
function rptOnColor_(bg) {
  const lum = function (h) { return [1, 3, 5].reduce(function (s, i, k) { const v = parseInt(h.substr(i, 2), 16) / 255; return s + [0.2126, 0.7152, 0.0722][k] * (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)); }, 0); };
  const L = lum(bg); return 1.05 / (L + 0.05) > (L + 0.05) / (lum(RPT_T.ink) + 0.05) ? '#FFFFFF' : RPT_T.ink;
}
/** Company name without legal suffixes, cut to n characters. */
function rptShortName_(s, n) {
  s = String(s || '').replace(/\b(Limited|Ltd\.?|PLC|Plc|Holdings?|Company|Co\.)(?=\s|$)/g, '').replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1).trim() + '…' : s;
}
function rptChgFc_(x) { return !isFinite(x) || x === 0 ? RPT_C.mute : (x > 0 ? RPT_C.up : RPT_C.down); }

/* ================================ PAGE 1 ===================================== */
const RPT_GRID = [62, 62, 62, 62, 62, 62, 62, 62, 62, 62, 62, 62];
function rptPage1_(D) {
  const pg = new RptPage_('p1', RPT_GRID);
  const hl = rptHeadline_(D);
  let r = rptHeader_(pg, rptKeepLast_(hl), D, 'p1', '', { sz: 17, ff: RPT_T.head, titleH: hl.length > 68 ? 90 : 64 });
  D.indices.slice(0, 4).forEach(function (ix, i) { rptIndexTile_(pg, r, 1 + i * 3, ix); });
  r += 6; pg.h(r - 1, 6);
  // --- market totals
  const ps = D.prevSession, chgOf = function (a, b) { return a > 0 && b > 0 ? a / b - 1 : NaN; }, pos = function (x) { return x > 0 ? x : NaN; };
  [['Market cap (KES bn)', D.capKes / 1e9, D.capDay, '#,##0.00'],
    [D.usual > 0 ? 'Turnover (KES Mn), against 20-day average' : 'Equity turnover (KES Mn)', D.eq.val / 1e6, D.usual > 0 ? chgOf(D.eq.val, D.usual) : ps ? chgOf(D.eq.val, ps.val) : NaN, '#,##0.00'],
    ['Shares traded (Mn)', D.eq.vol / 1e6, ps ? chgOf(D.eq.vol, ps.vol) : NaN, '#,##0.00'],
    ['Deals', D.eq.deals, ps ? chgOf(D.eq.deals, ps.deals) : NaN, '#,##0']].forEach(function (k, i) { rptFigure_(pg, r, 1 + i * 3, k[0], pos(k[1]), k[3], k[2]); });
  r += 3; pg.h(r - 1, 8);
  // --- breadth
  const nS = D.counters.filter(function (c) { return c.susp; }).length;
  pg.put(r, 1, D.gain.length + ' up, ' + D.lose.length + ' down, ' + D.flat.length + ' unchanged' + (nS ? ', ' + nS + ' suspended' : ''), { span: [1, 4], b: true, sz: 8, fill: true });
  pg.put(r, 5, '=SPARKLINE({' + D.gain.length + ',' + D.flat.length + ',' + D.lose.length + '},{"charttype","bar";"color1","' + RPT_T.up + '";"color2","' + RPT_T.flat + '";"color3","' + RPT_T.down + '"})', { span: [1, 8], fill: true });
  pg.h(r, 16); r += 2; pg.h(r - 1, 8);
  // --- left: highlights and index movers; right: rankings
  const top = r;
  let L = rptSection_(pg, r, 1, 6, 'Highlights'); const h0 = L;
  // the breadth bar above and the rankings beside say these two already; the e-mail keeps them
  D.summary.lines.filter(function (t) { return !/^Breadth was/.test(t) && !(/^Top gainer/.test(t) && !/daily limit/.test(t)); }).slice(0, 7).forEach(function (t) { pg.put(L, 1, t, { span: [2, 6], wrap: true, sz: 8, ff: RPT_T.text, fill: true }); if (t.length > 118) pg.h(L, 22).h(L + 1, 22); L += 2; pg.box(L - 1, 1, 1, 6, RPT_T.line); });
  L++;
  L = rptSection_(pg, L, 1, 6, 'What moved the NASI', { text: 'basis points', span: 2 });
  const con = D.counters.filter(function (c) { return isFinite(c.contrib); }).sort(function (a, b) { return b.contrib - a.contrib; });
  const cols = function (h) { return [{ h: h, k: function (x) { return x.sym; }, b: true }, { h: 'Points', k: function (x) { return Math.round(x.contrib * 10) / 10; }, nf: RPT_NF.bps, ha: 'right' }, { h: 'Day', k: function (x) { return x.chg; }, nf: RPT_NF.pct, ha: 'right' }]; };
  const none = con.length ? 'None' : 'No market caps today';     // the Refinitiv columns can be empty
  rptTable_(pg, L, 1, cols('Support'), con.filter(function (x) { return x.contrib > 0; }).slice(0, 4), { empty: none });
  L = rptTable_(pg, L, 4, cols('  Drag').map(function (c, i) { return i ? c : { h: c.h, k: function (x) { return '  ' + x.sym; }, b: true }; }), con.filter(function (x) { return x.contrib < 0; }).slice(-4).reverse(), { empty: con.length ? '  None' : '  No market caps today' });
  let R2 = rptSection_(pg, top, 7, 6, ' Top gainers');
  R2 = rptRank_(pg, R2, 7, D.gain.slice(0, 5), RPT_T.upBg) + 1;
  R2 = rptSection_(pg, R2, 7, 6, ' Top losers');
  R2 = rptRank_(pg, R2, 7, D.lose.slice(0, 5), RPT_T.downBg) + 1;
  R2 = rptSection_(pg, R2, 7, 6, ' Most traded');
  R2 = rptTable_(pg, R2, 7, [{ h: '  Stock', k: function (x) { return '  ' + x.sym; }, b: true, span: 2 }, { h: 'Turnover (KES Mn)', k: function (x) { return x.val / 1e6; }, nf: RPT_NF.mn, span: 2, ha: 'right' }, { h: 'Share of equities', k: function (x) { return D.eq.val ? x.val / D.eq.val : ''; }, nf: '0.0%', span: 2, ha: 'right' }], D.active.slice(0, 5));
  if (D.hasForeign) {
    const fb = rptSum_(D.counters, 'fb'), fs = rptSum_(D.counters, 'fs'); r = Math.max(L, R2) + 1; pg.h(r - 1, 8);
    r = rptSection_(pg, r, 1, 12, 'Foreign investors');
    [['Bought (KES Mn)', fb / 1e6, '#,##0.00'], ['Sold (KES Mn)', fs / 1e6, '#,##0.00'], ['Net (KES Mn)', (fb - fs) / 1e6, '#,##0.00;(#,##0.00)'], ['Share of turnover', D.totVal > 0 ? (fb + fs) / (2 * D.totVal) : NaN, '0.0%']].forEach(function (x, i) { rptFigure_(pg, r, 1 + i * 3, x[0], x[1], x[2]); });
    r += 3; pg.h(r - 1, 8);
  } else { r = Math.max(L, R2) + 1; pg.h(r - 1, 8); }
  // --- rates & FX
  r = rptSection_(pg, r, 1, 12, 'Rates and FX');
  const want = [/central bank rate/i, /91-day/i, /kesonia/i, /inflation/i, /usd\/kes/i, /eur\/kes/i, /gbp\/kes/i, /kes\/ugx/i, /commercial lending/i, /savings rate/i, /deposit rate/i, /jpy/i];
  const mac = want.map(function (re) { return D.macro.filter(function (m) { return re.test(m[0]); })[0]; }).filter(Boolean).slice(0, 12), macR = Math.ceil(mac.length / 4) * 2;
  mac.forEach(function (m, i) { const p = /%/.test(m[0]); rptFigure_(pg, r + Math.floor(i / 4) * 2, 1 + (i % 4) * 3, m[0].replace(/\s*\(%\)/, ''), p ? m[1] / 100 : m[1], p ? '0.00%' : '#,##0.00', m[2]); });
  if (!mac.length) pg.put(r, 1, 'No rates today.', { span: [1, 12], fc: RPT_C.mute, fill: true });
  r += (macR || 1) + 1; pg.h(r - 1, 8);
  // --- the days ahead, in two columns
  const next = (D.ahead || []).slice(0, 8), half = Math.ceil(next.length / 2);
  if (next.length) {
    r = rptSection_(pg, r, 1, 12, 'The next two weeks');
    next.forEach(function (x, i) {
      const rr = r + i % half, c = i < half ? 1 : 7;
      pg.put(rr, c, (c > 1 ? '  ' : '') + rptShortDay_(x.d), { b: true, sz: 7 });
      pg.put(rr, c + 1, x.t.length > 74 ? x.t.slice(0, 73) + '…' : x.t, { span: [1, 5], sz: 7, ff: RPT_T.text, fill: true });
    });
    pg.box(r, 1, half, 12, RPT_T.line, 'ROWS');
    r += half + 1; pg.h(r - 1, 8);
  }
  // --- largest companies
  const big = D.counters.filter(function (c) { return c.mcap > 0 && !c.susp && c.cls === 'Equities'; }).sort(function (a, b) { return b.mcap - a.mcap; }).slice(0, 8);
  if (big.length) {
    r = rptSection_(pg, r, 1, 12, 'Largest companies', D.lastGood.mcap ? { text: 'Shares in issue as of ' + rptShortDay_(D.lastGood.mcap) + ', at today\'s prices', span: 6 } : null);
    r = rptTable_(pg, r, 1, [
      { h: 'Stock', k: function (x) { return x.sym; }, b: true },
      { h: 'Company', k: function (x) { return rptShortName_(x.name, 32); }, span: 3 },
      { h: 'Market cap (KES bn)', k: function (x) { return x.mcap / 1e9; }, nf: '#,##0.0', span: 2, ha: 'right' },
      { h: 'Weight', k: function (x) { return D.mcap > 0 ? x.mcap / D.mcap : ''; }, nf: '0.0%', ha: 'right' },
      { h: 'Day', k: function (x) { return x.chg; }, nf: RPT_NF.pct, ha: 'right' },
      { h: 'Week', k: function (x) { return isFinite(x.w) ? x.w : ''; }, nf: RPT_NF.pct, ha: 'right' },
      { h: 'YTD', k: function (x) { return isFinite(x.ytd) ? x.ytd : ''; }, nf: RPT_NF.pct, ha: 'right' },
      { h: 'P/E', k: function (x) { return x.pe > 0 ? x.pe : ''; }, nf: '0.0"x"', ha: 'right' },
      { h: 'Yield', k: function (x) { return x.dy > 0 ? x.dy / 100 : ''; }, nf: '0.0%', ha: 'right' }], big);
  }
  return pg;
}

/* ================================ PAGE 2 ===================================== */
function rptPage2_(D) {
  const TW = 87, GW = 5, W = [], N = 8;
  for (let i = 0; i < N; i++) { W.push(TW); if (i < N - 1) W.push(GW); }
  const pg = new RptPage_('p2', W), wk = PDF_REPORT_CFG.HEATMAP_BASIS === 'week';
  let r = rptHeader_(pg, 'Heatmap, ' + (wk ? 'change over five sessions' : 'change today'), D, 'p2', '', { photoW: 276 });
  const L = D.counters.slice().sort(function (a, b) { return a.sym < b.sym ? -1 : 1; });
  const basis = function (c) { return wk ? (isFinite(c.w) ? c.w : c.chg) : c.chg; }, cnt = function (f) { return L.filter(function (c) { return !c.susp && f(basis(c)); }).length; };
  const s = L.filter(function (c) { return c.susp; }).length, nd = cnt(function (x) { return !isFinite(x); });
  const H = RPT_C.heat, cap = PDF_REPORT_CFG.HEAT_CAP, a = cap / 5, b = cap * 3 / 5;
  [[cnt(function (x) { return x > 0; }) + ' up', H.up[2]], [cnt(function (x) { return x < 0; }) + ' down', H.down[2]], [cnt(function (x) { return x === 0; }) + ' unchanged', H.flat], [s + ' suspended', H.susp]]
    .concat(nd ? [[nd + ' no data', H.nodata]] : [])
    .forEach(function (x, i) { pg.put(r, 1 + i * 2, x[0], { bg: x[1], fc: rptOnColor_(x[1]), b: true, sz: 8, ha: 'center' }); });
  pg.h(r, 20).h(r + 1, 5); r += 2;
  [['−' + cap + '% or more', H.down[3]], ['−' + b + ' to −' + cap + '%', H.down[2]], ['−' + a + ' to −' + b + '%', H.down[1]], ['0 to −' + a + '%', H.down[0]],
    ['0 to +' + a + '%', H.up[0]], ['+' + a + ' to +' + b + '%', H.up[1]], ['+' + b + ' to +' + cap + '%', H.up[2]], ['+' + cap + '% or more', H.up[3]]]
    .forEach(function (x, i) { pg.put(r, 1 + i * 2, x[0], { bg: x[1], fc: rptOnColor_(x[1]), sz: 7, ha: 'center' }); });
  pg.h(r, 16); r += 2; pg.h(r - 1, 10);
  L.forEach(function (c, i) {
    const row = r + Math.floor(i / N) * 5, col = 1 + (i % N) * 2;
    const x = basis(c), bg = c.susp ? H.susp : rptHeatColor_(x, cap), fc = rptOnColor_(bg);
    pg.put(row, col, ' ' + c.sym, { bg: bg, fc: fc, b: true, sz: 9, va: 'bottom' });
    pg.put(row + 1, col, ' ' + rptShortName_(c.name, 18), { bg: bg, fc: fc, sz: 6 });
    pg.put(row + 2, col, c.susp ? 'Suspended' : (isFinite(x) ? x : 'n/a'), { bg: bg, fc: fc, b: !c.susp, sz: c.susp ? 8 : 11, ha: 'center', nf: RPT_NF.pct });
    pg.put(row + 3, col, c.price > 0 ? c.price : '', { bg: bg, fc: fc, sz: 7, ha: 'right', nf: '"KES "#,##0.00" "', va: 'top' });
    pg.h(row, 18).h(row + 1, 14).h(row + 2, 24).h(row + 3, 16).h(row + 4, 5);
  });
  r += Math.ceil(L.length / N) * 5;
  if (wk) { pg.put(r, 1, 'A stock with no price a week ago shows today\'s change.', { span: [1, W.length], sz: 7, fc: RPT_C.mute, fill: true }); pg.h(r, 14); r++; }
  return pg;
}

/* ================================ PAGE 3 ===================================== */
/** Sector statistics, split over two pages at a sector boundary so the type stays readable. Returns an array of pages. */
/** The first page takes as many sectors as fit in one A4 sheet; the rest share the second with the activity tables. */
function rptPage3_(D) {
  const secs = rptSectors_(D), ROOM = 58; let n = 0, cut = 0;            // rows a sheet holds, sector names included
  while (cut < secs.length && n + secs[cut].n + 1 <= ROOM) n += secs[cut++].n + 1;
  if (cut === 0) cut = 1;
  const rest = secs.slice(cut), pg = rptPage3Part_(D, rest, 1, 2);
  return [rptPage3Part_(D, secs.slice(0, cut), 0, 2), pg];
}
function rptPage3Part_(D, secList, part, nParts) {
  const fx = D.hasForeign;
  const W = [46, 116, 48, 52, 54, 48, 46, 56, 48, 58, 36, 38, 60, 72].concat(fx ? [44] : []);
  const pg = new RptPage_('p3' + (nParts > 1 ? String.fromCharCode(97 + part) : ''), W), NC = W.length;
  let r = rptHeader_(pg, part ? (secList.length ? 'Sectors and activity' : 'Activity') : 'Sectors', D, part ? 'p4' : 'p3', '', { photoW: 312 });
  if (secList.length) {
  ['Stock', 'Company', 'Price', 'Day', 'Week', 'VWAP (5d)', '60d low', '60-day range', '60d high', 'YTD', 'P/E', 'Yield', 'Volume (5d)', 'Turnover (5d)'].concat(fx ? ['Foreign'] : [])
    .forEach(function (h, i) { pg.put(r, i + 1, h, { sz: 7, fc: RPT_C.mute, ha: i < 2 ? 'left' : i === 7 ? 'center' : 'right', wrap: true, va: 'bottom' }); });
  pg.h(r, 24); r++;
  }
  secList.forEach(function (s) {
    const g = { bg: RPT_T.tint, fill: true };
    pg.put(r, 1, s.name, Object.assign({ span: [1, 4], sz: 9, b: true }, g));
    pg.put(r, 5, isFinite(s.w) ? s.w : '', Object.assign({ b: true, sz: 7, nf: RPT_NF.pct, ha: 'right' }, g));
    pg.put(r, 6, '', Object.assign({ span: [1, 5] }, g));
    pg.put(r, 11, 'share of all turnover', Object.assign({ span: [1, 3], sz: 7, fc: RPT_C.mute, ha: 'right' }, g));
    pg.put(r, 14, D.totWVal > 0 ? s.val / D.totWVal : '', { b: true, nf: '0.00%', bg: RPT_T.tint, ha: 'right' });
    if (fx) pg.put(r, 15, '', { bg: RPT_T.tint });
    pg.h(r, 18); r++;
    const first = r;
    s.list.slice().sort(function (a, b) { return (b.mcap || 0) - (a.mcap || 0) || (a.sym < b.sym ? -1 : 1); }).forEach(function (c) {
      const dim = c.susp ? RPT_C.mute : RPT_C.ink;
      const v = [c.sym, rptShortName_(c.name, 23), c.price, c.susp ? '' : c.chg, c.susp ? '' : c.w, c.wVwap, c.lo60, c.susp ? 'Suspended' : rptRangeBar_(c.lo60, c.hi60, c.price), c.hi60, c.ytd,
        c.pe > 0 ? c.pe : (c.pe < 0 ? 'neg.' : ''), c.dy > 0 ? c.dy / 100 : '', c.wVol || '', c.wVal || ''].concat(fx ? [c.wVal > 0 ? (c.wFb + c.wFs) / (2 * c.wVal) : ''] : []);
      const nf = ['@', '@', RPT_NF.px, RPT_NF.pct, RPT_NF.pct, RPT_NF.px, RPT_NF.px, '@', RPT_NF.px, RPT_NF.pct, '0.0"x"', '0.0%', RPT_NF.int, RPT_NF.int, '0.0%'];
      v.forEach(function (x, j) { pg.put(r, j + 1, x, { nf: nf[j], fc: j < 2 || (c.susp && j === 7) ? dim : undefined, b: j === 0, sz: 7, ha: j < 2 ? 'left' : j === 7 ? 'center' : 'right' }); });
      r++;
    });
    pg.box(first, 1, r - first, NC, RPT_T.line, 'ROWS');
  });
  if (part < nParts - 1) return pg;
  pg.h(r, 5); r++;
  pg.put(r, 1, 'Week = against the close five sessions ago. VWAP (5d) = turnover divided by volume over five sessions. The 60-day bar runs from the 60-session low to the high. A sector\'s week is weighted by market cap.' +
    (D.lastGood.pe || D.lastGood.dy ? ' P/E and yield are of ' + rptShortDay_(D.lastGood.pe || D.lastGood.dy) + '.' : ''), { span: [2, NC], sz: 7, fc: RPT_C.mute, wrap: true, va: 'top', fill: true });
  pg.h(r, 13).h(r + 1, 13);
  r += 3; pg.h(r - 1, 6);
  r = rptActivity_(pg, r, D);
  rptAbout_(pg, r, D);
  return pg;
}

/** Last five sessions, asset classes and the week's most traded, on the 14 columns of the sector table. */
function rptActivity_(pg, r, D) {
  r = rptSection_(pg, r, 1, 14, 'Last five sessions, equities');
  const ses = D.sessions.map(function (s, i) { return { s: s, prev: i ? D.sessions[i - 1] : null }; });
  r = rptTable_(pg, r, 1, [
    { h: 'Session', k: function (x) { return rptShortDay_(x.s.day); }, span: 2, b: true },
    { h: 'Turnover (KES Mn)', k: function (x) { return x.s.val / 1e6; }, nf: RPT_NF.mn, span: 2, ha: 'right' },
    { h: 'Day', k: function (x) { return x.prev && x.prev.val > 0 ? x.s.val / x.prev.val - 1 : ''; }, nf: RPT_NF.pct, ha: 'right' },
    { h: 'Against average', k: function (x) { return D.usual > 0 ? x.s.val / D.usual - 1 : ''; }, nf: RPT_NF.pct, span: 2, ha: 'right' },
    { h: 'Shares (Mn)', k: function (x) { return x.s.vol / 1e6; }, nf: RPT_NF.mn, span: 2, ha: 'right' },
    { h: 'Deals', k: function (x) { return x.s.deals; }, nf: RPT_NF.int, ha: 'right' },
    { h: 'Average deal (KES)', k: function (x) { return x.s.deals ? x.s.val / x.s.deals : ''; }, nf: RPT_NF.int, span: 3, ha: 'right' },
    D.hasForeign ? { h: 'Net foreign (Mn)', k: function (x) { return (x.s.fb - x.s.fs) / 1e6; }, nf: '#,##0.00;(#,##0.00)', ha: 'right' } : { h: '', k: function () { return ''; } }], ses, { sz: 7 });
  r++; pg.h(r - 1, 8);
  const top = r, cls = {};
  let L = rptSection_(pg, top, 1, 7, 'By asset class, five sessions');
  D.counters.forEach(function (c) { const a = cls[c.cls] = cls[c.cls] || { val: 0, deals: 0, n: 0 }; a.val += c.wVal || 0; a.deals += c.wDeals || 0; a.n++; });
  L = rptTable_(pg, L, 1, [
    { h: 'Class', k: function (x) { return x[0]; }, b: true }, { h: 'Listed', k: function (x) { return x[1].n; }, nf: RPT_NF.int, ha: 'right' },
    { h: 'Turnover (KES Mn)', k: function (x) { return x[1].val / 1e6; }, nf: RPT_NF.mn, span: 2, ha: 'right' },
    { h: 'Deals', k: function (x) { return x[1].deals; }, nf: RPT_NF.int, ha: 'right' },
    { h: 'Share of all', k: function (x) { return D.totWVal ? x[1].val / D.totWVal : ''; }, nf: '0.00%', span: 2, ha: 'right' }], ['Equities', 'REITs', 'ETFs', 'GDRs'].filter(function (k) { return cls[k]; }).map(function (k) { return [k, cls[k]]; }), { sz: 7 });
  L++; pg.put(L, 1, 'Equity turnover, last ' + D.turn20.length + ' sessions', { span: [1, 7], sz: 7, fc: RPT_C.mute, fill: true });
  pg.put(L + 1, 1, rptSpark_(D.turn20.map(function (v) { return v / 1e6; }), RPT_T.accent, 'column') || '', { span: [2, 7], fill: true }); L += 3;
  let R2 = rptSection_(pg, top, 8, 7, '  Most traded, five sessions');
  R2 = rptTable_(pg, R2, 8, [
    { h: '   Stock', k: function (x) { return '   ' + x.sym; }, b: true },
    { h: 'Turnover (KES Mn)', k: function (x) { return x.wVal / 1e6; }, nf: RPT_NF.mn, span: 2, ha: 'right' },
    { h: 'Share', k: function (x) { return D.totWVal ? x.wVal / D.totWVal : ''; }, nf: '0.0%', ha: 'right' },
    { h: 'VWAP', k: function (x) { return x.wVwap; }, nf: RPT_NF.px, span: 2, ha: 'right' },
    { h: 'Week', k: function (x) { return x.w; }, nf: RPT_NF.pct, ha: 'right' }], D.activeW.slice(0, 7), { sz: 7 });
  r = Math.max(L, R2) + 1; pg.h(r - 1, 8);
  if (D.hasForeign) {
    r = rptSection_(pg, r, 1, 14, 'Foreign flows by stock, five sessions', { text: 'KES', span: 2 });
    const fl = D.counters.filter(function (c) { return c.wFb || c.wFs; }).sort(function (a, b) { return Math.abs(b.wFb - b.wFs) - Math.abs(a.wFb - a.wFs); }).slice(0, 5);
    r = rptTable_(pg, r, 1, [
      { h: 'Stock', k: function (x) { return x.sym; }, b: true, span: 2 },
      { h: 'Bought', k: function (x) { return x.wFb; }, nf: RPT_NF.int, span: 3, ha: 'right' }, { h: 'Sold', k: function (x) { return x.wFs; }, nf: RPT_NF.int, span: 3, ha: 'right' },
      { h: 'Net', k: function (x) { return x.wFb - x.wFs; }, nf: '#,##0;(#,##0)', span: 3, ha: 'right' },
      { h: 'Foreign share of turnover', k: function (x) { return x.wVal ? (x.wFb + x.wFs) / (2 * x.wVal) : ''; }, nf: '0.0%', span: 3, ha: 'right' }], fl, { sz: 7 }) + 1;
    pg.h(r - 1, 8);
  }
  return r;
}

/** The one place that names sources, like the website's footer. */
function rptAbout_(pg, r, D) {
  const W = pg.w.length, crySrc = D.mkt.cry.length ? (D.mkt.cry[0].src || 'CoinGecko').replace(/ \(.*$/, '') : '';
  r = rptSection_(pg, r, 1, W, 'About the data');
  [(D.basis === 'official' ? 'Closes, volumes, index levels and market totals come from the NSE Daily Price List. The official close is the day\'s average price weighted by volume; under 100 shares, the previous close stands.'
    : D.basis === 'live' ? 'Prices are the last trades on AIB-AXYS DigiTrader. Official closes replace them after the session.'
    : 'Closes are provisional: the volume-weighted average of the recorded trades, by the NSE rule, because the official list was not out. A minute with over 300 trades can be under-counted.') +
    ' An estimated NASI is the last published close moved by the market-cap-weighted change of today\'s prices.',
  (D.unseen.length ? 'Not recorded live: ' + D.unseen.map(rptShortDay_).join(', ') + '; deals by class' + (D.hasForeign ? ' and foreign flows' : '') + ' leave these out. ' : '') + 'Trades and deals: AIB-AXYS DigiTrader. Company market caps, P/E and yields: LSEG Refinitiv' +
    (Object.keys(D.lastGood).length ? ' (the last good ones, ' + Object.keys(D.lastGood).map(function (k) { return D.lastGood[k]; }).sort().filter(function (d, i, a) { return a.indexOf(d) === i; }).map(rptShortDay_).join(' and ') + ')' : '') + '. Rates and FX: Central Bank of Kenya. ' +
    (D.mkt.com.length ? 'World indices and commodities: Yahoo Finance, with exchange delays. ' : '') + (crySrc ? 'Crypto data provided by ' + crySrc + '. ' : '') + 'Bonds and derivatives are not included.'
  ].forEach(function (t) { pg.put(r, 1, t, { span: [2, W], wrap: true, sz: 7, ff: RPT_T.text, va: 'top', fc: RPT_C.mute, fill: true }); pg.h(r, 14).h(r + 1, 14); r += 2; });
  return r;
}

/* ================================ WORLD ===================================== */
/** World indices, commodities and crypto (Global_* and Mkt_* tabs) on one page. */
function rptWorld_(D) {
  const pg = new RptPage_('p4', RPT_GRID), G = D.global, M = D.mkt, Z = PDF_REPORT_CFG.TIME_ZONE;
  const upd = function () { try { return Utilities.parseDate(M.upd.slice(0, 16), Z, 'yyyy-MM-dd HH:mm'); } catch (e) { return null; } }();
  let r = rptHeader_(pg, M.any && G.any ? 'World, commodities, crypto' : G.any ? 'World markets' : 'Commodities and crypto', D, M.any ? 'p6' : 'p5', M.any ? (upd ? rptUpdated_(upd) : 'Time of the last update is not known') : 'Latest prices in local currency');
  const find = function (sym, arr) { return arr.filter(function (x) { return x.sym === sym; })[0]; };
  if (M.any) {
    [[find('BZ=F', M.com), 'Brent', 'tile-rig', 'USD per barrel'], [find('GC=F', M.com), 'Gold', 'tile-gold', 'USD per ounce'], [find('KC=F', M.com), 'Coffee', 'tile-coffee', 'US cents per pound'], [find('BTC', M.cry), 'Bitcoin', 'tile-bitcoin', 'USD, 24 hours']].forEach(function (t, i) {
      const x = t[0] || {};
      rptTile_(pg, r, 1 + i * 3, RPT_T.umber, { photo: t[2], label: t[1], tab: 1, value: x.price, chg: x.chg, spark: x.spark, note: t[3] + (isFinite(x.kes) ? ', KES ' + Math.round(x.kes).toLocaleString('en-US') : '') });
    });
    r += 6; pg.h(r - 1, 10);
  }
  if (G.indices) {
    const c = G.indices.col, ix = { mkt: c(['market']), idx: c(['index']), last: c(['last']), chg: c(['change %']), w: c(['1w %']), m: c(['1m %']), ytd: c(['ytd %']), y: c(['1y %']) }, seen = {};
    const g = function (row, k) { return ix[k] >= 0 ? row[ix[k]] : ''; }, pc = function (v) { const n = num_(v); return isFinite(n) ? n / 100 : ''; };
    const list = G.indices.rows.filter(function (row) { const m = String(g(row, 'mkt')); return (seen[m] = (seen[m] || 0) + 1) <= (/united states|^us$/i.test(m) ? 4 : 2); }).slice(0, 14);   // the leading ones of each market
    r = rptSection_(pg, r, 1, 12, 'World indices', { text: 'Darkest shade: 3% day, 5% week, 10% month, 20% YTD and year', span: 6 });
    const SP = [3, 2, 1, 1, 1, 1, 1, 1, 1], top = r; let cc = 1;
    ['Index', 'Market', 'Last', 'Day', 'Week', 'Month', 'YTD', 'Year', '   60 days'].forEach(function (h, i) { pg.put(r, cc, h, { span: [1, SP[i]], sz: 7, fc: RPT_C.mute, fill: true, ha: i >= 2 && i <= 7 ? 'right' : 'left' }); cc += SP[i]; });
    r++;
    list.forEach(function (row) {
      let x = 6;
      pg.put(r, 1, String(g(row, 'idx')), { span: [1, 3], sz: 7, b: true, fill: true }).put(r, 4, String(g(row, 'mkt')), { span: [1, 2], sz: 7, fc: RPT_C.mute, fill: true }).put(r, x++, num_(g(row, 'last')), { nf: '#,##0.00', ha: 'right', sz: 7 });
      ['chg', 'w', 'm', 'ytd', 'y'].forEach(function (k, i) { const v = pc(g(row, k)), bg = v === '' ? RPT_C.white : rptHeatColor_(v, [3, 5, 10, 20, 20][i]); pg.put(r, x++, v, { nf: RPT_NF.pct, ha: 'right', sz: 7, bg: bg, fc: rptOnColor_(bg) }); });
      pg.put(r, x, rptSpark_(G.hist[String(g(row, 'idx'))] || []), {}); pg.h(r, 15); r++;
    });
    pg.box(top, 1, r - top, 12, RPT_T.line, 'ROWS');
    r++; pg.h(r - 1, 8);
  }
  if (!M.any) return pg;
  const pct = function (h, k) { return { h: h, k: function (x) { return isFinite(x[k]) ? x[k] : ''; }, nf: RPT_NF.pct, ha: 'right' }; }, dag = function (x) { return x.status === 'Stale' ? ' †' : ''; };
  if (M.com.length) {
    r = rptSection_(pg, r, 1, 12, 'Commodities');
    r = rptTable_(pg, r, 1, [
      { h: 'Commodity', k: function (x) { return x.name + dag(x); }, span: 2, b: true }, { h: 'Group', k: function (x) { return x.group; }, fc: function () { return RPT_C.mute; } }, { h: 'Unit', k: function (x) { return x.unit; }, fc: function () { return RPT_C.mute; } },
      { h: 'Last', k: function (x) { return x.price; }, nf: '#,##0.00', ha: 'right' }, pct('Day', 'chg'), pct('Week', 'w1'), pct('Month', 'm1'), pct('YTD', 'ytd'),
      { h: 'KES', k: function (x) { return isFinite(x.kes) ? x.kes : ''; }, nf: '#,##0', ha: 'right' }, { h: '   30 days', k: function (x) { return rptSpark_(x.spark); }, span: 2 }],
      ['Energy', 'Metals', 'Agriculture'].reduce(function (a, g) { return a.concat(M.com.filter(function (x) { return x.group === g; })); }, []), { sz: 7 }) + 1; pg.h(r - 1, 8);
  }
  if (M.cry.length) {
    const top = M.cry.slice(0, 8);
    r = rptSection_(pg, r, 1, 12, 'Crypto, largest ' + top.length);
    r = rptTable_(pg, r, 1, [
      { h: 'Coin', k: function (x) { return x.sym + '  ' + rptShortName_(x.name, 20) + dag(x); }, span: 3, b: true }, { h: 'Price (USD)', k: function (x) { return x.price; }, nf: '#,##0.00##', ha: 'right' },
      pct('24 hours', 'chg'), pct('7 days', 'w1'), pct('YTD', 'ytd'), { h: 'Cap ($bn)', k: function (x) { return isFinite(x.mcap) ? x.mcap / 1e9 : ''; }, nf: '#,##0.0', ha: 'right' },
      { h: 'KES', k: function (x) { return isFinite(x.kes) ? x.kes : ''; }, nf: '#,##0.00', ha: 'right', span: 2 }, { h: '   7 days', k: function (x) { return rptSpark_(x.spark); }, span: 2 }], top, { sz: 7 }) + 1; pg.h(r - 1, 8);
  }
  const old = M.com.concat(M.cry).some(function (x) { return x.status === 'Stale'; });
  pg.put(r, 1, (M.stale ? 'These prices have not been updated since ' + M.upd + ' EAT. ' : '') + 'KES is the US dollar price at the latest USD/KES rate. USc = US cents.' + (old ? ' † = no new price; the last good one is shown.' : ''), { span: [1, 12], sz: 7, fc: M.stale ? RPT_T.down : RPT_C.mute, fill: true });
  return pg;
}
