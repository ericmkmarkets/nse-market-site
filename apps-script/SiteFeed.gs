/**
 * SiteFeed.gs — read-only JSON feed for the Market Pulse website.
 *
 * Add this as a NEW file in the sheet's Apps Script project (do not replace
 * other files). It defines doGet only; RefBridge.gs keeps its doPost.
 *
 *   ?v=live          NSE status, live ticker prices, sectors, CBK macro. Prices come straight from the last pull:
 *                    Code.gs hands them over with siteFeedPush_ before it writes the sheet. The rest is read from the
 *                    sheet once a minute. Without a newer push the prices come from the sheet too, at most every 20 s.
 *   ?v=news          15-20 market headlines with images (cached 5 h)
 *   ?v=news&force=1  refetch headlines now (at most once every 5 min)
 *   &callback=fn     JSONP wrapper (optional)
 *
 * It only reads the Dashboard, Raw_Tables, Sectors and NSE_Indices tabs. It never touches
 * Portfolio/Watchlist and never takes the script lock, so it cannot block tick_.
 */

var SITEFEED = {
  LIVE_TTL_SEC: 20,        // how long an answer read from the sheet is kept
  BASE_TTL_SEC: 60,        // the same while prices are being pushed
  PUSH_FRESH_SEC: 180,     // a push younger than this counts as being pushed
  NEWS_TTL_SEC: 5 * 3600,
  NEWS_FORCE_MIN_SEC: 300,
  NEWS_MAX: 20,
  NEWS_MIN: 18,
  FEEDS: [
    { cat: 'Kenya markets', name: 'Kenyan Wall Street', max: 4, url: 'https://news.google.com/rss/search?q=site:kenyanwallstreet.com+when:7d&hl=en-KE&gl=KE&ceid=KE:en' },
    { cat: 'Kenya markets', max: 4, url: 'https://news.google.com/rss/search?q=%22Nairobi+Securities+Exchange%22+OR+%22NSE%22+shares+Kenya+when:3d&hl=en-KE&gl=KE&ceid=KE:en' },
    { cat: 'Kenya business', name: 'Capital FM Business', max: 3, url: 'https://capitalfm.africa/business/feed/' },
    { cat: 'Fixed income', max: 3, url: 'https://news.google.com/rss/search?q=Kenya+(%22treasury+bond%22+OR+%22T-bill%22+OR+Eurobond+OR+%22CBK+rate%22)+when:7d&hl=en-KE&gl=KE&ceid=KE:en' },
    { cat: 'Global markets', name: 'Yahoo Finance', max: 3, url: 'https://finance.yahoo.com/news/rssindex' },
    { cat: 'Global markets', name: 'CNBC', max: 2, url: 'https://www.cnbc.com/id/100003114/device/rss/rss.html' },
    { cat: 'Commodities', name: 'OilPrice.com', max: 2, url: 'https://oilprice.com/rss/main' },
    { cat: 'Commodities', max: 2, url: 'https://news.google.com/rss/search?q=(gold+OR+%22crude+oil%22+OR+coffee+OR+tea)+prices+when:2d&hl=en&gl=US&ceid=US:en' },
    { cat: 'Crypto', name: 'Cointelegraph', max: 2, url: 'https://cointelegraph.com/rss' }
  ]
};

