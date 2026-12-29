/*******************************************************************************
 * MktFeeds.gs  -  v1.2 (2026-12-24)  Live global commodities & crypto, 24/7
 * v1.2: 7D/30D/YTD/1Y and the 7-day line no longer blank when CoinGecko refuses; Yahoo tickers for HYPE and USDS;
 *       a commodity with a day of Yahoo history (cocoa) gets its past from the website's history files.
 * v1.1: CoinLore fallback when CoinGecko throttles Google's servers (market caps no longer blank);
 *       tab NSE_Indices (NASI, NSE 20, NSE 25 end-of-day from nse.co.ke), weekdays 09-20 EAT.
 *
 * Runs inside the bound Apps Script (Google's servers), so it keeps working when the
 * laptop and the Refinitiv bridge are off. Every 15 minutes (trigger mktRefresh) it writes:
 *
 *   Mkt_Commodities  energy, metals, agriculture futures (front month)
 *   Mkt_Crypto       top 15 coins by market cap
 *   Mkt_History      daily closes, long format, ~2 years (rebuilt once a day after 04:00 EAT)
 *
 * Sources (free, no key needed):
 *   Yahoo Finance chart API (unofficial, futures + daily history + USD/KES),
 *   CoinGecko public API (crypto; display needs the credit "Data: CoinGecko"),
 *   gold-api.com (fallback for gold/silver/platinum/palladium/copper when Yahoo fails).
 *   Optional: put a free CoinGecko "Demo" key in Script Property CG_KEY for steadier limits.
 *
 * Contract (the website and the PDF read these; keep stable):
 *   header row 1, one instrument per row; % columns in PERCENT units (1.25 = 1.25%);
 *   time columns are text 'yyyy-MM-dd HH:mm' (EAT), Last Updated 'yyyy-MM-dd HH:mm:ss'; Spark columns = comma-separated closes, oldest first.
 *
 * First use: run mktSetup once from the editor (Google will ask you to authorise).
 * Uses ss_() and log_() from Code.gs when present. Informational only, not investment advice.
 ******************************************************************************/

const MKT_CFG = {
  TZ: 'Africa/Nairobi',
  EVERY_MIN: 15,
  SHEETS: { COM: 'Mkt_Commodities', CRY: 'Mkt_Crypto', HIST: 'Mkt_History' },
  UA: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  LIVE_MIN: 45,                 // quote younger than this = Live, else Closed (market shut / weekend)
  HIST_HOUR: 4,                 // rebuild Mkt_History once a day after 04:00 EAT
  CRYPTO_TOP: 15,
  YAHOO_COIN: { HYPE: 'HYPE32196-USD', USDS: 'USDS33039-USD' },   // coins Yahoo lists under another ticker than SYM-USD
  NSE_INDICES: false,   // nse.co.ke's home page lags and its change can span two sessions; OfficialClose.gs has the levels
  SITE_HISTORY: 'https://ericmkmarkets.github.io/nse-market-site/data/assets/',
  // [group, name, Yahoo symbol, unit, gold-api symbol (fallback)]
  COMMODITIES: [
    ['Energy', 'Brent crude', 'BZ=F', 'bbl', ''],
    ['Energy', 'WTI crude', 'CL=F', 'bbl', ''],
    ['Energy', 'Natural gas (Henry Hub)', 'NG=F', 'MMBtu', ''],
    ['Energy', 'Gasoline (RBOB)', 'RB=F', 'gal', ''],
    ['Energy', 'Heating oil (ULSD)', 'HO=F', 'gal', ''],
    ['Metals', 'Gold', 'GC=F', 'oz', 'XAU'],
    ['Metals', 'Silver', 'SI=F', 'oz', 'XAG'],
    ['Metals', 'Platinum', 'PL=F', 'oz', 'XPT'],
    ['Metals', 'Palladium', 'PA=F', 'oz', 'XPD'],
    ['Metals', 'Copper', 'HG=F', 'lb', ''],                 // no spot fallback: gold-api's copper unit differs
    ['Metals', 'Aluminium', 'ALI=F', 't', ''],
    ['Agriculture', 'Coffee (arabica)', 'KC=F', 'lb', ''],
    ['Agriculture', 'Cocoa', 'CC=F', 't', ''],
    ['Agriculture', 'Sugar no. 11', 'SB=F', 'lb', ''],
    ['Agriculture', 'Wheat', 'ZW=F', 'bu', ''],
    ['Agriculture', 'Corn', 'ZC=F', 'bu', ''],
    ['Agriculture', 'Soybeans', 'ZS=F', 'bu', ''],
    ['Agriculture', 'Cotton', 'CT=F', 'lb', '']
  ],
  // used when CoinGecko is unavailable and before its first success: [CoinGecko id, symbol, name]
  CRYPTO_DEFAULT: [['bitcoin', 'BTC', 'Bitcoin'], ['ethereum', 'ETH', 'Ethereum'], ['tether', 'USDT', 'Tether'], ['usd-coin', 'USDC', 'USDC'],
    ['binancecoin', 'BNB', 'BNB'], ['ripple', 'XRP', 'XRP'], ['solana', 'SOL', 'Solana'], ['figure-heloc', 'FIGR_HELOC', 'Figure Heloc'], ['tron', 'TRX', 'TRON'],
    ['hyperliquid', 'HYPE', 'Hyperliquid'], ['zcash', 'ZEC', 'Zcash'], ['leo-token', 'LEO', 'LEO Token'], ['usds', 'USDS', 'USDS'], ['dogecoin', 'DOGE', 'Dogecoin'], ['monero', 'XMR', 'Monero']]
};
const MKT_HDR = {
  COM: ['Group', 'Name', 'Symbol', 'Price', 'Change', 'Change %', '1W %', '1M %', 'YTD %', '1Y %', 'Prev Close', 'Day High', 'Day Low', 'Currency', 'Unit',
    'Price (KES)', 'Market Time (EAT)', 'Status', 'Source', 'Last Updated (EAT)', 'Spark 30D'],
  CRY: ['Rank', 'Name', 'Symbol', 'Price (USD)', 'Change % 24h', '7D %', '30D %', 'YTD %', '1Y %', 'Market Cap (USD)', 'Volume 24h (USD)', 'High 24h', 'Low 24h',
    'ATH (USD)', 'From ATH %', 'Price (KES)', 'Circulating Supply', 'Market Time (EAT)', 'Status', 'Source', 'Last Updated (EAT)', 'Spark 7D'],
  HIST: ['Date', 'Asset Class', 'Symbol', 'Name', 'Close', 'Currency', 'Source']
};

