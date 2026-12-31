/**
 * MailRelay.gs - connects the website's accounts to this workbook's Gmail and PDF report.
 *
 *   Daily report     scheduledMarketPdf_ (16:00 EAT) calls mpSendDaily_: the usual fixed recipients, plus
 *                    everyone who subscribed on the website (market report, with or without their portfolio).
 *   On-demand report "Generate report now" on the website -> Supabase edge function "reports" -> doPost ->
 *                    mpRunQueue_: builds a fresh PDF, e-mails it, and puts it in the person's account.
 *   mail.send        plain e-mail for other edge functions (market alerts).
 *   backup.save      daily copy of the website's accounts and portfolios, kept in a private Drive folder.
 *
 * Install once: see apps-script/MAIL_RELAY_INSTALL.md (paste, two one-line edits, new version, run mpSetup).
 * Holdings never touch this workbook's sheets: the portfolio part arrives ready made for each e-mail.
 * No new permissions: uses Gmail, Drive and UrlFetch, which the report already uses.
 */
var MP_CFG = {
  API: 'https://gxevlmvpeydjoxwcyxuk.supabase.co/functions/v1/reports',
  BACKUP_FOLDER: 'Market Pulse backups (private)', BACKUP_DAYS: 14, BACKUP_WEEKS: 8,   // the privacy notice on the website depends on this
  BUILD_MAX_MS: 6 * 60000                     // a script can't run longer than 6 minutes, so an older build lock is dead
};

var MP_OLD_ = 'The web app still runs the old code. Deploy > Manage deployments > pencil > Version: New version > Deploy, then run mpSetup again.';

/** Run from the editor. Makes a secret and gives it to the website, which first calls this web app back
 *  to check that it holds the same secret. No code to paste. Then checks both directions. */
function mpSetup() {
  var p = PropertiesService.getScriptProperties();
  if (!p.getProperty('MP_RELAY_SECRET')) {
    var secret = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    p.setProperty('MP_RELAY_SECRET', secret);                                  // first, because the website's check needs it
    try { mpCall_({ action: 'pair', secret: secret }); }
    catch (e) { p.deleteProperty('MP_RELAY_SECRET'); var why = /not_connected/.test(e.message) ? MP_OLD_ : 'Not connected: ' + e.message; console.log(why); return why; }
  }
  var t = mpCall_({ action: 'selftest' }), msg, gap = mpFilesGap_();
  if (t.ok && gap) msg = 'CONNECTED, but on-demand reports are off: ' + gap;
  else if (t.ok) msg = 'CONNECTED. Subscriptions and on-demand reports are live.';
  else if (t.error === 'not_connected') msg = MP_OLD_;
  else msg = 'Paired, but the website could not reach this script: ' + t.error;
  console.log(msg);
  return msg;
}

/** First line of doPost (RefBridge.gs) calls this. Returns null for anything that is not ours. */
function mpRoute_(e) {
  var b; try { b = JSON.parse(e.postData.contents); } catch (x) { return null; }
  if (!b || !b.mp) return null;
  var secret = PropertiesService.getScriptProperties().getProperty('MP_RELAY_SECRET'), out;
  try {
    if (!secret || b.mpSecret !== secret) out = { ok: false, error: 'bad relay secret' };
    else if (b.mp === 'ping') out = { ok: true };
    else if (b.mp === 'mail.send') out = mpMailSend_(b);
    else if (b.mp === 'report.run') out = mpRunQueue_();
    else if (b.mp === 'backup.save') out = mpBackupSave_(b);
    else out = { ok: false, error: 'unknown action' };
  } catch (err) { log_('WARN', 'Mail relay ' + b.mp + ': ' + err.message); out = { ok: false, error: String(err.message || err) }; }
  out.mp = 1;
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function mpCall_(body) {
  var r = UrlFetchApp.fetch(MP_CFG.API, { method: 'post', contentType: 'application/json', payload: JSON.stringify(body), muteHttpExceptions: true,
    headers: { 'x-relay-secret': PropertiesService.getScriptProperties().getProperty('MP_RELAY_SECRET') || '' } });
  var j; try { j = JSON.parse(r.getContentText()); } catch (x) { j = {}; }
  if (r.getResponseCode() !== 200) throw new Error('website answered ' + r.getResponseCode() + ': ' + (j.error || ''));
  return j;
}

function mpMailSend_(b) {
  var to = String(b.to || '').trim();
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(to)) return { ok: false, error: 'one valid address is needed' };
  if (!b.subject || !(b.text || b.html)) return { ok: false, error: 'subject and text are needed' };
  var opt = { name: 'NSE Market Pulse' }; if (b.html) opt.htmlBody = String(b.html);
  GmailApp.sendEmail(to, String(b.subject).slice(0, 200), String(b.text || 'Open this e-mail in an app that shows HTML.'), opt);
  return { ok: true };
}