function doGet(e) {
  var p = (e && e.parameter) || {};
  var out;
  try {
    out = p.v === 'news' ? siteNews_(p.force === '1') : siteLive_();
  } catch (err) {
    out = { ok: false, error: String(err && err.message || err) };
  }
  var body = JSON.stringify(out);
  if (p.callback && /^[A-Za-z_$][\w$.]{0,60}$/.test(p.callback)) {
    return ContentService.createTextOutput(p.callback + '(' + body + ');').setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(body).setMimeType(ContentService.MimeType.JSON);
}

// ---------------------------------------------------------------- live data
/** Called by pullTables_ (Code.gs) as soon as DigiTrader has answered. rows: [symbol, price, change, previous close, change %]; asOf: 'yyyy-MM-dd HH:mm:ss EAT'. */
function siteFeedPush_(rows, asOf) {
  if (!rows || !rows.length || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} EAT$/.test(asOf)) return;
  CacheService.getScriptCache().put('sitefeed_prices', JSON.stringify({ asOf: asOf, at: Date.now(), rows: rows }), 21600);
}
function siteLive_() {
  var cache = CacheService.getScriptCache(), push = null, base = null;
  try { push = JSON.parse(cache.get('sitefeed_prices') || 'null'); } catch (e) { push = null; }
  try { base = JSON.parse(cache.get('sitefeed_base') || 'null'); } catch (e) { base = null; }
  if (!base) {
    base = siteBase_();
    cache.put('sitefeed_base', JSON.stringify(base), push && Date.now() - push.at < SITEFEED.PUSH_FRESH_SEC * 1000 ? SITEFEED.BASE_TTL_SEC : SITEFEED.LIVE_TTL_SEC);
  }
  var sectors = base.sectors || {}; delete base.sectors;
  if (push && push.rows && push.asOf > String((base.equities && base.equities.asOf) || '')) {   // same time format, so text order is time order
    var rows = [];
    for (var i = 0; i < push.rows.length; i++) { var r = sfRow_(push.rows[i], sectors); if (r) rows.push(r); }
    if (rows.length) { base.equities = { asOf: push.asOf, rows: rows }; if (base.status) base.status.lastPull = push.asOf; }
  }
  base.generatedAt = new Date().toISOString();
  return base;
}
/** One price row for the site, from cells or numbers; null when the first cell is not a ticker. */
function sfRow_(v, sectors) {
  var s = String(v[0] === null || v[0] === undefined ? '' : v[0]).trim();
  if (!s || !/^[A-Z0-9.&-]{1,12}$/.test(s)) return null;
  var price = sfNum_(v[1]), chg = sfNum_(v[2]), prev = sfNum_(v[3]), pct = sfNum_(v[4]);
  var calc = price !== null && prev ? (price / prev - 1) * 100 : null;
  if (pct === null || (calc !== null && Math.abs(calc - pct) > 0.06)) pct = calc;
  return { s: s, p: price, c: chg, pc: prev, pct: pct === null ? null : Math.round(pct * 10000) / 10000, sec: sectors[s] || 'Unclassified' };
}
function siteBase_() {

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var tz = ss.getSpreadsheetTimeZone();
  var out = { ok: true, v: 'live' };

  // Dashboard: status block + CBK macro block
  var dash = ss.getSheetByName('Dashboard');
  if (dash) {
    var dr = dash.getRange(1, 1, Math.min(dash.getLastRow(), 60), 3);
    var d = dr.getDisplayValues(), dv = dr.getValues();
    var map = {};
    for (var i = 0; i < d.length; i++) if (d[i][0]) map[String(d[i][0]).trim()] = String(d[i][1]).trim();
    out.status = {
      sheetTime: map['Date / time'] || null, dayStatus: map['Day status'] || null, reason: map['Reason'] || null,
      session: map['Session phase'] || null, lastPull: map['Last live pull'] || null, feed: /lock|login|password|credential|error|fail|expired/i.test(map['Feed status'] || '') ? 'Paused' : map['Feed status'] || null,
      lastArchived: map['Last archived day'] || null
    };
    var m = [];
    var h = -1;
    for (i = 0; i < d.length; i++) if (String(d[i][0]).trim() === 'Indicator') { h = i; break; }
    if (h >= 0) for (i = h + 1; i < d.length && d[i][0]; i++) {
      var val = sfNum_(d[i][1]);
      // As-of dates go out as yyyy-MM-dd so the site never has to guess between 12/08 and 08/12
      var asOf = dv[i][2] instanceof Date ? Utilities.formatDate(dv[i][2], tz, 'yyyy-MM-dd') : String(d[i][2]).trim();
      if (val !== null) m.push({ name: String(d[i][0]).trim(), value: val, asOf: asOf });
    }
    out.macro = m;
  }

  // Sectors map
  var sectors = {};
  var sec = ss.getSheetByName('Sectors');
  if (sec && sec.getLastRow() > 1) {
    var sv = sec.getRange(1, 1, sec.getLastRow(), 2).getDisplayValues();
    for (i = 0; i < sv.length; i++) if (sv[i][0] && sv[i][1] && sv[i][0] !== 'Symbol') sectors[String(sv[i][0]).trim()] = String(sv[i][1]).trim();
  }

  // Raw_Tables: "Ticker Prices (N rows)" block -> Symbol, Price, Change, Prev, Change %
  var raw = ss.getSheetByName('Raw_Tables');
  if (raw) {
    var rv = raw.getRange(1, 1, Math.min(raw.getLastRow(), 250), 5).getDisplayValues();
    var t = -1, title = '';
    for (i = 0; i < rv.length; i++) {
      var a = String(rv[i][0]);
      if (/^RAW TABLES/i.test(a)) title = a;
      if (/^Ticker Prices/i.test(a)) { t = i; break; }
    }
    var rows = [];
    if (t >= 0) {
      for (i = t + 2; i < rv.length; i++) {
        var row = sfRow_(rv[i], sectors);
        if (!row) break;
        rows.push(row);
      }
    }
    var asOf = (title.match(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})? ?EAT/) || [null])[0];
    out.equities = { asOf: asOf || (out.status && out.status.lastPull) || null, rows: rows };
  }

  // NSE_Indices (nse.co.ke end of day, written by MktFeeds.gs) if present
  var ni = ss.getSheetByName('NSE_Indices');
  if (ni && ni.getLastRow() > 1) {
    var nv = ni.getRange(1, 1, Math.min(ni.getLastRow(), 10), 5).getValues();
    out.indices = [];
    for (i = 1; i < nv.length; i++) {
      if (!nv[i][0] || typeof nv[i][1] !== 'number') continue;
      var ao = nv[i][4] instanceof Date ? Utilities.formatDate(nv[i][4], tz || 'Africa/Nairobi', 'yyyy-MM-dd') : String(nv[i][4]).trim();
      out.indices.push({ name: String(nv[i][0]).trim(), level: nv[i][1], chg: typeof nv[i][2] === 'number' ? nv[i][2] : null, pct: typeof nv[i][3] === 'number' ? nv[i][3] : null, asOf: ao });
    }
  }

  out.sectors = sectors;   // for the pushed rows; taken out before the answer goes out
  return out;
}