/* ================================ entry points ================================ */
/** Run once from the editor: installs the 15-minute trigger and fills the tabs. */
function mktSetup() { mktEnsureTrigger_(); mktRefresh(true); return 'Mkt feeds installed; tabs refreshed.'; }
/** Run from the editor any time. */
function mktRefreshNow() { return mktRefresh(true); }

function mktEnsureTrigger_() {
  const has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'mktRefresh'; });
  if (!has) ScriptApp.newTrigger('mktRefresh').timeBased().everyMinutes(MKT_CFG.EVERY_MIN).create();
}

/** Trigger handler (every 15 min). force = rebuild history now too. */
function mktRefresh(force) {
  force = force === true;
  const lock = LockService.getUserLock(); // its own lock: the script lock belongs to the minute-by-minute price check, which must not wait for this
  if (!lock.tryLock(5000)) return 'busy';
  const out = [];
  try {
    const ss = mktSS_(), now = new Date(), stamp = mktFmtS_(now); // Last Updated (EAT) with seconds
    const hist = {};                                             // symbol -> {cls, name, cur, src, pts:[[dateKey, close]]}
    // ---- commodities + USD/KES in one parallel batch ----
    const syms = MKT_CFG.COMMODITIES.map(function (c) { return c[2]; }).concat(['KES=X']);
    const yq = mktYahooMany_(syms, '2y');
    const fx = yq['KES=X'], usdkes = fx && fx.price > 50 && fx.price < 400 ? fx.price : mktMacroUsdKes_(ss);
    if (fx && fx.ok) hist['USDKES'] = { cls: 'FX', name: 'USD/KES', cur: 'KES', src: 'Yahoo Finance', pts: fx.daily };
    const old = mktReadTab_(ss, MKT_CFG.SHEETS.COM, 'Symbol');
    let gold = null;
    const comRows = MKT_CFG.COMMODITIES.map(function (c) {
      let q = yq[c[2]];
      if ((!q || !q.ok) && c[4]) {                                   // spot fallback; no change % (spot vs futures basis would distort it), sparkline kept
        gold = gold || {}; q = mktGoldApi_(c[4], gold);
        const o = old[c[2]];
        if (q.ok && o) q = Object.assign({}, q, { spark: String(o[MKT_HDR.COM.indexOf('Spark 30D')] || '').split(',').filter(String).map(Number) });
      }
      if (!q || !q.ok) {                                            // keep the last good row, flagged
        const o = old[c[2]];
        if (o) { o[MKT_HDR.COM.indexOf('Status')] = 'Stale'; return o; }
        return [c[0], c[1], c[2], '', '', '', '', '', '', '', '', '', '', '', mktUnit_('USD', c[3]), '', '', 'No data', '', stamp, ''];
      }
      mktLongerHistory_(q, c[2]);
      if (q.daily && q.daily.length) hist[c[2]] = { cls: c[0], name: c[1], cur: q.cur, src: q.src, pts: q.daily };
      const kes = isFinite(q.price) && usdkes ? q.price * (q.cur === 'USc' ? 0.01 : 1) * usdkes : '';
      return [c[0], c[1], c[2], q.price, mktR_(q.price - q.prev, 4), mktPct_(q.price, q.prev), mktPct_(q.price, q.w1), mktPct_(q.price, q.m1), mktPct_(q.price, q.ytd), mktPct_(q.price, q.y1),
        mktR_(q.prev, mktDp_(q.prev)), mktR_(q.high, mktDp_(q.high)), mktR_(q.low, mktDp_(q.low)), q.cur, mktUnit_(q.cur, c[3]), kes === '' ? '' : mktR_(kes, 2), q.time ? mktFmt_(q.time) : '', mktStatus_(q.time, now), q.src, stamp, (q.spark || []).join(',')];
    });
    mktWrite_(ss, MKT_CFG.SHEETS.COM, MKT_HDR.COM, comRows, { pct: [5, 6, 7, 8, 9], text: [16, 17, 18, 19, 20], px: [3, 4, 10, 11, 12, 15] });
    out.push('commodities ' + comRows.filter(function (r) { return r[17] !== 'Stale' && r[17] !== 'No data'; }).length + '/' + comRows.length);

    // ---- crypto ----
    let cg = mktCoinGecko_();
    if (!cg.ok) { const cl = mktCoinLore_(); if (cl.ok) { mktLog_('INFO', 'Mkt: CoinGecko ' + cg.err + ', using CoinLore'); cg = cl; } }   // CoinGecko often throttles Google's shared IPs
    const P = PropertiesService.getScriptProperties();
    // the coins shown are always CoinGecko's last top 15: CoinLore's own ranking counts wrapped copies (stETH, wstETH)
    const own = cg.ok && cg.src === 'CoinGecko', oldC = mktReadTab_(ss, MKT_CFG.SHEETS.CRY, 'Symbol');
    let list = own ? cg.rows.map(function (x) { return [x.id, String(x.symbol || '').toUpperCase(), x.name]; }) : JSON.parse(P.getProperty('MKT_COINS') || 'null') || MKT_CFG.CRYPTO_DEFAULT;
    if (own) P.setProperty('MKT_COINS', JSON.stringify(list));
    if (cg.ok && !own) cg.rows = mktMatchCoins_(list, cg.rows, oldC);
    const histTab = mktReadHistory_(ss);
    const needHist = force || P.getProperty('MKT_HIST_DAY') !== mktDay_(now) && Number(Utilities.formatDate(now, MKT_CFG.TZ, 'H')) >= MKT_CFG.HIST_HOUR;
    let ycry = {};
    if (needHist || !cg.ok || cg.src !== 'CoinGecko') {
      const yid = function (s) { return MKT_CFG.YAHOO_COIN[s] || s + '-USD'; }, got = mktYahooMany_(list.map(function (x) { return yid(x[1]); }), '2y');   // was 5 days without CoinGecko: too short for any change
      list.forEach(function (x) { if (got[yid(x[1])]) ycry[x[1] + '-USD'] = got[yid(x[1])]; });
    }
    // Yahoo's SYM-USD can be a different token than CoinGecko's coin (e.g. new coins); use it only if prices agree within 10%
    const cgPx = {}; if (cg.ok) cg.rows.forEach(function (x) { cgPx[String(x.symbol || '').toUpperCase()] = Number(x.current_price); });
    Object.keys(ycry).forEach(function (k) { const p = cgPx[k.replace(/-USD$/, '')], q = ycry[k]; if (q && q.ok && p > 0 && Math.abs(q.price / p - 1) > 0.1) { mktLog_('WARN', 'Mkt: Yahoo ' + k + ' ignored (price differs from CoinGecko)'); delete ycry[k]; } });
    const ytdRef = function (sym) {                                // last close of the previous year, from Mkt_History or Yahoo
      const y = Utilities.formatDate(now, MKT_CFG.TZ, 'yyyy'), q = ycry[sym + '-USD'];
      const pts = (q && q.daily && q.daily.length ? q.daily : (histTab[sym] || []));
      let v = NaN; pts.forEach(function (p) { if (p[0] < y + '-01-01') v = p[1]; }); return v;
    };
    const yahooRow = function (x, i) {                             // a coin with no CoinGecko or CoinLore price: Yahoo, else its last row
      const q = ycry[x[1] + '-USD'];
      if (q && q.ok) {
        const kes = usdkes ? q.price * usdkes : '', o = oldC[x[1]] || [];
        return [i + 1, x[2], x[1], q.price, mktPct_(q.price, q.prev), mktPct_(q.price, q.w1), mktPct_(q.price, q.m1), mktPct_(q.price, ytdRef(x[1])), mktPct_(q.price, q.y1),
          o[9] || '', o[10] || '', mktN_(q.high), mktN_(q.low), o[13] || '', mktPct_(q.price, Number(o[13])), kes === '' ? '' : mktR_(kes, 2), o[16] || '', q.time ? mktFmt_(q.time) : '', mktStatus_(q.time, now),
          'Yahoo Finance (CoinGecko unavailable)', stamp, (q.spark || []).slice(-8).join(',')];
      }
      const o = oldC[x[1]]; if (o) { o[18] = 'Stale'; return o; }
      return null;
    };
    let cryRows;
    if (cg.ok) {
      cryRows = cg.rows.map(function (x, i) {
        if (x.missing) return yahooRow(list[i], i);
        const sym = String(x.symbol || '').toUpperCase(), yq = ycry[sym + '-USD'];
        let sp = ((x.sparkline_in_7d || {}).price || []).filter(function (v, i, a) { return i % 4 === 0 || i === a.length - 1; });
        if (!sp.length && yq && yq.ok) {                             // CoinLore has no history: 7-day line, 30D, 1Y and day range from Yahoo daily
          sp = yq.daily.slice(-8).map(function (p) { return p[1]; });
          x = Object.assign({}, x, { price_change_percentage_30d_in_currency: mktPct_(x.current_price, yq.m1), price_change_percentage_1y_in_currency: mktPct_(x.current_price, yq.y1),
            high_24h: x.high_24h || yq.high, low_24h: x.low_24h || yq.low });
        }
        const t = x.last_updated ? new Date(x.last_updated) : now, kes = usdkes && isFinite(x.current_price) ? x.current_price * usdkes : '';
        return [x.market_cap_rank || '', x.name, sym, mktN_(x.current_price), mktR_(x.price_change_percentage_24h_in_currency, 4), mktR_(x.price_change_percentage_7d_in_currency, 4),
          mktR_(x.price_change_percentage_30d_in_currency, 4), mktPct_(x.current_price, ytdRef(sym)), mktR_(x.price_change_percentage_1y_in_currency, 4),
          mktN_(x.market_cap), mktN_(x.total_volume), mktN_(x.high_24h), mktN_(x.low_24h), mktN_(x.ath), mktR_(x.ath_change_percentage, 4),
          kes === '' ? '' : mktR_(kes, 2), mktN_(x.circulating_supply), mktFmt_(t), mktStatus_(t, now), cg.src || 'CoinGecko', stamp, sp.map(function (v) { return mktR_(v, mktDp_(v)); }).join(',')];
      });
    } else {
      cryRows = list.map(yahooRow);
    }
    cryRows = cryRows.filter(Boolean);
    if (cryRows.length) mktWrite_(ss, MKT_CFG.SHEETS.CRY, MKT_HDR.CRY, cryRows, { pct: [4, 5, 6, 7, 8, 14], text: [17, 18, 19, 20, 21], px: [3, 11, 12, 13, 15], big: [9, 10, 16] });
    out.push('crypto ' + cryRows.length + (cg.ok ? ' (' + cg.src + ')' : ' (fallback: ' + cg.err + ')'));

    // ---- NSE index levels from nse.co.ke (end of day; Refinitiv needs the laptop) ----
    const hEAT = Number(Utilities.formatDate(now, MKT_CFG.TZ, 'H')), dEAT = Utilities.formatDate(now, MKT_CFG.TZ, 'EEE');
    if (MKT_CFG.NSE_INDICES && (force || (!/Sat|Sun/.test(dEAT) && hEAT >= 9 && hEAT <= 20) || !ss.getSheetByName('NSE_Indices'))) {
      try { out.push('NSE indices ' + mktNseIndices_(ss, stamp)); } catch (e) { mktLog_('WARN', 'Mkt: NSE indices: ' + e.message); }
    }

    // ---- daily history ----
    if (needHist) {
      list.forEach(function (x) { const q = ycry[x[1] + '-USD']; if (q && q.ok && q.daily.length) hist[x[1]] = { cls: 'Crypto', name: x[2], cur: 'USD', src: 'Yahoo Finance', pts: q.daily }; });
      const n = mktWriteHistory_(ss, hist, mktDay_(now));
      P.setProperty('MKT_HIST_DAY', mktDay_(now));
      out.push('history ' + n + ' rows');
    }
    P.setProperty('MKT_LAST_RUN', stamp);
    return 'Mkt refresh ' + stamp + ': ' + out.join('; ');
  } catch (e) {
    mktLog_('ERROR', 'Mkt refresh: ' + e.message);
    return 'Mkt refresh failed: ' + e.message;
  } finally { lock.releaseLock(); }
}