/* ---------------------------------------------------------------- daily backup */
function mpSha_(bytes) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes).map(function (x) { return ('0' + (x & 255).toString(16)).slice(-2); }).join('');
}

function mpBackupFolder_() {
  var p = PropertiesService.getScriptProperties(), id = p.getProperty('MP_BACKUP_FOLDER_ID'), d = null;
  if (id) { try { d = DriveApp.getFolderById(id); if (d.isTrashed()) d = null; } catch (e) { d = null; } }
  if (!d) { d = DriveApp.createFolder(MP_CFG.BACKUP_FOLDER); p.setProperty('MP_BACKUP_FOLDER_ID', d.getId()); }
  // These files hold other people's data, so nothing is saved where anyone but the owner can look.
  if (d.getSharingAccess() !== DriveApp.Access.PRIVATE || d.getEditors().length || d.getViewers().length) throw new Error('the backup folder in Google Drive is shared. Make it private again.');
  return d;
}

/** Saves one copy, reads it back, and only then lets go of old ones (Drive's bin empties after 30 days).
 *  Kept: every copy of the last 14 days, and the newest of each week for eight weeks. */
function mpBackupSave_(b) {
  var name = String(b.name || ''), ours = /^Market_Pulse_backup_(\d{4}-\d\d-\d\d)\.sql(\.locked)?$/;
  if (!ours.test(name) || !b.content) return { ok: false, error: 'a file name and its content are needed' };
  var d = mpBackupFolder_(), f = d.createFile(Utilities.newBlob(String(b.content), 'text/plain', name)), sha = mpSha_(f.getBlob().getBytes());
  if (sha !== b.sha) { f.setTrashed(true); return { ok: false, error: 'the saved file does not match what was sent' }; }
  var old = [], it = d.getFiles(), x;
  while (it.hasNext()) { x = it.next(); if (x.getId() !== f.getId() && ours.test(x.getName())) old.push(x); }
  var day = function (n) { return Math.round(Date.parse(ours.exec(n)[1] + 'T00:00:00Z') / 864e5); }, today = day(name), weeks = {}, kept = 1;
  old = old.filter(function (o) { if (day(o.getName()) !== today) return true; o.setTrashed(true); return false; });   // a second copy on the same day replaces the first
  old.sort(function (a, c) { return a.getName() < c.getName() ? 1 : -1; });
  weeks[Math.floor((today + 3) / 7)] = true;   // weeks run from Monday to Sunday
  old.forEach(function (o) {
    var n = day(o.getName()), w = Math.floor((n + 3) / 7), age = today - n, newest = !weeks[w]; weeks[w] = true;
    if (age < MP_CFG.BACKUP_DAYS || (newest && age <= MP_CFG.BACKUP_WEEKS * 7)) kept++; else o.setTrashed(true);
  });
  return { ok: true, sha: sha, kept: kept };
}

/* ---------------------------------------------------------------- one build at a time */
/** exportMarketPdf_ goes through here, so the 16:00 run and on-demand runs never share the builder file. */
function mpLocked_(dateKey, suffix, opt) {
  var p = PropertiesService.getScriptProperties(), me = Utilities.getUuid(), t0 = Date.now(), o = {};
  Object.keys(opt || {}).forEach(function (k) { o[k] = opt[k]; }); o.mpLocked = true;
  for (;;) {
    var cur = (p.getProperty('MP_BUILD_LOCK') || '').split('|');
    if (!cur[1] || Date.now() - Number(cur[1]) > MP_CFG.BUILD_MAX_MS) {
      p.setProperty('MP_BUILD_LOCK', me + '|' + Date.now()); Utilities.sleep(400);
      if ((p.getProperty('MP_BUILD_LOCK') || '').split('|')[0] === me) break;     // nobody else took it at the same moment
    }
    if (Date.now() - t0 > 150000) throw new Error('another report is still being built');
    Utilities.sleep(3000);
  }
  try { return exportMarketPdf_(dateKey, suffix, o); }
  finally { if ((p.getProperty('MP_BUILD_LOCK') || '').split('|')[0] === me) p.deleteProperty('MP_BUILD_LOCK'); }
}