function sfNum_(x) {
  if (x === null || x === undefined) return null;
  if (typeof x === 'number') return isFinite(x) ? x : null;
  var s = String(x).trim();
  if (!s || /^(n\/?a|-+|—)$/i.test(s)) return null;
  var body = s.replace(/^[▲▼]\s*/, '').replace(/^ksh\s*/i, '');
  var neg = /▼/.test(s) || /^\(.*\)%?$/.test(body.replace(/ksh\s*/i, '')) || /^-/.test(body);
  var mm = s.replace(/,/g, '').match(/\d+(\.\d+)?/);
  if (!mm) return null;
  var v = parseFloat(mm[0]);
  return neg ? -v : v;
}

// ---------------------------------------------------------------- news
function siteNews_(force) {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('sitefeed_news');
  var cached = hit ? JSON.parse(hit) : null;
  if (cached) {
    var age = (Date.now() - new Date(cached.fetchedAt).getTime()) / 1000;
    if (!force || age < SITEFEED.NEWS_FORCE_MIN_SEC) { cached.cached = true; return cached; }
  }
  var fresh = sfBuildNews_(UrlFetchApp);
  // keep the old list if every feed failed
  if (!fresh.items.length && cached) { cached.cached = true; cached.note = 'Feeds unavailable, showing previous list'; return cached; }
  cache.put('sitefeed_news', JSON.stringify(fresh), Math.min(SITEFEED.NEWS_TTL_SEC, 21600));
  return fresh;
}

/** Fetch + parse every feed, choose images, cap per category. fetcher = UrlFetchApp (or a test double). */
function sfBuildNews_(fetcher) {
  var feeds = SITEFEED.FEEDS;
  var reqs = feeds.map(function (f) { return { url: f.url, muteHttpExceptions: true, followRedirects: true, headers: { 'User-Agent': 'Mozilla/5.0 (MarketPulse news reader)' } }; });
  var resps = fetcher.fetchAll(reqs);
  var all = [], seen = {}, errors = [];
  for (var i = 0; i < feeds.length; i++) {
    var r = resps[i];
    if (!r || r.getResponseCode() !== 200) { errors.push(feeds[i].url.slice(0, 60) + ' -> ' + (r ? r.getResponseCode() : 'no response')); continue; }
    var items = sfParseFeed_(r.getContentText(), feeds[i]).filter(function (x) { return sfIsNews_(x, Date.now()); }).slice(0, feeds[i].max || 3);
    for (var j = 0; j < items.length; j++) {
      var key = items[j].title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 70);
      if (seen[key]) continue;
      seen[key] = 1;
      all.push(items[j]);
    }
  }
  all = all.slice(0, SITEFEED.NEWS_MAX + 4);

  // og:image for direct (non Google News) links that came without a picture
  var need = all.filter(function (x) { return !x.image && !/news\.google\.com/.test(x.link); }).slice(0, 10);
  if (need.length) {
    var pr = fetcher.fetchAll(need.map(function (x) { return { url: x.link, muteHttpExceptions: true, followRedirects: true, headers: { 'User-Agent': 'Mozilla/5.0 (MarketPulse news reader)' } }; }));
    for (i = 0; i < need.length; i++) {
      if (!pr[i] || pr[i].getResponseCode() !== 200) continue;
      var html = pr[i].getContentText().slice(0, 200000);
      var og = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
      if (og) need[i].image = sfDecode_(og[1]);
    }
  }

  sfOrder_(all);
  return { ok: true, v: 'news', fetchedAt: new Date().toISOString(), items: all.slice(0, SITEFEED.NEWS_MAX), errors: errors };
}