/* ================================== sources =================================== */
/** Yahoo chart API for many symbols in parallel. Returns {sym: quote}. */
function mktYahooMany_(syms, range) {
  const reqs = syms.map(function (s) {
    return { url: 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(s) + '?range=' + range + '&interval=1d&includePrePost=false',
      muteHttpExceptions: true, headers: { 'User-Agent': MKT_CFG.UA, 'Accept': 'application/json' } };
  });
  const out = {};
  let res = [];
  try { res = UrlFetchApp.fetchAll(reqs); } catch (e) { mktLog_('WARN', 'Yahoo batch: ' + e.message); }
  const retry = [];
  syms.forEach(function (s, i) {
    const r = res[i];
    const q = r && r.getResponseCode() === 200 ? mktParseYahoo_(r.getContentText()) : null;
    if (q && q.ok) out[s] = q; else retry.push(i);
  });
  if (retry.length && retry.length <= 25) {                      // second host, one pass
    Utilities.sleep(800);
    let res2 = [];
    try { res2 = UrlFetchApp.fetchAll(retry.map(function (i) { const q = Object.assign({}, reqs[i]); q.url = q.url.replace('query1.', 'query2.'); return q; })); } catch (e) { }
    retry.forEach(function (i, j) { const r = res2[j]; const q = r && r.getResponseCode() === 200 ? mktParseYahoo_(r.getContentText()) : null; if (q && q.ok) out[syms[i]] = q; });
  }
  return out;
}