/* ---------------------------------------------------------------- daily report */
/** Replaces the plain rptMail_ call in scheduledMarketPdf_. If the website is unreachable the fixed list still gets its mail. */
function mpSendDaily_(f, n) {
  var c = null;
  if (PropertiesService.getScriptProperties().getProperty('MP_RELAY_SECRET')) {
    try { c = mpCall_({ action: 'claim', kind: 'daily' }); } catch (e) { log_('WARN', 'Subscribers could not be read, fixed recipients only: ' + e.message); }
  }
  if (!c) { rptMail_(f, n); return; }
  // An address with its own setting on the website follows that setting, so nobody gets the mail twice or after unsubscribing.
  var all = PDF_REPORT_CFG.RECIPIENTS, keep = all.split(',').map(function (x) { return x.trim(); })
    .filter(function (x) { return x && c.suppress.indexOf(x.toLowerCase()) < 0; });
  if (keep.length) { PDF_REPORT_CFG.RECIPIENTS = keep.join(','); try { rptMail_(f, n); } finally { PDF_REPORT_CFG.RECIPIENTS = all; } }
  var sent = c.items.filter(function (it) { return mpDeliver_(f, n, it, 'daily', c.manageUrl); }).length;
  log_('MAIL', 'Daily report: ' + sent + ' of ' + c.items.length + ' website subscribers.');
}

/* ---------------------------------------------------------------- on-demand report */
/** The daily report and the web app can run as two Google accounts. The builder file and its folder belong to the first.
 *  Without this check rptBuilder_ would quietly start a new, empty builder and the daily report would lose its history. */
function mpFilesGap_() {
  var p = P_(), b = p.getProperty('RPT_BUILDER_ID'), d = p.getProperty('PDF_FOLDER_ID');
  try { if (d) DriveApp.getFolderById(d).getName(); if (b) SpreadsheetApp.openById(b).getName(); return ''; }
  catch (e) { return 'share the Drive folder "' + PDF_REPORT_CFG.FOLDER + '" (Editor) with the account that runs the web app.'; }
}

function mpRunQueue_() {
  var c = mpCall_({ action: 'claim', kind: 'manual' }); if (!c.items.length) return { ok: true, sent: 0 };
  var n = nowEAT_(), f = null, sent = 0;
  try {
    var gap = mpFilesGap_(); if (gap) throw new Error(gap);
    var st = marketState_(n, manualHolidays_(), ss_().getSheetByName(CFG.SHEETS.DASH).getRange('B7').getValue() === true);
    // Before the open and on closed days the report covers the last completed session, not an empty day.
    var key = st.dayOpen && n.mins >= CFG.CONT_START ? n.key : P_().getProperty('ARCHIVED') || n.key;
    f = exportMarketPdf_(key, 'ondemand_' + p2_(n.hh) + p2_(n.mm), { force: true, noStore: true });
    if (!f) throw new Error('history rebuild still running');
    n.reportKey = key;
  } catch (e) {
    c.items.forEach(function (it) { try { mpCall_({ action: 'done', id: it.id, ok: false, error: e.message }); } catch (x) { } });
    throw e;
  }
  c.items.forEach(function (it) { if (mpDeliver_(f, n, it, 'manual', c.manageUrl)) sent++; });
  try { f.setTrashed(true); } catch (e) { }                // the person has it by e-mail and in their account
  log_('MAIL', 'On-demand report: ' + sent + ' of ' + c.items.length + ' sent.');
  return { ok: true, sent: sent };
}