function sfParseFeed_(xml, feed) {
  var out = [];
  var items = xml.split(/<item[\s>]/i).slice(1);
  for (var i = 0; i < items.length; i++) {
    var it = items[i].split(/<\/item>/i)[0];
    var title = sfTag_(it, 'title');
    var link = sfTag_(it, 'link') || (it.match(/<guid[^>]*isPermaLink=["']true["'][^>]*>([^<]+)</i) || [])[1] || '';
    if (!title || !link) continue;
    var source = feed.name || '';
    var src = it.match(/<source[^>]*>([\s\S]*?)<\/source>/i);
    if (src) {
      source = sfDecode_(sfStrip_(src[1]));
      title = title.replace(new RegExp('\\s+-\\s+' + source.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$'), '');
    }
    var image = (it.match(/<media:content[^>]+url=["']([^"']+)["']/i) || it.match(/<media:thumbnail[^>]+url=["']([^"']+)["']/i) ||
                 it.match(/<enclosure[^>]+url=["']([^"']+\.(?:jpe?g|png|webp|gif)[^"']*)["']/i) || it.match(/<enclosure[^>]+type=["']image[^"']*["'][^>]+url=["']([^"']+)["']/i) ||
                 it.match(/<img[^>]+src=["']([^"']+)["']/i) || [])[1] || '';
    var pub = sfTag_(it, 'pubDate') || sfTag_(it, 'dc:date') || '';
    var ts = pub ? new Date(pub).getTime() : 0;
    var desc = sfStrip_(sfTag_(it, 'description') || '').replace(/\s+/g, ' ').trim();
    if (/news\.google\.com/.test(link)) desc = ''; // Google News descriptions only repeat the title
    out.push({
      title: sfDecode_(sfStrip_(title)).trim(), link: sfDecode_(link.trim()), source: source || sfHost_(link), cat: feed.cat,
      image: image ? sfDecode_(image) : '', published: ts ? new Date(ts).toISOString() : null, ts: isFinite(ts) ? ts : 0,
      summary: sfDecode_(desc).slice(0, 220)
    });
  }
  return out;
}

/** Not a headline: an index page, a dictionary entry, or a story over 7 days old. */
function sfIsNews_(x, now) {
  if (/^(all articles|latest( news)?|news|home|archives?|markets?|business|page \d+)$/i.test(x.title) || /\b(dictionary|glossary)\b|: meaning and example/i.test(x.title)) return false;
  return !x.ts || now - x.ts < 7 * 864e5;
}
/** Kenya first, then the rest of the world; the newest first in each. */
function sfOrder_(items) {
  var home = function (x) { return /^(Kenya|Fixed income)/.test(x.cat || '') ? 0 : 1; };
  return items.sort(function (a, b) { return home(a) - home(b) || (b.ts || 0) - (a.ts || 0); });
}

function sfTag_(s, tag) {
  var m = s.match(new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '>', 'i'));
  if (!m) return '';
  return m[1].replace(/^\s*<!\[CDATA\[/, '').replace(/\]\]>\s*$/, '').trim();
}
function sfStrip_(s) { return String(s || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]*>/g, ' '); }
function sfHost_(u) { var m = String(u).match(/^https?:\/\/(?:www\.)?([^\/]+)/i); return m ? m[1] : ''; }
function sfDecode_(s) {
  return String(s || '').replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(+n); })
    .replace(/&#x([0-9a-f]+);/gi, function (_, n) { return String.fromCharCode(parseInt(n, 16)); })
    .replace(/&quot;/g, '"').replace(/&apos;|&#039;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
}

/** Run once from the editor to check everything works (View > Logs). */
function testSiteFeed() {
  var live = siteLive_();
  Logger.log('status: ' + JSON.stringify(live.status));
  Logger.log('equities: ' + (live.equities ? live.equities.rows.length : 0) + ' rows; macro: ' + (live.macro || []).length);
  var news = siteNews_(true);
  Logger.log('news: ' + news.items.length + ' items; errors: ' + JSON.stringify(news.errors));
}
