/* The sector page of the overview popup (overview.js): written summary, sector against the whole NSE, stock-by-stock
   comparison, performance by period and by year. History: data/history/levels.json (scripts/levels.mjs), the
   split-adjusted price of every NSE stock.
   A sector's change over a period is the plain average of what its stocks did over that period: the same amount
   in each at the start, left alone since. Stocks listed later than the start are left out of that period. */
(() => {
  'use strict';
  const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
  const APART = /^(Exchange Traded Funds|Global Deposit(o|a)ry Receipts)$/, LOOSE = 'Unclassified', MAX = 8;
  const mean = (a) => { const v = a.filter(isNum); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; };
  const median = (a) => { const v = a.filter(isNum).sort((x, y) => x - y); const n = v.length; return n ? (v[(n - 1) >> 1] + v[n >> 1]) / 2 : null; };
  const back = (iso, months) => { const [y, m, d] = iso.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1 - months, 1)); const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate(); t.setUTCDate(Math.min(d, last)); return t.toISOString().slice(0, 10); };
  const PERIODS = [['1 week', (e) => new Date(Date.parse(e) - 7 * 864e5).toISOString().slice(0, 10)], ['1 month', (e) => back(e, 1)], ['3 months', (e) => back(e, 3)], ['6 months', (e) => back(e, 6)], ['This year', (e) => window.MPDays.yearStart(e)], ['1 year', (e) => back(e, 12)], ['3 years', (e) => back(e, 36)], ['5 years', (e) => back(e, 60)], ['10 years', (e) => back(e, 120)]];

  /** levels.json + the prices on screen -> everything the page needs, or null when there is no history */
  function build(L, eq, sec) {
    if (!L?.d?.length) return null;
    const today = String(eq.asOf || '').slice(0, 10); const newer = /^\d{4}-\d{2}-\d{2}$/.test(today) && today > L.d[L.d.length - 1];
    const d = newer ? [...L.d, today] : L.d; const val = new Map();
    for (const r of eq.rows) {
      const x = L.s[r.s]; if (!x) continue; const v = new Array(x.i).fill(null).concat(x.v);
      if (newer) v.push(v[v.length - 1] * (1 + (isNum(r.pct) ? r.pct : 0) / 100));
      val.set(r.s, v);
    }
    const shares = eq.rows.filter((r) => !APART.test(r.sec));
    const H = { d, t: d.map((x) => Date.parse(x)), val, jumps: L.jumps || {}, rows: eq.rows.filter((r) => r.sec === sec).sort((a, b) => (b.mc || 0) - (a.mc || 0)), market: shares, sec };
    H.at = (day) => { let lo = 0, hi = d.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (d[m] <= day) { k = m; lo = m + 1; } else hi = m - 1; } return k; };
    H.stock = (s, a, b = d.length - 1) => { const v = val.get(s); return v && a >= 0 && v[a] > 0 && v[b] > 0 ? (v[b] / v[a] - 1) * 100 : null; };
    H.group = (rows, a, b) => mean(rows.map((r) => H.stock(r.s, a, b)));
    H.line = (rows, a) => { const on = rows.map((r) => val.get(r.s)).filter((v) => v && v[a] > 0); return on.length ? d.slice(a).map((_, i) => mean(on.map((v) => v[a + i] / v[a])) * 100 - 100) : null; };
    const names = [...new Set(shares.map((r) => r.sec))].filter((x) => x !== LOOSE);
    H.rank = (a, b) => { if (!names.includes(sec)) return null; const l = names.map((n) => [n, H.group(shares.filter((r) => r.sec === n), a, b)]).filter((x) => isNum(x[1])).sort((x, y) => y[1] - x[1]); const i = l.findIndex((x) => x[0] === sec); return i < 0 || l.length < 3 ? null : { i: i + 1, n: l.length }; };
    H.extremes = (a, b) => { const l = H.rows.map((r) => ({ s: r.s, x: H.stock(r.s, a, b) })).filter((x) => isNum(x.x)).sort((x, y) => y.x - x.x); return l.length > 1 ? { best: l[0], worst: l[l.length - 1] } : null; };
    /** one stock that moves the NSE average by more than 15 points on its own */
    H.outlier = (a, b) => { const l = shares.map((r) => ({ s: r.s, x: H.stock(r.s, a, b) })).filter((x) => isNum(x.x)).sort((x, y) => y.x - x.x); if (l.length < 10) return null; const all = mean(l.map((x) => x.x)), rest = mean(l.slice(1).map((x) => x.x)); return all - rest > 15 ? { ...l[0], rest } : null; };
    const end = d[d.length - 1];
    H.periods = PERIODS.map(([k, f]) => { const from = f(end), a = from ? H.at(from) : -1; return a < 0 ? null : { k, a, x: H.group(H.rows, a), m: H.group(shares, a), odd: H.outlier(a), n: H.rows.filter((r) => isNum(H.stock(r.s, a))).length, rank: H.rank(a), ...H.extremes(a) }; }).filter((p) => p && isNum(p.x));
    H.years = []; const y1 = +end.slice(0, 4);
    for (let y = y1; y >= +d[0].slice(0, 4); y--) {
      const a = Math.max(0, H.at(`${y - 1}-12-31`)), b = H.at(`${y}-12-31`), part = y === y1 && y >= +window.MPDays.today().slice(0, 4);
      const x = H.group(H.rows, a, b); if (isNum(x) && b > a) H.years.push({ y, part, x, m: H.group(shares, a, b), odd: H.outlier(a, b), ...H.extremes(a, b) });
    }
    return H;
  }

  /** yearly rate of daily moves over the last 12 months, for one equal-weighted group */
  function volatility(H, rows) {
    const a = H.at(back(H.d[H.d.length - 1], 12)); if (a < 0) return null; const m = [];
    for (let i = a + 1; i < H.d.length; i++) m.push(mean(rows.map((r) => H.stock(r.s, i - 1, i))));
    const v = m.filter(isNum); if (v.length < 100) return null; const u = mean(v); return Math.sqrt(v.reduce((x, y) => x + (y - u) ** 2, 0) / (v.length - 1) * 252);
  }

  // ---------- words ----------
  function summary(M, H, U) {
    const { nf, day, name } = U; const R = H.rows; const one = R.length === 1; const p1 = U.pct1; const abs = (x) => `${nf(Math.abs(x), 1)}%`;
    const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`); const out = [];
    const v = R.filter((r) => isNum(r.pct)).sort((a, b) => b.pct - a.pct); const up = v.filter((r) => r.pct > 0).length, down = v.filter((r) => r.pct < 0).length;
    const mk = mean(H.market.map((r) => r.pct)); const per = Object.fromEntries((H.periods || []).map((p) => [p.k, p]));
    if (v.length) {
      let s = one ? `${name(R[0].s)} is the only stock in this sector. It is ${v[0].pct ? `${v[0].pct > 0 ? 'up' : 'down'} ${abs(v[0].pct)}` : 'unchanged'}` : `The average stock is ${Math.abs(M.pct) < 0.05 ? 'little changed' : `${M.pct > 0 ? 'up' : 'down'} ${abs(M.pct)}`}`;
      s += ` on the day${isNum(mk) ? `, against ${p1(mk)} for the average NSE stock` : ''}.`;
      if (!one) s += ` ${up} of ${v.length} are rising and ${down} falling.${v[0].pct > 0 ? ` ${name(v[0].s)} leads with ${p1(v[0].pct)}` : ''}${v[0].pct > 0 && v[v.length - 1].pct < 0 ? `, and ${name(v[v.length - 1].s)} is weakest at ${p1(v[v.length - 1].pct)}` : ''}${v[0].pct > 0 ? '.' : ''}`;
      out.push(['Today', s]);
    }
    const y = per['1 year'], ytd = per['This year'], five = per['5 years'];
    if (y) {
      const gap = y.x - y.m; let s = `${one ? 'The share has' : 'The sector has'} ${y.x >= 0 ? 'gained' : 'lost'} ${abs(y.x)} in 12 months. The average NSE stock ${y.m >= 0 ? 'gained' : 'lost'} ${abs(y.m)}, so it is ${Math.abs(gap) < 0.5 ? 'level with' : `${nf(Math.abs(gap), 1)} points ${gap > 0 ? 'ahead of' : 'behind'}`} the market${y.rank ? `, and ranks ${y.rank.i} of ${y.rank.n} sectors` : ''}.`;
      if (y.best) s += ` ${name(y.best.s)} did best (${p1(y.best.x)}) and ${name(y.worst.s)} worst (${p1(y.worst.x)}).`;
      if (ytd) s += ` Since the start of the year the change is ${p1(ytd.x)}.`; if (five) s += ` Over five years it is ${p1(five.x)}, against ${p1(five.m)} for the NSE.`;
      out.push(['Past year', s]);
      const a = y.a; const l = H.line(R, a); let hi = 0; l.forEach((x, i) => { if (x > l[hi]) hi = i; }); const fall = ((l[l.length - 1] + 100) / (l[hi] + 100) - 1) * 100;
      const vol = volatility(H, R), mv = volatility(H, H.market); s = fall > -0.5 ? 'It is at or close to its highest point of the past 12 months.' : `It stands ${abs(fall)} below its 12-month high of ${day(H.d[a + hi])}.`;
      if (isNum(vol) && isNum(mv)) s += ` Daily moves add up to a volatility of ${nf(vol, 1)}% a year, against ${nf(mv, 1)}% for the whole NSE${one ? '; a single share always swings more than an average of many' : ''}.`;
      out.push(['Risk', s]);
    }
    const mc = R.reduce((q, r) => q + (r.mc || 0), 0), all = H.market.reduce((q, r) => q + (r.mc || 0), 0);
    if (mc && APART.test(M.id)) out.push(['Size', `Worth ${U.big(mc, 'KES ')}. That is the value of the whole company or fund, not only the part traded in Nairobi, so it is left out of the NSE totals and averages here.`]);
    else if (mc) {
      const top = R.filter((r) => r.mc).slice(0, 3); let s = `Together worth ${U.big(mc, 'KES ')}, or ${nf(mc / all * 100, 1)}% of the NSE.`; if (one) s = `Worth ${U.big(mc, 'KES ')}, or ${nf(mc / all * 100, 1)}% of the NSE.`;
      if (!one && top.length > 1) s += ` ${R.length > 3 ? `The largest are ${list(top.map((r) => `${name(r.s)} (${nf(r.mc / mc * 100, 0)}% of the sector)`))}.` : `${name(top[0].s)} makes up ${nf(top[0].mc / mc * 100, 0)}% of it.`}`;
      out.push(['Size', s]);
    }
    const pe = median(R.map((r) => (r.pe > 0 ? r.pe : null))), me = median(H.market.map((r) => (r.pe > 0 ? r.pe : null))), dy = median(R.map((r) => r.dy)), md = median(H.market.map((r) => r.dy));
    if (isNum(pe) || isNum(dy)) {
      const s = []; const loss = R.filter((r) => isNum(r.pe) && r.pe <= 0).length;
      if (isNum(pe)) s.push(`${one ? 'The' : 'The middle'} P/E ratio is ${nf(pe, 1)}, against ${nf(me, 1)} for the middle NSE stock${loss ? ` (${loss} loss-making left out)` : ''}.`);
      if (isNum(dy)) s.push(`${one ? 'The' : 'The middle'} dividend yield is ${nf(dy, 1)}%, against ${nf(md, 1)}%.`);
      out.push(['Valuation', s.join(' ')]);
    }
    return out;
  }

  // ---------- tables ----------
  const cell = (x, U, extra = '') => `<td class="${isNum(x) ? U.cls(x) : 'muted'}${extra}" data-sort="${isNum(x) ? x : ''}">${isNum(x) ? U.pct1(x) : '—'}</td>`;
  const who = (r, U, col = '') => `<td class="l sc-name" data-sort="${U.esc(r.s)}"><span class="symcell">${col}${U.logo(r.s, 22)}<span><b>${U.esc(r.s)}</b><small class="muted">${U.esc(U.name(r.s))}</small></span></span></td>`;
  const price = (r, U) => `${/^(TRFC|ALP)$/.test(r.s) ? '<small class="muted">USD </small>' : ''}${U.nf(r.p, 2)}`; // two REITs trade in dollars
  function returnsTable(M, H, U) {
    const P = H.periods.filter((p) => ['1 week', '1 month', '3 months', 'This year', '1 year', '3 years', '5 years'].includes(p.k));
    const foot = (label, rows, d0) => `<tr><td class="l sc-name">${label}</td><td></td>${cell(d0, U)}${P.map((p) => cell(H.group(rows, p.a), U)).join('')}</tr>`;
    return `<div class="table-wrap"><table class="data sc-table" data-tkey="sc-ret-${U.esc(M.id)}" data-tx-limit="40"><thead><tr><th class="l">Stock</th><th>Price (KES)</th><th>Today</th>${P.map((p) => `<th${p.k === '1 year' ? ' data-tx-default="desc"' : ''}>${p.k}</th>`).join('')}</tr></thead><tbody>${H.rows.map((r) => `<tr data-ov="stock:${U.esc(r.s)}" tabindex="0">${who(r, U)}<td>${price(r, U)}</td>${cell(r.pct, U)}${P.map((p) => cell(H.stock(r.s, p.a), U)).join('')}</tr>`).join('')}</tbody><tfoot>${H.rows.length > 1 ? foot('Sector average', H.rows, M.pct) : ''}${foot('NSE average', H.market, mean(H.market.map((r) => r.pct)))}</tfoot></table></div>`;
  }
  function sizeTable(M, H, U) {
    const mc = H.rows.reduce((q, r) => q + (r.mc || 0), 0); const yr = H.periods.find((p) => p.k === '1 year'); const num = (x, d, suf = '') => `<td data-sort="${isNum(x) ? x : ''}">${isNum(x) ? `${U.nf(x, d)}${suf}` : '—'}</td>`;
    const range = (s) => { const v = yr && H.val.get(s)?.slice(yr.a).filter(isNum); if (!v?.length) return '<td data-sort="">—</td>'; const lo = Math.min(...v), hi = Math.max(...v), z = v[v.length - 1]; const x = hi > lo ? (z - lo) / (hi - lo) * 100 : 50; return `<td data-sort="${x}"><span class="sc-rng"><span>${U.nf(lo, 2)}</span><span class="ov-pos" role="img" aria-label="${U.nf(x, 0)}% of the way from the low to the high"><i style="left:${x.toFixed(0)}%"></i></span><span>${U.nf(hi, 2)}</span></span></td>`; };
    if (!H.rows.some((r) => r.mc || isNum(r.pe))) return '';
    return `<div class="table-wrap"><table class="data sc-table" data-tkey="sc-size-${U.esc(M.id)}" data-tx-limit="40"><thead><tr><th class="l">Stock</th><th data-tx-default="desc">Market value</th><th>Share of sector</th><th>P/E</th><th>Price to book</th><th>Dividend yield</th><th>12-month low to high</th></tr></thead><tbody>${H.rows.map((r) => `<tr data-ov="stock:${U.esc(r.s)}" tabindex="0">${who(r, U)}<td data-sort="${r.mc || ''}">${r.mc ? U.big(r.mc) : '—'}</td>${num(r.mc && mc ? r.mc / mc * 100 : null, 1, '%')}${num(r.pe, 1)}${num(r.pb, 2)}${num(r.dy, 1, '%')}${range(r.s)}</tr>`).join('')}</tbody></table></div>`;
  }
  const stockCell = (x, U) => `<td class="l">${x ? `<b>${U.esc(x.s)}</b> <span class="${U.cls(x.x)}">${U.pct1(x.x)}</span>` : '—'}</td>`;
  function periodTable(M, H, U, list, first, small) {
    const many = !small && H.rows.length > 1, rank = many && list.some((p) => p.rank);
    return `<table class="data no-tx"><thead><tr><th class="l">${first}</th><th>${H.rows.length > 1 ? 'Sector' : U.esc(H.rows[0].s)}</th><th>NSE average</th><th>Difference</th>${rank ? '<th>Rank</th>' : ''}${many ? '<th class="l">Best stock</th><th class="l">Weakest stock</th>' : ''}</tr></thead><tbody>${list.map((p) => `<tr><td class="l">${p.k || `${p.y}${p.part ? '<small class="muted"> so far</small>' : ''}`}</td>${cell(p.x, U)}${cell(p.m, U)}<td class="${U.cls(p.x - p.m)}">${isNum(p.m) ? `${p.x - p.m > 0 ? '+' : ''}${U.nf(p.x - p.m, 1)} pts` : '—'}</td>${rank ? `<td>${p.rank ? `${p.rank.i} of ${p.rank.n}` : '—'}</td>` : ''}${many ? stockCell(p.best, U) + stockCell(p.worst, U) : ''}</tr>`).join('')}</tbody></table>`;
  }
  const oddNote = (list, U) => { const o = list.filter((p) => p.odd); return o.length ? `<p class="ov-note">One stock lifts the NSE average a lot in some of these: ${o.map((p) => `${p.k || p.y}, ${U.esc(p.odd.s)} ${U.pct1(p.odd.x)} (NSE average without it ${U.pct1(p.odd.rest)})`).join('; ')}.</p>` : ''; };
  function yearBars(H, U) {
    const Y = [...H.years].reverse(); if (Y.length < 3) return ''; const all = Y.flatMap((y) => [y.x, y.m]).filter(isNum); const top = Y.map((y) => Math.max(y.x, y.m ?? 0)).sort((a, b) => b - a); const cutOff = top[0] > 2.5 * Math.max(20, top[1]); // one extreme year would flatten all the others: cut its bar and print the value
    const hi = Math.max(5, cutOff ? top[1] * 1.25 : top[0]), lo = Math.min(0, ...all); const W = 760, T = 16, Ht = 230, B = 22; const ys = (v) => T + (hi - v) / (hi - lo) * (Ht - T - B); const step = W / Y.length, w = Math.min(18, step * 0.32);
    const bar = (v0, x, c, v = Math.min(v0, hi)) => (isNum(v0) ? (v0 > hi ? `<text class="sc-cut" x="${Math.max(48, x - 4).toFixed(1)}" text-anchor="end" y="${T + 8}">${U.pct1(v0)}</text>` : '') + `<rect x="${x.toFixed(1)}" y="${Math.min(ys(v), ys(0)).toFixed(1)}" width="${w.toFixed(1)}" height="${Math.max(1, Math.abs(ys(v) - ys(0))).toFixed(1)}" rx="1.5" fill="var(${c})"/>` : '');
    return `<div class="sc-years"><div class="hlegend"><span class="hleg"><i class="dot" style="background:var(--c1)"></i>${H.rows.length > 1 ? 'Sector' : U.esc(H.rows[0].s)}</span><span class="hleg"><i class="dot" style="background:var(--c-rest)"></i>NSE average</span></div><svg viewBox="0 0 ${W} ${Ht}" role="img" aria-label="Change by year, sector and NSE average. The table below has the numbers."><line class="zero" x1="0" x2="${W}" y1="${ys(0)}" y2="${ys(0)}"/>${Y.map((y, i) => { const c = step * (i + 0.5); return `<g><title>${y.y}: ${U.pct1(y.x)}, NSE ${U.pct1(y.m)}</title><rect x="${(c - step / 2).toFixed(1)}" y="0" width="${step.toFixed(1)}" height="${Ht}" fill="transparent"/>${bar(y.x, c - w - 1, '--c1')}${bar(y.m, c + 1, '--c-rest')}<text x="${c.toFixed(1)}" y="${Ht - 5}" text-anchor="middle">${Y.length > 12 ? `’${String(y.y).slice(2)}` : y.y}</text></g>`; }).join('')}</svg></div>`;
  }

  // ---------- chart: percent change since the start of the period ----------
  function lines(M, H, V) {
    const a = V.a; const out = [];
    if (V.mode === 'stocks') V.pick.forEach((s, i) => { const v = H.val.get(s); if (s && v?.[a] > 0) out.push({ k: s, c: `--c${i + 1}`, v: v.slice(a).map((x) => (x / v[a] - 1) * 100) }); });
    else { const l = H.line(H.rows, a); if (l) out.push({ k: H.rows.length > 1 ? M.title : H.rows[0].s, c: '--c1', v: l }); }
    const m = H.line(H.market, a); if (m) out.push({ k: 'NSE average', c: '--c-rest', v: m, dash: V.mode === 'stocks' });
    return out;
  }
  function draw(box, M, H, V, U, tall) {
    const L = lines(M, H, V), t = H.t.slice(V.a), days = H.d.slice(V.a); if (days.length < 2 || !L.length) { box.innerHTML = '<p class="ov-none">Not enough past values in this period for a chart.</p>'; return; }
    const W = Math.max(280, Math.round(box.clientWidth || 380)), Ht = tall ? Math.max(280, Math.min(420, Math.round(W * 0.42))) : 200, T = 12, B = 24, R = 10;
    const all = L.flatMap((l) => l.v); let lo = Math.min(0, ...all), hi = Math.max(0, ...all); const pad = (hi - lo) * 0.07 || 1; lo -= pad; hi += pad;
    const { out, dec } = U.ticks(lo, hi, tall ? 6 : 4); const Lm = Math.max(...out.map((v) => U.nf(v, dec).length + 1)) * 6.3 + 12;
    const xs = (x) => Lm + (x - t[0]) / (t[t.length - 1] - t[0] || 1) * (W - Lm - R), ys = (v) => T + (hi - v) / (hi - lo) * (Ht - T - B); const n = W > 560 ? 5 : 3; const span = (t[t.length - 1] - t[0]) / 864e5;
    const lab = (x) => { const [y, m, d] = new Date(x).toISOString().slice(0, 10).split('-'); const mo = U.MON[m - 1]; return span > 1500 ? y : span > 200 ? `${mo} ${y}` : `${+d} ${mo}`; };
    box.innerHTML = `<svg class="chart hist-svg ov-svg" viewBox="0 0 ${W} ${Ht}" width="${W}" height="${Ht}" role="img" tabindex="0" aria-label="Change since ${U.esc(U.day(days[0]))}: ${L.map((l) => `${U.esc(l.k)} ${U.pct1(l.v[l.v.length - 1])}`).join(', ')}. Arrow keys read single days.">${out.map((v) => `<line class="${Math.abs(v) < 1e-9 ? 'zero' : 'grid'}" x1="${Lm}" x2="${W - R}" y1="${ys(v).toFixed(1)}" y2="${ys(v).toFixed(1)}"/><text x="${Lm - 6}" y="${(ys(v) + 3.5).toFixed(1)}" text-anchor="end">${U.nf(v, dec)}%</text>`).join('')}${[...L].reverse().map((l) => `<path class="hl" d="${l.v.map((v, i) => `${i ? 'L' : 'M'}${xs(t[i]).toFixed(1)},${ys(v).toFixed(1)}`).join('')}" stroke="var(${l.c})"${l.dash ? ' stroke-dasharray="5 4"' : ''}/>`).join('')}${Array.from({ length: n }, (_, i) => t[0] + (t[t.length - 1] - t[0]) * i / (n - 1)).map((x, i) => `<text x="${xs(x).toFixed(1)}" y="${Ht - 6}" text-anchor="${i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}">${lab(x)}</text>`).join('')}<line class="hx-line" y1="${T}" y2="${Ht - B}" style="display:none"/></svg><div class="htip ov-tip" hidden></div>`;
    const svg = box.firstElementChild, tip = box.lastElementChild, ln = svg.querySelector('.hx-line'); let cur = -1;
    const show = (i) => {
      cur = Math.max(0, Math.min(days.length - 1, i)); const x = xs(t[cur]); ln.style.display = ''; ln.setAttribute('x1', x); ln.setAttribute('x2', x);
      tip.innerHTML = `<div class="htip-date">${U.esc(U.day(days[cur]))}</div>${[...L].sort((p, q) => q.v[cur] - p.v[cur]).map((l) => `<div class="sc-tip"><i class="dot" style="background:var(${l.c})"></i><span>${U.esc(l.k)}</span><b>${U.pct1(l.v[cur])}</b></div>`).join('')}`;
      tip.hidden = false; const k = box.clientWidth / W, w = tip.offsetWidth; let left = x * k + 12; if (left + w > box.clientWidth) left = x * k - w - 12; tip.style.transform = `translate(${Math.max(0, left).toFixed(0)}px, 6px)`;
    };
    const hide = () => { cur = -1; ln.style.display = 'none'; tip.hidden = true; };
    const near = (e) => { const r = svg.getBoundingClientRect(); const x = t[0] + ((e.clientX - r.left) / r.width * W - Lm) / (W - Lm - R) * (t[t.length - 1] - t[0]); let lo2 = 0, hi2 = t.length - 1; while (lo2 < hi2) { const m = (lo2 + hi2) >> 1; if (t[m] < x) lo2 = m + 1; else hi2 = m; } show(lo2 && x - t[lo2 - 1] < t[lo2] - x ? lo2 - 1 : lo2); };
    svg.addEventListener('pointermove', near); svg.addEventListener('pointerdown', near); svg.addEventListener('pointerleave', hide); svg.addEventListener('blur', hide);
    svg.addEventListener('keydown', (e) => { const g = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (g) { e.preventDefault(); show(cur < 0 ? days.length - 1 : cur + g); } });
  }

  const RANGES = [['1M', 1], ['6M', 6], ['1Y', 12], ['5Y', 60], ['All', 0]];
  /** the view state kept between redraws: range, mode and the stocks picked for the comparison */
  function view(H, V = {}) {
    const end = H.d[H.d.length - 1]; const start = (m) => (m ? H.at(back(end, m)) : 0); const has = (a) => a >= 0 && H.rows.some((r) => H.val.get(r.s)?.[a] > 0);
    let first = 0; while (first < H.d.length && !has(first)) first++;
    const ranges = RANGES.filter(([, m]) => !m || has(start(m))).map(([k]) => k); const range = ranges.includes(V.range) ? V.range : ranges.includes('1Y') ? '1Y' : ranges[ranges.length - 1];
    const a = range === 'All' ? first : start(Object.fromEntries(RANGES)[range]);
    const pick = (V.pick || H.rows.filter((r) => H.val.has(r.s)).slice(0, 5).map((r) => r.s)).slice(); return { range, ranges, a, mode: H.rows.length > 1 && V.mode === 'stocks' ? 'stocks' : 'sector', pick };
  }
  /** a colour stays with its stock while others come and go */
  function toggle(V, s) { const i = V.pick.indexOf(s); if (i >= 0) V.pick[i] = null; else { const f = V.pick.indexOf(null); if (f >= 0) V.pick[f] = s; else if (V.pick.length < MAX) V.pick.push(s); } }

  function body(M, H, V, U, full) {
    const seg = `<div class="seg ov-seg" role="group" aria-label="Period">${V.ranges.map((r) => `<button type="button" data-ov-range="${r}" class="${r === V.range ? 'on' : ''}" aria-pressed="${r === V.range}">${r}</button>`).join('')}</div>`;
    const modes = full && H.rows.length > 1 ? `<div class="seg ov-seg" role="group" aria-label="What to compare">${[['sector', 'Sector and NSE'], ['stocks', 'Stock by stock']].map(([k, t]) => `<button type="button" data-sc-mode="${k}" class="${k === V.mode ? 'on' : ''}" aria-pressed="${k === V.mode}">${t}</button>`).join('')}</div>` : '';
    const L = lines(M, H, V); const used = V.pick.filter(Boolean).length; const late = H.rows.filter((r) => !(H.val.get(r.s)?.[V.a] > 0)).map((r) => r.s);
    const legend = V.mode === 'stocks'
      ? `<div class="sc-legend">${H.rows.filter((r) => H.val.has(r.s)).map((r) => { const i = V.pick.indexOf(r.s), x = H.stock(r.s, V.a); return `<button type="button" data-sc-pick="${U.esc(r.s)}" aria-pressed="${i >= 0}"${i < 0 && used >= MAX || !isNum(x) ? ' disabled' : ''}><i class="dot"${i >= 0 ? ` style="background:var(--c${i + 1})"` : ''}></i>${U.esc(r.s)} <span class="${U.cls(x)}">${isNum(x) ? U.pct1(x) : 'listed later'}</span></button>`; }).join('')}<span class="sc-key"><i class="dash"></i>NSE average <span class="${U.cls(H.group(H.market, V.a))}">${U.pct1(H.group(H.market, V.a))}</span></span></div>${H.rows.length > MAX ? `<p class="ov-note">Tap a stock to show or hide it, up to ${MAX} at a time.</p>` : ''}`
      : `<div class="sc-legend">${L.map((l) => `<span class="sc-key"><i class="dot" style="background:var(${l.c})"></i>${U.esc(l.k)} <span class="${U.cls(l.v[l.v.length - 1])}">${U.pct1(l.v[l.v.length - 1])}</span></span>`).join('')}</div>`;
    const chart = `<div class="ov-ctl">${seg}${modes}</div>${legend}<div class="ov-chart"></div>${late.length && V.mode !== 'stocks' ? `<p class="ov-note">Listed later, so not in this period: ${late.map(U.esc).join(', ')}.</p>` : ''}`;
    const words = summary(M, H, U); const say = (w) => `<div class="sc-words">${w.map(([k, t]) => `<div><h4>${k}</h4><p>${U.esc(t)}</p></div>`).join('')}</div>`;
    const top = `<div class="ov-now">${U.priceHtml(M)}</div>`;
    if (!full) {
      const y = H.periods.find((p) => p.k === '1 year');
      return `<div class="ov-scroll">${top}${say(words.slice(0, 2))}${chart}<h3>By period</h3>${periodTable(M, H, U, H.periods.filter((p) => ['1 week', '1 month', 'This year', '1 year', '5 years'].includes(p.k)), 'Period', true)}<h3>Stocks in this sector</h3><table class="data no-tx sc-mini"><thead><tr><th class="l">Stock</th><th>Price</th><th>Today</th><th>1 year</th></tr></thead><tbody>${[...H.rows].sort((a, b) => (b.pct ?? -99) - (a.pct ?? -99)).map((r) => `<tr data-ov="stock:${U.esc(r.s)}" tabindex="0">${who(r, U)}<td>${price(r, U)}</td>${cell(r.pct, U)}${cell(y ? H.stock(r.s, y.a) : null, U)}</tr>`).join('')}</tbody></table></div>`;
    }
    const end = H.d[H.d.length - 1], cut = back(end, 60); const jumps = H.rows.flatMap((r) => (H.jumps[r.s] || []).filter((j) => j[0] > cut).map((j) => `${r.s} ${U.pct1(j[1])} on ${U.day(j[0])}`));
    const size = sizeTable(M, H, U), figs = window.MPMetrics?.figuresAsOf(U.figureDates?.(), ['mc', 'pe', 'pb', 'dy'], U.day);
    return `<div class="ov-scroll sc-full">${top}${say(words)}<section>${chart}</section>
      <section><h3>How the stocks compare</h3>${returnsTable(M, H, U)}${jumps.length ? `<p class="ov-note">Very large one-day moves in the last five years, often after a suspension or a change in the share count, weigh on these averages: ${U.esc(jumps.join('; '))}.</p>` : ''}</section>
      ${size ? `<section><h3>Size and valuation</h3>${size}${figs ? `<p class="ov-note">${U.esc(figs)}</p>` : ''}</section>` : ''}
      <section><h3>Performance by period</h3><div class="table-wrap">${periodTable(M, H, U, H.periods, 'Period')}</div>${oddNote(H.periods, U)}</section>
      ${H.years.length > 1 ? `<section><h3>Performance by year</h3>${yearBars(H, U)}<div class="table-wrap">${periodTable(M, H, U, H.years, 'Year')}</div>${oddNote(H.years, U)}</section>` : ''}
      <p class="ov-note">Averages count every stock equally: the same amount in each at the start of the period, held to its end. Splits and bonus issues are allowed for; dividends are not included. Only stocks still listed are covered.</p></div>`;
  }
  window.MPSectors = { build, view, toggle, body, draw };
})();
