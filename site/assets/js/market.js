/* What the home page says about the market, as plain sums with no page in them (test/market-test.mjs):
   the headline, each share's push on the NASI, the heat map's shapes and the search box's matches. */
globalThis.MPMarket = (() => {
  'use strict';
  const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
  const WHOLE_PARENT = new Set(['DNTE']); // a depository receipt: its market value is that of the whole company abroad
  const two = (x) => x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const joined = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

  /** Each share's push on the index, in points: its change in market value, as a part of the whole market the day before.
      `index` is the NASI's last official close; when that is not of `day` yet, the push is measured from it and marked live.
      null when the parts do not add up to the official move, or the close is not the one just before `day` (prevDay). */
  function effects(rows, index, day, prevDay) {
    if (!index || !isNum(index.level) || !day) return null;
    const live = index.asOf !== day; if (live && (index.asOf > day || (prevDay && index.asOf !== prevDay))) return null;
    const base = live ? index.level : index.level / (1 + (index.pct || 0) / 100); const actual = live ? null : index.level - base;
    const xs = (rows || []).filter((r) => r.mc > 0 && isNum(r.pct) && r.pct > -100 && !WHOLE_PARENT.has(r.s)).map((r) => ({ s: r.s, was: r.mc / (1 + r.pct / 100), now: r.mc }));
    const all = xs.reduce((a, x) => a + x.was, 0); if (!all) return null;
    const list = xs.map((x) => ({ s: x.s, pts: (x.now - x.was) / all * base })).sort((a, b) => Math.abs(b.pts) - Math.abs(a.pts)); const sum = list.reduce((a, x) => a + x.pts, 0);
    if (!live && Math.abs(sum - actual) > Math.max(base * 0.0006, Math.abs(actual) * 0.2)) return null;
    return { list, sum, actual, base, live };
  }

  function headline({ rows = [], index, day, prevDay, name = (s) => s, open = false, today = false }) {
    const v = rows.filter((r) => isNum(r.pct)); if (!v.length) return 'Waiting for NSE prices';
    const up = v.filter((r) => r.pct > 0).length, down = v.filter((r) => r.pct < 0).length; const E = effects(rows, index, day, prevDay);
    if (open) {
      const top = E?.list[0]; const more = top && Math.abs(top.pts) > E.base * 0.0002 ? ` ${name(top.s)} is ${top.pts > 0 ? 'lifting the market' : 'weighing on the market'} most.` : '';
      return `${up} NSE stock${up === 1 ? ' is' : 's are'} up and ${down} ${down === 1 ? 'is' : 'are'} down.${more}`;
    }
    if (!index || index.asOf !== day || !isNum(index.pct)) return `${up} NSE stock${up === 1 ? '' : 's'} rose and ${down} fell ${today ? 'today' : 'at the last close'}.`;
    const at = `at ${two(index.level)}`; if (Math.abs(index.pct) < 0.005) return `The NASI ended almost unchanged ${at}, with ${up} stock${up === 1 ? '' : 's'} up and ${down} down.`;
    const way = Math.sign(index.pct); const same = (E?.list || []).filter((x) => Math.sign(x.pts) === way); const gross = same.reduce((a, x) => a + Math.abs(x.pts), 0);
    const lead = same.filter((x) => Math.abs(x.pts) >= gross * 0.1).slice(0, 3).map((x) => name(x.s));
    return `The NASI ${way > 0 ? 'rose' : 'fell'} ${Math.abs(index.pct).toFixed(2)}% to ${two(index.level)}${lead.length ? `, ${way > 0 ? 'lifted' : 'pulled down'} by ${joined(lead)}` : ''}.`;
  }

  /** Squarified rectangles: [{k, v}] into a W by H box, each with an area in line with its value. */
  function treemap(items, W, H, x = 0, y = 0) {
    let xs = items.filter((i) => i.v > 0).sort((a, b) => b.v - a.v); const total = xs.reduce((a, i) => a + i.v, 0); if (!total || !(W > 0) || !(H > 0)) return [];
    const scale = W * H / total; xs = xs.map((i) => ({ ...i, a: i.v * scale })); const out = [];
    const worst = (row, side) => { const s = row.reduce((a, i) => a + i.a, 0); return Math.max(...row.map((i) => Math.max(side * side * i.a / (s * s), s * s / (side * side * i.a)))); };
    while (xs.length) {
      const side = Math.min(W, H); const row = [xs.shift()]; while (xs.length && worst([...row, xs[0]], side) <= worst(row, side)) row.push(xs.shift());
      const deep = row.reduce((a, i) => a + i.a, 0) / side; let at = 0;
      for (const { a, ...i } of row) { const len = a / deep; out.push(W >= H ? { ...i, x, y: y + at, w: deep, h: len } : { ...i, x: x + at, y, w: len, h: deep }); at += len; }
      if (W >= H) { x += deep; W -= deep; } else { y += deep; H -= deep; }
    }
    return out;
  }
  /** The whole market in one box: sectors, and shares inside them. Shares that would be too small to read, have no market
      value or are suspended come back in `small`. */
  function heat(rows, W, H, minArea = 2400, head = 0) {
    const sized = (r) => r.mc > 0 && !r.halted && !WHOLE_PARENT.has(r.s); let big = rows.filter(sized);
    const total = big.reduce((a, r) => a + r.mc, 0); big = big.filter((r) => r.mc / total * W * H >= minArea);
    const by = {}; big.forEach((r) => (by[r.sec] ||= []).push(r));
    const sectors = treemap(Object.entries(by).map(([k, l]) => ({ k, v: l.reduce((a, r) => a + r.mc, 0), rows: l })), W, H).map((s) => {
      const top = head && s.h > 3.4 * head && s.w > 90 ? head : 0; return { ...s, top, tiles: treemap(s.rows.map((r) => ({ k: r.s, v: r.mc, r })), s.w, s.h - top, 0, top) };
    });
    const rank = (r) => (r.halted ? 3 : WHOLE_PARENT.has(r.s) ? 2 : r.mc > 0 ? 0 : 1);
    return { sectors, small: rows.filter((r) => !big.includes(r)).sort((a, b) => rank(a) - rank(b) || (b.mc || 0) - (a.mc || 0)) };
  }

  /** Search: [{t: ticker, n: name}], best first. Every word typed must start a word of the ticker or the name. */
  function find(list, q, max = 8) {
    const words = String(q).toLowerCase().split(/\s+/).filter(Boolean); if (!words.length) return [];
    const score = (x) => {
      const t = (x.t || '').toLowerCase(), n = (x.n || '').toLowerCase(); let sum = 0;
      for (const w of words) { const s = t === w ? 0 : t.startsWith(w) ? 1 : n.startsWith(w) ? 2 : n.split(/[^a-z0-9]+/).some((p) => p.startsWith(w)) ? 3 : t.includes('/') && t.includes(w) ? 4 : -1; if (s < 0) return -1; sum += s; }
      return sum;
    };
    return list.map((x, i) => [score(x), i, x]).filter((x) => x[0] >= 0).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, max).map((x) => x[2]);
  }
  /** Trading days it takes to sell `amount` when a fifth of a normal day's trade is yours to take. Infinity: it hardly trades; null: not known. */
  function sellDays(amount, normal) { return !isNum(normal) ? null : normal > 0 ? Math.max(1, Math.ceil(amount / (normal / 5) - 1e-9)) : Infinity; }
  const sellText = (n) => (n === null || n === undefined ? '' : n === Infinity ? 'Hardly trades' : n > 250 ? 'Over a year' : n > 20 ? `About ${Math.round(n / 5)} weeks` : n > 1 ? `About ${n} days` : 'Within a day');

  const ORD = ['', '', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth']; const NUM = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  /** The day in up to four sentences. Each comes from a fixed rule and carries the data it rests on (ref for the overview). Figures of another day stay out. */
  function story({ rows = [], day, index, market, name = (s) => s, open = false }) {
    const v = rows.filter((r) => isNum(r.pct)); const out = []; if (!v.length) return out; const mv = (n, one, many) => `${n} ${n === 1 ? one : many}`;
    const h = index?.h || [];
    if (!open && index?.asOf === day && isNum(index.pct) && h.length > 2 && Math.abs(h[h.length - 1] - index.level) < 0.02 && Math.abs(index.pct) >= 0.005) {
      const way = Math.sign(index.pct); let run = 1; while (run < h.length - 1 && Math.sign(h[h.length - 1 - run] - h[h.length - 2 - run]) === way) run++;
      let far = 1; while (far < h.length && (h[h.length - 1 - far] - index.level) * way < 0) far++;
      const best = far >= 5 && far > run ? `, at its ${way > 0 ? 'highest' : 'lowest'} in ${far >= h.length ? 'at least ' : ''}${NUM[far] || far} trading days` : '';
      out.push({ ref: `index:${index.name}`, text: `The NASI closed ${way > 0 ? 'higher' : 'lower'}${run > 1 ? ` for the ${ORD[run] || `${run}th`} day in a row` : ''}${best}.` });
    }
    const up = v.filter((r) => r.pct > 0).length, down = v.filter((r) => r.pct < 0).length, flat = v.length - up - down;
    out.push({ ref: 'breadth:NSE', text: open ? `So far ${mv(up, 'share is', 'shares are')} up, ${mv(down, 'is', 'are')} down and ${mv(flat, 'has', 'have')} not moved.` : `${mv(up, 'share', 'shares')} rose, ${down} fell and ${flat} did not move.` });
    if (!open && market?.asOf === day && market.turnover > 0) {
      const m = market.turnover, x = market.usual > 0 ? (m / market.usual - 1) * 100 : null; const top = v.filter((r) => r.vol > 0 && r.p > 0).map((r) => ({ s: r.s, x: r.vol * r.p })).sort((a, b) => b.x - a.x)[0];
      const than = x === null ? '' : Math.abs(x) < 5 ? ', about as much as on a normal day' : `, ${Math.round(Math.abs(x))}% ${x > 0 ? 'more' : 'less'} than on a normal day`; const part = top ? Math.round(top.x / m * 100) : 0;
      out.push({ ref: top ? `stock:${top.s}` : 'breadth:NSE', text: `KES ${m >= 1e9 ? `${(m / 1e9).toFixed(1)} bn` : `${Math.round(m / 1e6)} m`} changed hands${than}.${part >= 10 && part <= 100 ? ` ${name(top.s)} alone was ${part}% of it.` : ''}` });
    }
    const by = {}; v.forEach((r) => (by[r.sec] ||= []).push(r.pct)); const secs = Object.entries(by).filter(([, l]) => l.length >= 3).map(([k, l]) => [k, l.reduce((a, b) => a + b, 0) / l.length]).sort((a, b) => b[1] - a[1]);
    const good = secs[0], bad = secs[secs.length - 1];
    if (secs.length > 1 && good[1] > 0.05) out.push({ ref: `sector:${good[0]}`, text: `${good[0]} shares ${open ? 'are doing' : 'did'} best, with an average gain of ${good[1].toFixed(2)}%.${bad[1] < -0.05 ? ` ${bad[0]} shares ${open ? 'are doing' : 'did'} worst, down ${Math.abs(bad[1]).toFixed(2)}%.` : ''}` });
    else if (secs.length > 1 && bad[1] < -0.05) out.push({ ref: `sector:${bad[0]}`, text: `No group of shares gained on average. ${bad[0]} shares ${open ? 'are doing' : 'did'} worst, down ${Math.abs(bad[1]).toFixed(2)}%.` });
    return out;
  }

  /** Dated events from `today` for `days` days: company dates, results, bond and T-bill sales, days the exchange is shut. `bills` comes from bond-core.js. */
  function ahead({ today, days = 7, actions = [], results = [], fixed = {}, bills, holiday = () => null, name = (s) => s }) {
    const plus = (n) => new Date(Date.parse(today) + n * 864e5).toISOString().slice(0, 10); const end = plus(days); const inside = (d) => d && d >= today && d < end; const out = []; const lower = (s) => String(s || '').toLowerCase();
    for (const a of actions) {
      const div = a.k === 'dividend'; const kind = div ? `${lower(a.type) ? `${lower(a.type)} ` : ''}dividend${isNum(a.amt) ? ` of ${a.cur || 'KES'} ${a.amt.toFixed(2)} a share` : ''}` : a.k === 'bonus' ? 'bonus issue' : a.k === 'rights' ? 'rights issue' : a.k === 'split' ? 'share split' : 'corporate action';
      if (inside(a.books)) out.push({ d: a.books, ref: `stock:${a.s}`, text: `${name(a.s)} closes its books for a ${kind}` }); if (div && inside(a.pay)) out.push({ d: a.pay, ref: `stock:${a.s}`, text: `${name(a.s)} pays its ${kind}` });
    }
    for (const r of results) if (inside(r.d)) out.push({ d: r.d, ref: `stock:${r.s}`, text: `${name(r.s)} results expected, going by last year` });
    const T = fixed.tbills?.latest || []; const last = T.map((t) => t.date).sort().pop(); const issues = Object.fromEntries(T.filter((t) => t.date === last).map((t) => [t.tenor, parseInt(String(t.issue).replace(/\D/g, ''), 10)]).filter(([, n]) => n));
    if (bills && Object.keys(issues).length) for (const b of bills({ latest: { date: last, issues }, today, holiday })) if (inside(b.sale)) out.push({ d: b.sale, to: 'fixed', text: 'T-bill auction' });
    for (const a of fixed.auctions || []) { const d = a.saleEnd || a.auctionDate; if (a.status !== 'result' && inside(d)) out.push({ d, to: 'fixed', text: `Bond ${a.type === 'buyback' ? 'buyback' : a.type === 'switch' ? 'switch' : 'sale'} closes: ${(a.issues || []).join(', ')}` }); }
    for (let i = 0; i < days; i++) { const d = plus(i), n = holiday(d); if (n && new Date(d).getUTCDay() % 6) out.push({ d, to: 'calendar', text: `NSE closed for ${n}` }); }
    return out.map((x, i) => [x, i]).sort((a, b) => (a[0].d < b[0].d ? -1 : a[0].d > b[0].d ? 1 : a[1] - b[1])).map((x) => x[0]);
  }
  /** Every source of the site: what it gives, the newest thing it gave, and whether that is later than its own rhythm allows.
      `at` is a time, `day` a date; one of them says how fresh the data is. */
  function health(d, { now = Date.now(), holiday = () => null, news = null } = {}) {
    const S = d.sections || {}; const HOUR = 3600e3, DAY = 24 * HOUR, EAT = 3 * HOUR; const key = (t) => new Date(t).toISOString().slice(0, 10); const work = (k) => new Date(k).getUTCDay() % 6 !== 0 && !holiday(k);
    const time = (s) => { const m = /^(\d{4}-\d\d-\d\d)[ T](\d\d?:\d\d(?::\d\d)?)(?:\s*EAT)?$/.exec(String(s || '')); const t = m ? Date.parse(`${m[1]}T${m[2].padStart(5, '0')}Z`) - EAT : Date.parse(s || ''); return Number.isFinite(t) ? t : null; };
    /** the newest working day whose data should be out: `hour` is the time (EAT) it comes out, `back` the working days it may take on top */
    const dueDay = (hour, back = 0) => { let t = Date.parse(key(now + EAT)); let k = key(t); const past = (now + EAT) % DAY >= hour * HOUR; if (!(work(k) && past)) do { t -= DAY; k = key(t); } while (!work(k)); for (let i = 0; i < back; i++) do { t -= DAY; k = key(t); } while (!work(k)); return k; };
    const byDay = (id, name, what, source, day, due, to) => ({ id, name, what, source, day: day || null, late: !day || day < due, to });
    const byTime = (id, name, what, source, at, hours, to) => { const t = time(at); return { id, name, what, source, at: t, late: !t || now - t > hours * HOUR, to }; };
    const E = S.equities || {}, F = S.fixedIncome || {}, eat = (t) => (t ? key(t + EAT) : null); const newest = (a) => a.filter(Boolean).sort().pop();
    return [
      byDay('feed', 'Live NSE prices', 'Every minute in trading hours', 'AIB DigiTrader', eat(time(E.feedAsOf || E.asOf)), dueDay(10), 'equities'),
      byDay('closes', 'Official closing prices', 'Closes, volumes and turnover, each evening', 'Nairobi Securities Exchange', S.market?.asOf, dueDay(19), 'equities'),
      byDay('indices', 'Index levels', 'NASI, NSE 10, 20, 25 and Banking, each evening', 'Nairobi Securities Exchange', newest((S.indices?.rows || []).map((r) => r.asOf)), dueDay(19), 'indices'),
      byDay('history', 'Price history', 'Daily closes from 2010', 'LSEG Refinitiv, then our own archive', d.historyIndex?.last, dueDay(20), 'history'),
      byDay('ratios', 'Market value, P/E and dividend yield', 'Each trading day', 'LSEG Refinitiv', newest(Object.values(E.fundamentalsDates || {})), dueDay(20, 2), 'equities'),
      byDay('shilling', 'Shilling rates', 'Each working day', 'Central Bank of Kenya', S.macro?.cbkFx?.asOf, dueDay(12, 1), 'macro'),
      byDay('bills', 'T-bill results', 'Each week', 'Central Bank of Kenya', newest((F.tbills?.latest || []).map((x) => x.date)), key(now - 9 * DAY), 'fixed'),
      byTime('auctions', 'Bond auctions', 'Checked every hour', 'Central Bank of Kenya', F.auctionsUpdatedAt, 6, 'fixed'),
      byDay('trades', 'Bond trading', 'Published some days after the trades', 'Central Bank of Kenya', F.trades?.to, key(now - 21 * DAY), 'fixed'),
      byTime('cbk', 'Inflation, rates and trade figures', 'Checked every three hours; most come out monthly', 'Central Bank of Kenya', S.macro?.indicatorsUpdatedAt, 12, 'macro'),
      byTime('company', 'Company notices and results', 'Checked through the day', 'Nairobi Securities Exchange', d.disclosures?.checkedAt, 30, 'calendar'),
      byTime('world', 'World map', 'Shares and indices of other markets', 'Yahoo Finance', S.world?.updatedAt, 4, 'global'),
      byTime('global', 'Global indices', 'Every 15 minutes', 'Yahoo Finance', S.global?.updatedAt, 4, 'global'),
      byTime('commodities', 'Oil, metals and crops', 'Every few minutes', 'Yahoo Finance', S.commodities?.updatedAt, 4, 'commodities'),
      byTime('fx', 'Major currency pairs', 'With every update of the site', 'Yahoo Finance', S.fx?.updatedAt, 4, 'macro'),
      byTime('crypto', 'Crypto', 'Every few minutes', 'CoinGecko', S.crypto?.updatedAt, 4, 'crypto'),
      byTime('news', 'News', 'With every update of the site', 'News feeds', news?.fetchedAt, 8, 'news'),
    ];
  }
  return { health, effects, headline, treemap, heat, find, sellDays, sellText, story, ahead };
})();