/** Pure: Yahoo chart JSON -> quote with change references. Tested offline. */
function mktParseYahoo_(text) {
  let j; try { j = JSON.parse(text); } catch (e) { return { ok: false }; }
  const r = j && j.chart && j.chart.result && j.chart.result[0]; if (!r || !r.meta) return { ok: false };
  const m = r.meta, ts = r.timestamp || [], cl = (((r.indicators || {}).quote || [])[0] || {}).close || [];
  const off = Number(m.gmtoffset || 0);
  const daily = [];
  for (let i = 0; i < ts.length; i++) {
    const v = cl[i]; if (v === null || v === undefined || !isFinite(v)) continue;
    daily.push([new Date((ts[i] + off) * 1000).toISOString().slice(0, 10), v]);
  }
  const price = isFinite(m.regularMarketPrice) ? m.regularMarketPrice : (daily.length ? daily[daily.length - 1][1] : NaN);
  if (!isFinite(price)) return { ok: false };
  const time = m.regularMarketTime ? new Date(m.regularMarketTime * 1000) : null;
  // the last daily bar is the current (or last) session; the one before it is the previous close
  const prev = daily.length >= 2 ? daily[daily.length - 2][1] : (isFinite(m.chartPreviousClose) ? m.chartPreviousClose : NaN);
  if (daily.length) daily[daily.length - 1][1] = price;
  const lastKey = daily.length ? daily[daily.length - 1][0] : '';
  const back = function (days) {                                // close on or before lastKey - days
    if (!lastKey) return NaN;
    const cut = new Date(Date.parse(lastKey + 'T00:00:00Z') - days * 86400000).toISOString().slice(0, 10);
    let v = NaN; for (let i = 0; i < daily.length; i++) { if (daily[i][0] <= cut) v = daily[i][1]; else break; } return v;
  };
  const ytd = mktYearRef_(daily, lastKey, mktDay_(new Date()));
  const cur = m.currency === 'USX' ? 'USc' : (m.currency || 'USD');
  const dp = mktDp_(price);
  return {
    ok: true, src: 'Yahoo Finance', price: price, prev: prev, time: time, cur: cur,
    high: isFinite(m.regularMarketDayHigh) ? m.regularMarketDayHigh : NaN, low: isFinite(m.regularMarketDayLow) ? m.regularMarketDayLow : NaN,
    w1: back(7), m1: back(30), y1: back(365), ytd: ytd,
    spark: daily.slice(-30).map(function (p) { return mktR_(p[1], dp); }),
    daily: daily
  };
}

