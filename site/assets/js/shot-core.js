/* Reads the "My Trades" screen of Ziidi Trader out of the words found on a screenshot.
   Pure (no page, no image): words in, trades out, so it can be tested. shot.js does the reading and the review screen.
   A card on that screen:   KEGN [sell]        KSH 1,234.56      <- what was paid or received, after charges
                            21 Aug, 09:36      100 shares | KES 12.5/share                         */
(function (root) {
  'use strict';
  const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const r2 = (x) => Math.round(x * 100) / 100;
  const p2 = (n) => String(n).padStart(2, '0');
  const num = (s) => { const v = parseFloat(String(s).replace(/,(?=\d{3}(\D|$))/g, '').replace(',', '.')); return Number.isFinite(v) ? v : NaN; };

  /** Words { t, x0, y0, x1, y1 } -> rows from top to bottom, each sorted from left to right. */
  function toRows(words) {
    const w = words.filter((x) => String(x.t).trim()).map((x) => ({ ...x, c: (x.y0 + x.y1) / 2, h: x.y1 - x.y0 })).sort((a, b) => a.c - b.c);
    if (!w.length) return [];
    const hs = w.map((x) => x.h).sort((a, b) => a - b); const tol = hs[Math.floor(hs.length / 2)] * 0.7;
    const rows = [];
    for (const x of w) { const r = rows.at(-1); if (r && x.c - r.c <= tol) { r.w.push(x); r.c = r.w.reduce((a, y) => a + y.c, 0) / r.w.length; } else rows.push({ c: x.c, w: [x] }); }
    for (const r of rows) { r.w.sort((a, b) => a.x0 - b.x0); r.text = r.w.map((x) => x.t).join(' '); }
    return rows;
  }

  // one letter wrong at most (reading slips such as KCB -> KC8)
  function near(a, b) { if (Math.abs(a.length - b.length) > 1) return false; let i = 0; while (i < a.length && a[i] === b[i]) i++; const ra = a.slice(i), rb = b.slice(i); return ra.slice(1) === rb.slice(1) || ra === rb.slice(1) || ra.slice(1) === rb; }
  function ticker(row, limitX, live) {
    const c = row.w.filter((x) => x.x0 < limitX).map((x) => ({ x, s: x.t.toUpperCase().replace(/[^A-Z0-9]/g, '') })).filter((x) => x.s.length >= 2 && x.s.length <= 5);
    for (const k of c) if (live.has(k.s)) return { sym: k.s, word: k.x, sure: true };
    for (const k of c) { if (!/^[A-Z0-9]+$/.test(k.x.t)) continue; const hit = [...live].filter((s) => near(k.s, s)); if (hit.length === 1) return { sym: hit[0], word: k.x, sure: false }; }
    const g = c.find((k) => /^[A-Z][A-Z0-9]{1,4}$/.test(k.x.t)); return g ? { sym: g.s, word: g.x, sure: false } : null;
  }

  const DETAIL = /(\d[\d,.]*)\s*shares?\b\W*(?:KES|KSH)?\s*(\d[\d,.]*)\s*(?:\/|\s|[Il1|](?=\s*share))\s*share/i;
  const WHEN = /(\d{1,2})\s*([A-Za-z]{3})[a-z]*\.?,?\s*(\d{1,2})\s*[:.]\s*(\d{2})/;
  const PAID = /K[SE5][HS5]\s*(\d[\d,.]*\d|\d)/i;

  /** opts: live = Set of NSE tickers; side(word) = 'buy' | 'sell' | null from the badge's colour; fee(value) = usual charge. */
  function read(words, { live = new Set(), side = () => null, fee = () => null } = {}) {
    const rows = toRows(words); const out = []; let cut = 0;
    rows.forEach((r, i) => {
      const d = DETAIL.exec(r.text); if (!d) return;
      const when = WHEN.exec(r.text); const head = rows[i - 1]; const paid = head && !DETAIL.test(head.text) ? PAID.exec(head.text) : null;
      if (!paid || !when || !MON[when[2].toLowerCase()]) { cut++; return; }
      const at = head.w.find((x) => /^K[SE5][HS5]/i.test(x.t));
      const tk = ticker(head, at ? at.x0 : Infinity, live);
      const qty = num(d[1]), price = num(d[2].replace(/[.,]$/, '')), amount = num(paid[1]);
      if (!(qty > 0) || !(price > 0) || !(amount > 0)) { cut++; return; }
      const value = qty * price; const flags = [];
      const bySum = amount > value ? 'buy' : 'sell'; const byColour = tk ? side(tk.word) : null;
      const kind = byColour || bySum; const fees = r2(kind === 'buy' ? amount - value : value - amount); const usual = fee(value);
      if (!tk) flags.push('The share could not be read.'); else if (!tk.sure) flags.push('Check the share.');
      if (byColour && byColour !== bySum || fees < 0 || (usual ? Math.abs(fees - usual) > Math.max(2, value * 0.006) : fees > value * 0.05)) flags.push('Shares × price and the amount do not fit together. Check the numbers.');
      out.push({ symbol: tk ? tk.sym : '', kind, day: +when[1], mon: MON[when[2].toLowerCase()], time: `${p2(+when[3])}:${when[4]}`, qty, price, amount, fees, flags });
    });
    return { trades: out, cut, ziidi: /zii\s*di/i.test(rows.slice(0, 8).map((r) => r.text).join(' ')) || out.length > 0, tab: /my\s*trades/i.test(rows.map((r) => r.text).join(' ')) };
  }

  const real = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCMonth() === m - 1 && t.getUTCDate() === d; };
  /** The screen shows no year. The list runs from the newest trade down, so each date is the latest one that is not after
      the trade above it (or the day of the screenshot). fits(symbol, date, price) says whether the market price of that day
      agrees (true / false / null = unknown); a year that does not fit gives way to an earlier one that does. */
  function addYears(trades, until, fits = () => null) {
    let top = until;
    return trades.map((t) => {
      let y = +top.slice(0, 4); const iso = (yy) => `${yy}-${p2(t.mon)}-${p2(t.day)}`;
      while (iso(y) > top || !real(y, t.mon, t.day)) { y--; if (y < 2000) break; }
      let date = iso(y); const ok = fits(t.symbol, date, t.price); const flags = [...t.flags];
      if (ok === false) { const back = [1, 2, 3].map((k) => iso(y - k)).find((x) => fits(t.symbol, x, t.price) === true); if (back) date = back; else flags.push('The price is far from the market price of that day. Check the date and the price.'); }
      top = date; return { ...t, date, flags };
    });
  }
  /** Same trade, same reference, so a second screenshot with the same card adds nothing. */
  function addRefs(trades) {
    const n = new Map();
    return trades.map((t) => { const k = `ZT-${t.date.replace(/-/g, '')}-${t.time.replace(':', '')}-${t.symbol}-${t.kind[0].toUpperCase()}-${t.qty}@${t.price}`; const i = (n.get(k) || 0) + 1; n.set(k, i); return { ...t, ref: i > 1 ? `${k}#${i}` : k }; });
  }

  const API = { toRows, read, addYears, addRefs };
  if (typeof module === 'object' && module.exports) module.exports = API; else root.MPShotCore = API;
})(typeof window !== 'undefined' ? window : globalThis);
