/* Plain sums behind four additions, with no page in them (test/extras-test.mjs): what is new since the reader last looked,
   the bond ladder, how shares move around results and dividends, and the name of a shared picture. extras.js draws them. */
globalThis.MPExtras = (() => {
  'use strict';
  const isNum = (x) => typeof x === 'number' && Number.isFinite(x); const DAY = /^\d{4}-\d\d-\d\d$/;
  const nf = (x, d = 2) => x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const joined = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

  // ---------- since you last looked ----------
  const PAUSE = 4 * 3600e3; // away this long: the next look is a new visit
  /** The visit book { day: newest market day seen, at: when, base: market day of the visit before this one }. */
  function visit(old, day, now) {
    if (!old || !DAY.test(old.day) || !DAY.test(old.base) || !isNum(old.at)) return { day, at: now, base: day };
    return { day, at: now, base: now - old.at >= PAUSE ? old.day : old.base };
  }
  const away = (b) => (b.base < b.day ? b.base : null);
  const seen = (b) => ({ ...b, base: b.day });

  const REPORT = { fy: 'full-year results', h1: 'half-year results', q1: 'first-quarter results', q3: 'nine-month results' };
  const moved = (x, name) => (Math.abs(x) < 0.005 ? `${name} did not move` : `${name} ${x > 0 ? 'rose' : 'fell'} ${nf(Math.abs(x))}%`);
  /** What happened after the market day `from`, as [{ text, ref | to | refs }]. H = MPMetrics.build(), A = company-actions.json */
  function news({ d, H, A, from, today, watch = [], name = (s) => s }) {
    const out = []; const rows = d.sections.equities?.rows || [], F = d.sections.fixedIncome || {}; const inside = (x) => x > from && x <= today; const mine = new Set(watch);
    const n = H.indexSince(from); if (isNum(n)) out.push({ ref: 'index:NASI', text: `${moved(n, 'The NASI')}.` });
    const moves = (list) => list.map((s) => ({ s, x: H.since(s, from) })).filter((r) => isNum(r.x)).sort((a, b) => Math.abs(b.x) - Math.abs(a.x));
    const own = moves(watch).slice(0, 5);
    if (own.length) out.push({ refs: own.map((r) => `stock:${r.s}`), text: `${joined(own.map((r) => moved(r.x, name(r.s))))}.` });
    else {
      const all = moves(rows.map((r) => r.s)).sort((a, b) => b.x - a.x), up = all[0], down = all[all.length - 1];
      const parts = [up?.x > 0.005 && `${name(up.s)} rose most, by ${nf(up.x)}%`, down?.x < -0.005 && `${name(down.s)} fell most, by ${nf(-down.x)}%`].filter(Boolean);
      if (parts.length) out.push({ refs: [up, down].filter((r, i) => (i ? r.x < -0.005 : r.x > 0.005)).map((r) => `stock:${r.s}`), text: `${parts.join(', and ')}.` });
    }
    const first = (a, b) => mine.has(b.s) - mine.has(a.s); const few = (list, line, rest) => { list.slice(0, 4).forEach((x) => out.push(line(x))); if (list.length > 4) out.push(rest(list.length - 4)); };
    const said = new Set(); const div = (A?.rows || []).filter((a) => a.k === 'dividend' && a.amt > 0 && a.announced && inside(a.announced) && !said.has(`${a.s}${a.type}${a.amt}`) && said.add(`${a.s}${a.type}${a.amt}`)).sort(first);
    few(div, (a) => { const t = String(a.type || '').toLowerCase(); return { ref: `stock:${a.s}`, text: `${name(a.s)} announced ${/^[aeiou]/.test(t) ? 'an' : 'a'} ${t ? `${t} ` : ''}dividend of ${a.cur || 'KES'} ${nf(a.amt)} a share.` }; }, (k) => ({ to: 'calendar', text: `${k} more dividend${k === 1 ? ' was' : 's were'} announced.` }));
    few((A?.results || []).filter((r) => REPORT[r.k] && inside(r.d)).sort(first), (r) => ({ ref: `stock:${r.s}`, text: `${name(r.s)} published ${REPORT[r.k]}.` }), (k) => ({ to: 'documents', text: `${k} more compan${k === 1 ? 'y' : 'ies'} published results.` }));
    const T = F.tbills?.history; const last = T?.dates?.length - 1; // bills are dated the Monday after the sale
    if (last > 0 && inside(T.dates[last]) && T.t364) { let i = last; while (i >= 0 && T.dates[i] > from) i--; const a = T.t364[i], b = T.t364[last]; if (isNum(a) && isNum(b)) out.push({ ref: 'cbk:tbill364', text: Math.abs(a - b) < 0.0005 ? `The 364-day T-bill rate stayed at ${nf(b, 3)}%.` : `The 364-day T-bill rate went from ${nf(a, 3)}% to ${nf(b, 3)}%.` }); }
    for (const a of (F.auctions || []).filter((x) => x.status === 'result' && x.type !== 'buyback' && inside(x.auctionDate || '')).slice(0, 2)) { const b = (a.bonds || []).filter((x) => isNum(x.avgRate)); if (b.length) out.push({ to: 'fixed', text: `Bond auction: ${joined(b.map((x) => `${x.issue} sold at an average of ${nf(x.avgRate, 3)}%`))}.` }); }
    return out;
  }

  // ---------- bond ladder ----------
  const SMALL = 1e6; // KES: up to here an early-repaying bond is repaid in full on its first date
  /** holdings: [[issue, face value in KES]]. What comes back, by calendar year and for the next twelve months, coupons after tax. */
  function ladder({ list, holdings, today }) {
    const B = globalThis.MPBond; const by = new Map(list.map((b) => [b.issue, b])); const unknown = [], pays = [], held = [];
    for (const [issue, face] of holdings || []) {
      if (!(face > 0) || !isNum(face)) continue; const b = by.get(issue); if (!b || b.maturity <= today) { unknown.push(issue); continue; }
      const tax = B.taxRate(issue); const early = (b.parts || []).filter(([x]) => x > today); const share = Object.fromEntries(early.length && face <= SMALL ? [[early[0][0], 1]] : early); let owed = 1; held.push({ issue, face, maturity: early.length && face <= SMALL ? early[0][0] : b.maturity, coupon: b.coupon });
      const dates = B.couponDates(b.maturity, today); dates.forEach((x, i) => { if (owed < 1e-9) return; const back = i === dates.length - 1 ? owed : owed * (share[x] || 0); pays.push({ d: x, issue, coupon: face * owed * b.coupon / 200 * (1 - tax), back: face * back }); owed -= back; });
    }
    if (!pays.length) return null; pays.sort((a, b) => (a.d < b.d ? -1 : 1)); const sum = (xs, k) => xs.reduce((a, x) => a + x[k], 0);
    const y0 = +pays[0].d.slice(0, 4), y1 = +pays[pays.length - 1].d.slice(0, 4); const years = []; for (let y = y0; y <= y1; y++) { const p = pays.filter((x) => x.d.startsWith(`${y}`)); years.push({ y, coupon: sum(p, 'coupon'), back: sum(p, 'back') }); }
    const [ty, tm] = today.split('-').map(Number); const months = Array.from({ length: 12 }, (_, i) => { const m = new Date(Date.UTC(ty, tm + i, 1)).toISOString().slice(0, 7); const p = pays.filter((x) => x.d.startsWith(m)); return { m, coupon: sum(p, 'coupon'), back: sum(p, 'back'), issues: [...new Set(p.map((x) => x.issue))] }; });
    const face = sum(held, 'face'); const due = pays.filter((x) => x.back); const yearsOut = due.reduce((a, x) => a + x.back * B.between(today, x.d), 0) / face / 365.25;
    const firstBack = years.findIndex((y) => y.back > 0); return { face, held, unknown, years, months, gaps: years.slice(firstBack).filter((y) => !(y.back > 0)).map((y) => y.y), next12: sum(months, 'coupon'), life: yearsOut, pays };
  }

  // ---------- shares around their results and dividends ----------
  const SIDE = 10; // trading days on each side of the day
  /** rows of data/history/events.json: { a: 21 running differences with the NASI in %, zero on the day before }. */
  function study(rows) {
    if (!rows.length) return null; const at = (d) => d + SIDE; const n = rows.length;
    const stat = (f) => { const v = rows.map(f), m = v.reduce((a, b) => a + b, 0) / n, s = [...v].sort((a, b) => a - b); const sd = n > 1 ? Math.sqrt(v.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1)) : 0; return { mean: m, median: n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2, up: v.filter((x) => x > 0).length, t: sd > 1e-9 ? m / (sd / Math.sqrt(n)) : null }; };
    return { n, path: rows[0].a.map((_, i) => rows.reduce((a, r) => a + r.a[i], 0) / n), before: stat((r) => r.a[at(-1)] - r.a[0]), first: stat((r) => r.a[at(1)] - r.a[at(-1)]), after: stat((r) => r.a[at(SIDE)] - r.a[at(1)]) };
  }

  const fileName = (sym, day) => `market-pulse-${sym ? `${sym.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-` : ''}${day}.png`;
  return { visit, away, seen, news, ladder, study, SIDE, fileName };
})();