/** Yahoo keeps one day of some futures (cocoa): take the earlier closes from the website's history file and redo the changes. */
function mktLongerHistory_(q, sym) {
  if (!q.ok || !q.daily || !q.daily.length || q.daily.length >= 8) return q;
  try {
    const r = UrlFetchApp.fetch(MKT_CFG.SITE_HISTORY + 'q_' + sym.replace(/[^A-Za-z0-9.-]/g, '_') + '.json', { muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) return q;
    const h = JSON.parse(r.getContentText()), first = q.daily[0][0], last = q.daily[q.daily.length - 1][0], old = [];
    h.d.forEach(function (d, i) { if (d < first && d >= mktBackDay_(last, 800)) old.push([d, h.c[i]]); });
    if (!old.length || Math.abs(old[old.length - 1][1] / q.price - 1) > 0.3) return q;
    const all = old.concat(q.daily);
    const at = function (day) { let v = NaN; for (let i = 0; i < all.length && all[i][0] <= day; i++) if (all[i][0] >= mktBackDay_(day, 6)) v = all[i][1]; return v; };
    q.w1 = at(mktBackDay_(last, 7)); q.m1 = at(mktBackDay_(last, 30)); q.y1 = at(mktBackDay_(last, 365)); q.ytd = isFinite(mktYearRef_(all, last, mktDay_(new Date()))) ? at((Number(last.slice(0, 4)) - 1) + '-12-31') : NaN;
    q.spark = all.slice(-30).map(function (p) { return mktR_(p[1], mktDp_(q.price)); });
  } catch (e) { mktLog_('WARN', 'Mkt: history of ' + sym + ': ' + e.message); }
  return q;
}
/** Last close of the old year; NaN (blank) until the new year has a price of its own. */
function mktYearRef_(daily, last, today) { const y = today.slice(0, 4); let v = NaN; if (last.slice(0, 4) === y) daily.forEach(function (p) { if (p[0] < y + '-01-01') v = p[1]; }); return v; }
function mktBackDay_(day, n) { return new Date(Date.parse(day + 'T00:00:00Z') - n * 86400000).toISOString().slice(0, 10); }

/** CoinGecko top coins (one call). Demo key optional (Script Property CG_KEY). */
function mktCoinGecko_() {
  const key = PropertiesService.getScriptProperties().getProperty('CG_KEY');
  const url = 'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=' + MKT_CFG.CRYPTO_TOP +
    '&page=1&sparkline=true&price_change_percentage=24h,7d,30d,1y';
  const h = { 'Accept': 'application/json', 'User-Agent': MKT_CFG.UA }; if (key) h['x-cg-demo-api-key'] = key;
  for (let a = 0; a < 2; a++) {
    try {
      const r = UrlFetchApp.fetch(url, { muteHttpExceptions: true, headers: h });
      if (r.getResponseCode() === 200) { const rows = JSON.parse(r.getContentText()); if (rows && rows.length) return { ok: true, rows: rows, src: 'CoinGecko' }; }
      if (a === 0) Utilities.sleep(r.getResponseCode() === 429 ? 3000 : 1000);
      else return { ok: false, err: 'HTTP ' + r.getResponseCode() };
    } catch (e) { if (a) return { ok: false, err: e.message }; }
  }
  return { ok: false, err: 'no data' };
}

/** CoinLore (free, no key) mapped to CoinGecko's field names. No sparkline / 30D / 1Y / ATH (filled from Yahoo when possible). */
function mktCoinLore_() {
  try {
    const r = UrlFetchApp.fetch('https://api.coinlore.net/api/tickers/?start=0&limit=100', { muteHttpExceptions: true, headers: { 'Accept': 'application/json', 'User-Agent': MKT_CFG.UA } });
    if (r.getResponseCode() !== 200) return { ok: false, err: 'CoinLore HTTP ' + r.getResponseCode() };
    const j = JSON.parse(r.getContentText()), t = j.info && j.info.time ? new Date(j.info.time * 1000).toISOString() : '';
    const rows = (j.data || []).map(function (x) {
      return { id: x.nameid, symbol: x.symbol, name: x.name, market_cap_rank: Number(x.rank), current_price: Number(x.price_usd), market_cap: Number(x.market_cap_usd),
        total_volume: Number(x.volume24), circulating_supply: Number(x.csupply), price_change_percentage_24h_in_currency: Number(x.percent_change_24h),
        price_change_percentage_7d_in_currency: Number(x.percent_change_7d), last_updated: t };
    }).filter(function (x) { return x.symbol && x.current_price > 0; });
    return rows.length ? { ok: true, rows: rows, src: 'CoinLore' } : { ok: false, err: 'CoinLore empty' };
  } catch (e) { return { ok: false, err: e.message }; }
}

/** Pure: CoinLore rows put in the order of our coin list; all-time high and supply stay as CoinGecko last gave them. */
function mktMatchCoins_(list, rows, old) {
  return list.map(function (c, i) {
    const o = old[c[1]] || [], was = Number(o[3]);
    const x = rows.filter(function (r) { return String(r.symbol).toUpperCase() === c[1] && !(was > 0 && Math.abs(r.current_price / was - 1) > 0.4); })[0];   // the same ticker can be another coin
    if (!x) return { missing: true, symbol: c[1] };
    const ath = Number(o[13]) > 0 ? Math.max(Number(o[13]), x.current_price) : '', sup = Number(o[16]) > 0 ? Number(o[16]) : x.circulating_supply;
    return Object.assign({}, x, { id: c[0], name: c[2], market_cap_rank: i + 1, ath: ath, ath_change_percentage: ath ? mktPct_(x.current_price, ath) : '', circulating_supply: sup, market_cap: sup > 0 ? Math.round(sup * x.current_price) : x.market_cap });
  });
}

/** NSE_Indices tab from the nse.co.ke home page ("Market Statistics Summary", end of day). Returns a short status. */
function mktNseIndices_(ss, stamp) {
  const r = UrlFetchApp.fetch('https://www.nse.co.ke/', { muteHttpExceptions: true, followRedirects: true, headers: { 'User-Agent': MKT_CFG.UA } });
  if (r.getResponseCode() !== 200) throw new Error('HTTP ' + r.getResponseCode());
  const p = mktParseNseHome_(r.getContentText());
  if (!p.rows.length) throw new Error('index block not found on the page');
  mktWrite_(ss, 'NSE_Indices', ['Index', 'Level', 'Change', 'Change %', 'As Of', 'Source', 'Last Updated (EAT)'],
    p.rows.map(function (x) { return [x.name, x.lvl, x.chg, x.lvl - x.chg > 0 ? mktR_(x.chg / (x.lvl - x.chg) * 100, 4) : '', p.asOf, 'nse.co.ke', stamp]; }), { pct: [3], text: [4, 6], px: [1, 2] });
  return p.rows.length + ' as of ' + p.asOf;
}
/** Pure: NSE home page HTML -> {asOf:'yyyy-MM-dd', rows:[{name, lvl, chg}]}. Tested offline. */
function mktParseNseHome_(html) {
  const txt = String(html).replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
  const M = { JAN: '01', FEB: '02', MAR: '03', APR: '04', MAY: '05', JUN: '06', JUL: '07', AUG: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12' };
  const d = /Statistics\s+As\s+of\s+(\d{1,2})-([A-Za-z]{3})-(\d{2,4})/i.exec(txt);
  const asOf = d ? (d[3].length === 2 ? '20' + d[3] : d[3]) + '-' + M[d[2].toUpperCase()] + '-' + ('0' + d[1]).slice(-2) : '';
  const rows = [];
  [['NASI', 'NSE ALL SHARE INDEX'], ['NSE 20', 'NSE 20 SHARE INDEX'], ['NSE 25', 'NSE 25 SHARE INDEX'], ['NSE 10', 'NSE 10 SHARE INDEX']].forEach(function (k) {
    const m = new RegExp(k[1] + '\\s+([\\d,]+\\.\\d+)\\s*([-+]?\\s?[\\d,]*\\.\\d+)', 'i').exec(txt);
    if (m) { const lvl = Number(m[1].replace(/,/g, '')), chg = Number(m[2].replace(/[,\s]/g, '')); if (lvl > 0 && isFinite(chg)) rows.push({ name: k[0], lvl: lvl, chg: chg }); }
  });
  return { asOf: asOf, rows: asOf ? rows : [] };
}

/** gold-api.com spot (fallback for precious metals and copper). cache = per-run object. */
function mktGoldApi_(sym, cache) {
  if (cache[sym] !== undefined) return cache[sym];
  let q = { ok: false };
  try {
    const r = UrlFetchApp.fetch('https://api.gold-api.com/price/' + sym, { muteHttpExceptions: true, headers: { 'User-Agent': MKT_CFG.UA } });
    if (r.getResponseCode() === 200) {
      const j = JSON.parse(r.getContentText()), p = Number(j.price);
      if (isFinite(p) && p > 0) q = { ok: true, src: 'gold-api.com (spot)', price: p, prev: NaN, time: j.updatedAt ? new Date(j.updatedAt) : new Date(), cur: 'USD', high: NaN, low: NaN, w1: NaN, m1: NaN, y1: NaN, ytd: NaN, spark: [], daily: [] };
    }
  } catch (e) { }
  cache[sym] = q; return q;
}

/** USD/KES from the Macro tab (CBK) when Yahoo's KES=X is missing. */
function mktMacroUsdKes_(ss) {
  try {
    const sh = ss.getSheetByName('Macro'); if (!sh) return NaN;
    const g = sh.getDataRange().getValues();
    for (let r = 0; r < g.length; r++) {
      const i = g[r].findIndex(function (x) { return /^usd\s*\/\s*kes$/i.test(String(x).trim()); });
      if (i >= 0) for (let c = i + 1; c < g[r].length; c++) { const v = Number(g[r][c]); if (v > 50 && v < 400) return v; }
    }
  } catch (e) { }
  return NaN;
}

/* =================================== sheets ==================================== */
function mktSS_() { return typeof ss_ === 'function' ? ss_() : SpreadsheetApp.getActiveSpreadsheet(); }
function mktLog_(lvl, msg) { try { if (typeof log_ === 'function') log_(lvl, msg); else console.log(lvl + ' ' + msg); } catch (e) { } }

/** Writes header + rows, styles the header, sets number formats. cols are 0-based indexes. */
function mktWrite_(ss, name, hdr, rows, cols) {
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  const n = rows.length, W = hdr.length;
  rows = rows.map(function (r) { const x = r.slice(0, W); while (x.length < W) x.push(''); return x.map(function (v) { return (typeof v === 'number' && !isFinite(v)) || v === null || v === undefined ? '' : v; }); });
  if (sh.getMaxColumns() < W) sh.insertColumnsAfter(sh.getMaxColumns(), W - sh.getMaxColumns());
  if (sh.getMaxRows() < n + 1) sh.insertRowsAfter(sh.getMaxRows(), n + 1 - sh.getMaxRows());
  sh.getRange(1, 1, Math.max(sh.getLastRow(), n + 1), Math.max(sh.getLastColumn(), W)).clearContent();
  const nf = hdr.map(function (h, i) {
    if (cols.text && cols.text.indexOf(i) >= 0) return '@';
    if (cols.pct && cols.pct.indexOf(i) >= 0) return '+0.00;-0.00;0.00';
    if (cols.big && cols.big.indexOf(i) >= 0) return '#,##0';
    if (cols.px && cols.px.indexOf(i) >= 0) return '#,##0.00##';
    return 'General';
  });
  if (n) { sh.getRange(2, 1, n, W).setNumberFormats(rows.map(function () { return nf; })).setValues(rows); }
  sh.getRange(1, 1, 1, W).setValues([hdr]).setFontWeight('bold').setBackground('#17171A').setFontColor('#F3EDE2');
  if (sh.getFrozenRows() !== 1) sh.setFrozenRows(1);
  if (sh.getLastRow() > n + 1) sh.getRange(n + 2, 1, sh.getLastRow() - n - 1, W).clearContent();
}

/** {symbol: row array} of an existing tab (to carry rows over when a source fails). */
function mktReadTab_(ss, name, keyHeader) {
  const sh = ss.getSheetByName(name), out = {}; if (!sh || sh.getLastRow() < 2) return out;
  const g = sh.getDataRange().getValues(), k = g[0].indexOf(keyHeader); if (k < 0) return out;
  g.slice(1).forEach(function (r) { if (r[k]) out[String(r[k])] = r; });
  return out;
}
/** {symbol: [[date, close]...]} from Mkt_History. */
function mktReadHistory_(ss) {
  const sh = ss.getSheetByName(MKT_CFG.SHEETS.HIST), out = {}; if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues().forEach(function (r) {
    const d = r[0] instanceof Date ? Utilities.formatDate(r[0], MKT_CFG.TZ, 'yyyy-MM-dd') : String(r[0]);
    (out[String(r[2])] = out[String(r[2])] || []).push([d, Number(r[4])]);
  });
  Object.keys(out).forEach(function (k) { out[k].sort(function (a, b) { return a[0] < b[0] ? -1 : 1; }); });
  return out;
}
/** Merges completed daily closes (dates before today) into Mkt_History. Returns row count. */
function mktWriteHistory_(ss, hist, todayKey) {
  const sh0 = ss.getSheetByName(MKT_CFG.SHEETS.HIST), map = {};
  if (sh0 && sh0.getLastRow() > 1) sh0.getRange(2, 1, sh0.getLastRow() - 1, 7).getValues().forEach(function (r) {
    const d = r[0] instanceof Date ? Utilities.formatDate(r[0], MKT_CFG.TZ, 'yyyy-MM-dd') : String(r[0]); if (d) map[d + '|' + r[2]] = [d, r[1], r[2], r[3], r[4], r[5], r[6]];
  });
  Object.keys(hist).forEach(function (sym) {
    const h = hist[sym];
    h.pts.forEach(function (p) { if (p[0] < todayKey && isFinite(p[1])) map[p[0] + '|' + sym] = [p[0], h.cls, sym, h.name, mktR_(p[1], mktDp_(p[1])), h.cur, h.src]; });
  });
  const order = { Energy: 1, Metals: 2, Agriculture: 3, Crypto: 4, FX: 5 };
  const rows = Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) {
    return (order[a[1]] || 9) - (order[b[1]] || 9) || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0) || (a[0] < b[0] ? -1 : 1);
  });
  mktWrite_(ss, MKT_CFG.SHEETS.HIST, MKT_HDR.HIST, rows, { text: [0], px: [4] });
  return rows.length;
}

