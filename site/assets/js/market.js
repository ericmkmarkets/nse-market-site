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
  return { effects, headline, treemap, heat, find };
})();