/** One e-mail to one person. Never throws: a failure is reported back and the next person still gets theirs. */
function mpDeliver_(f, n, it, kind, manageUrl) {
  try {
    var manual = kind === 'manual', pf = null, uploaded = false, files = [f.getBlob()];
    if (it.scope === 'portfolio') {
      try { pf = mpCall_({ action: 'portfolio', id: it.id }); files.push(Utilities.newBlob(Utilities.base64Decode(pf.pdf), 'application/pdf', 'Portfolio_Overview_' + (n.reportKey || n.key) + '.pdf')); }
      catch (e) { log_('WARN', 'Portfolio overview failed: ' + e.message); }
    }
    if (it.uploadUrl) {
      var up = UrlFetchApp.fetch(it.uploadUrl, { method: 'put', contentType: 'application/pdf', payload: f.getBlob().getBytes(), muteHttpExceptions: true });
      uploaded = up.getResponseCode() === 200;
    }
    var m = mpCompose_(n, it, manual, pf, manageUrl);
    var opt = { attachments: files, name: 'NSE Market Pulse' }; if (m.html) opt.htmlBody = m.html;
    GmailApp.sendEmail(it.email, m.subject, m.text, opt);
    mpCall_({ action: 'done', id: it.id, ok: true, uploaded: uploaded, portfolio: !!pf });
    return true;
  } catch (e) {
    log_('WARN', 'Report e-mail failed: ' + e.message);
    try { mpCall_({ action: 'done', id: it.id, ok: false, error: e.message }); } catch (x) { }
    return false;
  }
}

function mpCompose_(n, it, manual, pf, manageUrl) {
  var s = JSON.parse(P_().getProperty('PDF_LAST_SUMMARY') || '{}'), date = rptLongDate_(n.reportKey || n.key), at = p2_(n.hh) + ':' + p2_(n.mm) + ' EAT';
  var failed = it.scope === 'portfolio' && !pf, sorry = 'Your portfolio overview could not be prepared this time, so this is the market report only.';
  var intro = manual ? 'You asked for this report on the website at ' + at + '. It is separate from the automatic daily e-mail.' : 'This is your automatic daily report.';
  intro += pf ? ' Two PDFs are attached: the market report and your portfolio overview.' : ' The market report is attached as a PDF.';
  if (failed) intro += ' ' + sorry;
  var out = {
    subject: (manual ? 'On-demand report, ' + at : 'Daily report') + ' | NSE Market Pulse | ' + date + (s.subject ? ' | ' + s.subject : ''),
    text: [intro, ''].concat(s.lines || []).concat(['', it.unsubscribeUrl ? 'Unsubscribe: ' + it.unsubscribeUrl : '', 'Manage reports: ' + manageUrl, '', 'Informational only, not investment advice.']).join('\n'),
    html: ''
  };
  if (!s.t) return out;
  try {
    var h = rptMailHtml_(s, date, ''), link = function (u, t) { return '<a href="' + rptMailEsc_(u) + '" style="color:#B8430A;">' + t + '</a>'; };
    var foot = (pf ? pf.html : '') + '<tr><td style="padding:0 24px 20px 24px;font:14px/21px Lora,Georgia,serif;color:#6A6359;">' +
      (it.unsubscribeUrl ? 'You get this because you subscribed to the daily report. ' + link(it.unsubscribeUrl, 'Unsubscribe') + ' &middot; ' : '') + link(manageUrl, 'Manage reports') + '</td></tr>';
    // The Drive file is private to the workbook's owner, so its button gives way to the portfolio block and the links.
    var i = h.indexOf('Open the PDF in Drive'), a = h.lastIndexOf('<tr>', i), z = h.indexOf('</tr>', i) + 5;
    if (i < 0) throw new Error('button not found');
    h = h.slice(0, a) + foot + h.slice(z);
    out.html = h.replace("Today's report is attached as a PDF. The key numbers:", rptMailEsc_(intro)).replace('>Market Pulse<', '>Market Pulse <span style="font-weight:normal;font-size:13px;color:#CFC7BA;">' + (manual ? 'on-demand report' : 'daily report') + '</span><');
  } catch (e) { log_('WARN', 'Report HTML failed, plain text sent: ' + e.message); }
  return out;
}
