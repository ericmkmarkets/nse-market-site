/* Returns and risk of every NSE stock, for the Risk and Screener sections and the Performance view of the
   stock table (risk.js, app.js). No page access, so test/metrics-test.mjs loads it in Node.
   - Prices: data/history/levels.json (split and bonus adjusted), weekly closes, with today's price added.
   - Risk figures use weekly moves: many shares do not trade every day, and daily figures would then
     understate how much they move with the market.
   - Returns include dividends on the day the share starts to trade without them. */
(() => {
  'use strict';
  const DAY = 864e5; const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
  const iso = (t) => new Date(t).toISOString().slice(0, 10);
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const back = (d, months) => { const [y, m, dd] = d.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1 - months, 1)); const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate(); return iso(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), Math.min(dd, last))); };
  const week = (d) => Math.floor((Date.parse(d) / DAY + 3) / 7); // Monday to Sunday
  const last = (days, d) => { let lo = 0, hi = days.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (days[m] <= d) { k = m; lo = m + 1; } else hi = m - 1; } return k; };
  const PERIODS = { w1: (e) => iso(Date.parse(e) - 7 * DAY), m1: (e) => back(e, 1), m3: (e) => back(e, 3), ytd: (e) => (globalThis.MPDays ? globalThis.MPDays.yearStart(e) : `${+e.slice(0, 4) - 1}-12-31`), y1: (e) => back(e, 12) };

  /** Cash dividends per share as { SYM: [[first day without it, amount per share as counted today]] } */
  function dividends(actions, { firstDayWithout, fx = {}, own = {} }) { // own: the currency of shares not priced in KES
    const out = {}; const paid = new Set();
    for (const a of actions) {
      const day = a.books || a.pay; if (a.k !== 'dividend' || !day || !(a.amt > 0)) continue;
      const id = [a.s, day, a.type, a.amt].join(); if (paid.has(id)) continue; paid.add(id);
      const rate = !a.cur || a.cur === (own[a.s] || 'KES') ? 1 : own[a.s] ? null : fx[a.cur]; if (!rate) continue;
      let more = 1; // shares each old share has become since
      for (const b of actions) if (b.s === a.s && (b.k === 'bonus' || b.k === 'split') && b.books > day) { const [x, y] = b.ratio.split(':').map(Number); if (x > 0 && y > 0) more *= b.k === 'bonus' ? 1 + x / y : x / y; }
      (out[a.s] ||= []).push([firstDayWithout(day), (a.amt * rate) / more]);
    }
    for (const l of Object.values(out)) l.sort((x, y) => (x[0] < y[0] ? -1 : 1));
    return out;
  }

  /** levels.json, the index {d, c}, the 91-day bill {d, c}, dividends() and the prices on screen {day, rows} */
  function build({ levels, index, bill, divs = {}, now = null }) {
    const newer = now && now.day > levels.d[levels.d.length - 1]; const d = newer ? [...levels.d, now.day] : levels.d; const price = {};
    const live = Object.fromEntries((now?.rows || []).map((r) => [r.s, r]));
    for (const [s, x] of Object.entries(levels.s)) {
      const v = new Array(x.i).fill(null).concat(x.v); const r = live[s];
      if (newer) v.push(v[v.length - 1] * (1 + (isNum(r?.pct) ? r.pct : 0) / 100));
      price[s] = v;
    }
    const end = d[d.length - 1]; const at = (day) => last(d, day);
    const idx = d.map((x) => { const k = last(index.d, x); return k < 0 ? null : index.c[k]; });
    // week ends, up to the last finished week that the index covers too
    const W = []; d.forEach((x, i) => { if ((i === d.length - 1 ? new Date(Date.parse(x)).getUTCDay() >= 5 : week(d[i + 1]) !== week(x)) && x <= index.d[index.d.length - 1]) W.push(i); });

    /** price change in % since the start of a period, or null when the share is younger */
    function change(s, k) { const v = price[s], from = PERIODS[k](end), a = from ? at(from) : -1; return v && a >= 0 && v[a] > 0 ? (v[v.length - 1] / v[a] - 1) * 100 : null; }
    /** price change in % since the close of a given day */
    function since(s, day) { const v = price[s], a = at(day); return v && a >= 0 && v[a] > 0 ? (v[v.length - 1] / v[a] - 1) * 100 : null; }
    /** the index in % since the close of a given day */
    function indexSince(day) { const a = at(day), z = idx[idx.length - 1]; return a >= 0 && idx[a] > 0 && z > 0 ? (z / idx[a] - 1) * 100 : null; }
    function range(s) { // highest and lowest close of the last 12 months
      const v = price[s], a = at(back(end, 12)); if (!v) return null; const w = v.slice(Math.max(a, 0)).filter((x) => x > 0); if (w.length < 2) return null;
      const lo = Math.min(...w), hi = Math.max(...w), p = w[w.length - 1]; return { lo, hi, at: hi > lo ? (p - lo) / (hi - lo) : 0.5, off: (p / hi - 1) * 100 };
    }
    /** value of 1 invested at step `a`, dividends put back into the share, at every step of `steps` */
    function grown(v, dv, steps) {
      let x = 1, j = 0; const out = [1]; while (j < dv.length && dv[j][0] <= d[steps[0]]) j++;
      for (let i = 1; i < steps.length; i++) { let cash = 0; while (j < dv.length && dv[j][0] <= d[steps[i]]) cash += dv[j++][1]; x *= (v[steps[i]] + cash) / v[steps[i - 1]]; out.push(x); }
      return out;
    }
    const window_ = (years) => { const e = W[W.length - 1], from = back(d[e], 12 * years); const k = W.findIndex((i) => d[i] >= from); return k <= 0 && d[W[0]] > from ? null : W.slice(Math.max(0, k)); };
    const cash = (steps) => { const r = steps.slice(1).map((i) => { const k = last(bill.d, d[i]); return k < 0 ? null : bill.c[k]; }).filter(isNum); return r.length ? mean(r) : null; };
    const moves = (v) => v.slice(1).map((x, i) => x / v[i] - 1);
    const fall = (v) => { let top = -Infinity, worst = 0; for (const x of v) { if (x > top) top = x; worst = Math.min(worst, x / top - 1); } return worst * 100; };

    /** Risk of one share over the last 1, 3 or 5 years; `s` null = the index itself (no dividends) */
    function risk(s, years) {
      const steps = window_(years); const v = s === null ? idx : price[s]; if (!steps || steps.length < 40 || !v || !(v[steps[0]] > 0)) return null;
      const p = steps.map((i) => v[i]), m = steps.map((i) => idx[i]); const r = moves(p), rm = moves(m), n = r.length;
      const total = grown(v, s === null ? [] : divs[s] || [], steps), rt = moves(total); const mr = mean(r), mm = mean(rm); let cov = 0, vm = 0, vr = 0;
      for (let i = 0; i < n; i++) { cov += (r[i] - mr) * (rm[i] - mm); vm += (rm[i] - mm) ** 2; vr += (r[i] - mr) ** 2; }
      const vol = Math.sqrt(vr / (n - 1) * 52) * 100, rf = cash(steps); const span = (Date.parse(d[steps[n]]) - Date.parse(d[steps[0]])) / (365.25 * DAY);
      const sdT = Math.sqrt(rt.reduce((a, x) => a + (x - mean(rt)) ** 2, 0) / (n - 1) * 52) * 100;
      const days = d.slice(steps[0], steps[n] + 1).map((_, i) => v[steps[0] + i]);
      const traded = r.filter((x) => Math.abs(x) > 1e-4).length / n * 100; const thin = s !== null && traded < 25; // a price that seldom moves says nothing about the market
      return { thin, ret: (total[n] ** (1 / span) - 1) * 100, priceRet: ((p[n] / p[0]) ** (1 / span) - 1) * 100, vol, beta: vm && !thin ? cov / vm : null, fit: vm && vr && !thin ? cov * cov / (vm * vr) : null, fall: fall(days), sharpe: sdT > 0 && rf !== null && !thin ? (mean(rt) * 5200 - rf) / sdT : null, traded, rf, from: d[steps[0]], to: d[steps[n]] };
    }
    /** growth of 100, dividends included, week by week, for a comparison chart */
    function lines(list, years) {
      const steps = window_(years); if (!steps) return null; const from = Math.max(0, ...list.map((s) => steps.findIndex((i) => price[s]?.[i] > 0))); const use = steps.slice(from); if (use.length < 2) return null;
      return { dates: use.map((i) => d[i]), series: list.map((s) => ({ name: s, v: grown(price[s], divs[s] || [], use).map((x) => x * 100 - 100) })) };
    }
    return { end, change, since, indexSince, range, risk, lines, has: (s) => !!price[s] };
  }

  /** Shares that one share held at the close of `from` had become by `to`; k = [[day, new shares for each old one]] */
  const sharesFactor = (k, from, to) => (k || []).reduce((x, [day, n]) => (day > from && day <= to ? x * n : x), 1);
  /** Volatility over the last 12 months in % a year, from weekly closes: the same measure as risk().vol. d = days, c = plain closes. */
  function volatility(d, c, k) {
    const end = d[d.length - 1]; if (!end) return null;
    const W = []; d.forEach((x, i) => { if (i === d.length - 1 ? new Date(Date.parse(x)).getUTCDay() >= 5 : week(d[i + 1]) !== week(x)) W.push(i); }); if (!W.length) return null;
    const from = back(d[W[W.length - 1]], 12); if (d[W[0]] > from) return null; const w = W.filter((i) => d[i] >= from); if (w.length < 40) return null;
    const r = []; w.slice(1).forEach((i, n) => { r.push(c[i] * sharesFactor(k, d[w[n]], d[i]) / c[w[n]] - 1); for (let x = week(d[i]) - week(d[w[n]]); x > 1; x--) r.push(0); }); const m = mean(r); // a week without a trade is a week without a move
    return Math.sqrt(r.reduce((a, x) => a + (x - m) ** 2, 0) / (r.length - 1) * 52) * 100;
  }

  /** "Market value and P/E as at 22 Dec 2026." for the figures in `keys`; dates = equities.fundamentalsDates */
  const FIGURE = { mc: 'market value', pe: 'P/E', pb: 'price to book', dy: 'dividend yield' };
  function figuresAsOf(dates, keys, pretty) {
    const by = new Map();
    for (const k of keys) if (dates?.[k]) by.set(dates[k], [...(by.get(dates[k]) || []), FIGURE[k]]);
    return [...by].map(([d, n]) => { const t = n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}` : n[0]; return `${t[0].toUpperCase()}${t.slice(1)} as at ${pretty(d)}.`; }).join(' ');
  }

  (typeof window === 'undefined' ? globalThis : window).MPMetrics = { build, dividends, back, figuresAsOf, sharesFactor, volatility };
})();