/* =================================== helpers =================================== */
function mktFmt_(d) { return Utilities.formatDate(d, MKT_CFG.TZ, 'yyyy-MM-dd HH:mm'); }
function mktFmtS_(d) { return Utilities.formatDate(d, MKT_CFG.TZ, 'yyyy-MM-dd HH:mm:ss'); }
function mktDay_(d) { return Utilities.formatDate(d, MKT_CFG.TZ, 'yyyy-MM-dd'); }
function mktN_(v) { const n = Number(v); return v === null || v === '' || v === undefined || !isFinite(n) ? '' : n; }
function mktR_(v, dp) { const n = Number(v); if (v === null || v === '' || v === undefined || !isFinite(n)) return ''; const f = Math.pow(10, dp); return Math.round(n * f) / f; }
function mktPct_(a, b) { return isFinite(a) && isFinite(b) && b > 0 ? mktR_((a / b - 1) * 100, 4) : ''; }
function mktDp_(v) { const a = Math.abs(Number(v)); return a >= 1000 ? 2 : a >= 1 ? 4 : a >= 0.01 ? 6 : 8; }
function mktUnit_(cur, unit) { return (cur === 'USc' ? 'USc' : 'USD') + '/' + unit; }
function mktStatus_(t, now) { if (!t) return 'Closed'; return (now.getTime() - t.getTime()) / 60000 <= MKT_CFG.LIVE_MIN ? 'Live' : 'Closed'; }
