/* Treasury bill and bond arithmetic for the calculator and the coming dates (fixed-tools.js). No page
   access, so the tests load it in Node. Conventions are CBK's own, checked in test/bond-core-test.mjs:
   - a bill is sold at 100 / (1 + rate x days / 365);
   - a bond pays half its coupon every 182 days counted back from maturity, and is discounted at half the
     yield per 182 days. CBK's auction price includes the interest built up since the last coupon; the
     price quoted in trading does not. */
(() => {
  'use strict';
  const DAY = 864e5, STEP = 182;
  const at = (k) => Date.parse(`${k}T00:00:00Z`), key = (t) => new Date(t).toISOString().slice(0, 10);
  const addDays = (k, n) => key(at(k) + n * DAY);
  const between = (a, b) => Math.round((at(b) - at(a)) / DAY);

  /** Tax on interest: none on infrastructure bonds, 10% on bonds issued for ten years or more, 15% on the rest. */
  const taxRate = (issue) => { const m = /^(FXD|IFB|SDB)\d+\/\d{4}\/([\d.]+)/.exec(issue || ''); return !m ? 0.15 : m[1] === 'IFB' ? 0 : +m[2] >= 10 ? 0.1 : 0.15; };
  /** What is left of a yearly return after inflation, both in %. */
  const real = (y, inflation) => ((1 + y / 100) / (1 + inflation / 100) - 1) * 100;

  /** face in KES, rate and yields in % a year */
  function bill({ face, rate, days, tax = 0.15 }) {
    const price = 100 / (1 + (rate / 100) * (days / 365));
    const cost = face * price / 100, interest = face - cost, taxed = interest * tax, net = interest - taxed;
    return { price, cost, interest, tax: taxed, net, netYield: (net / cost) * (365 / days) * 100, netEffective: ((1 + net / cost) ** (365 / days) - 1) * 100 };
  }

  /** Coupon dates after `from`, up to and including `to` (default: maturity). */
  function couponDates(maturity, from, to = maturity) {
    const out = []; for (let d = maturity; d > from; d = addDays(d, -STEP)) if (d <= to) out.unshift(d);
    return out;
  }

  // value today of `flows` = [[periods from now, amount]] at `y` % a year, half per period
  const value = (flows, y) => flows.reduce((s, [n, a]) => s + a / (1 + y / 200) ** n, 0);
  function solve(flows, price) { // the yield at which the flows are worth the price
    let lo = -99, hi = 400;
    if (!(price > 0) || value(flows, lo) < price || value(flows, hi) > price) return null;
    for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (value(flows, m) > price) lo = m; else hi = m; }
    return (lo + hi) / 2;
  }

  /** Give `yield` or `price` (per 100, without the interest built up). Everything returned is per 100 of
      face. `parts` = [[date, share of what is still outstanding]]: principal repaid before maturity. */
  function bond({ coupon, maturity, settle, yield: y, price, tax = 0.1, parts = [] }) {
    if (!(maturity > settle)) return null;
    const dates = couponDates(maturity, settle); const half = coupon / 2;
    const first = between(settle, dates[0]) / STEP; const accrued = half * (1 - first);
    const share = Object.fromEntries(parts); let owed = 1; // principal still outstanding, and what each date repays
    const plan = dates.map((d, i) => { const held = owed, back = i === dates.length - 1 ? held : held * (share[d] || 0); owed -= back; return { date: d, held, back }; });
    const flows = (after, redeem) => plan.map((x, i) => [first + i, after * x.held + redeem * x.back]);
    const gross = flows(half, 100);
    if (y === undefined || y === null) y = solve(gross, price + accrued); else price = value(gross, y) - accrued;
    if (y === null || !(price > 0)) return null;
    const dirty = price + accrued; const taxOnGain = Math.max(0, 100 - price) * tax; // a discount is taxed like interest
    const net = solve(flows(half * (1 - tax), 100 - taxOnGain), dirty);
    return { yield: y, price, accrued, dirty, dates: plan.filter((x) => x.held > 1e-9).map((x) => x.date), repaid: plan.filter((x) => x.back > 0).map((x) => [x.date, x.back * 100]), half, halfNet: half * (1 - tax), taxOnGain, netYield: net, netEffective: net === null ? null : ((1 + net / 200) ** (365 / STEP) - 1) * 100 };
  }

  const working = (k, holiday, step) => { while ([0, 6].includes(new Date(at(k)).getUTCDay()) || holiday(k)) k = addDays(k, step); return k; };
  /** The coming T-bill auctions. Bills are dated every Monday and sold the Thursday before, or the last
      working day before that. `latest`: {date, issues: {91: 2713, ...}} of the newest sale. */
  function billAuctions({ latest, today, count = 4, holiday = () => null }) {
    const out = [];
    for (let w = 1; out.length < count && w < 60; w++) {
      const value_ = addDays(latest.date, 7 * w), sale = working(addDays(value_, -4), holiday, -1);
      if (sale < today) continue;
      out.push({ sale, value: value_, pay: working(value_, holiday, 1), issues: Object.entries(latest.issues).map(([t, n]) => ({ tenor: +t, issue: `${n + w}/${String(t).padStart(3, '0')}`, matures: addDays(value_, +t) })) });
    }
    return out;
  }
  /** Coupon and repayment dates of all bonds within `days`, first to last. */
  function payments(list, today, days, holiday = () => null) {
    const to = addDays(today, days), out = [];
    for (const b of list) for (const d of couponDates(b.maturity, addDays(today, -1), b.maturity < to ? b.maturity : to)) out.push({ date: d, paid: working(d, holiday, 1), issue: b.issue, coupon: b.coupon, per100: b.coupon / 2, tax: taxRate(b.issue), last: d === b.maturity, part: (b.parts || []).find(([x]) => x === d)?.[1] || 0 });
    return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.issue < b.issue ? -1 : 1));
  }

  (typeof window === 'undefined' ? globalThis : window).MPBond = { bill, bond, real, taxRate, couponDates, billAuctions, payments, addDays, between };
})();
