/* The page parts of extras-core.js: "Since you last looked" on the front page, the bond ladder under Fixed income,
   shares around their results and dividends under Risk, and the picture to share. What is chosen stays on this device. */
window.MPExtra = (() => {
  'use strict';
  const X = window.MPExtras; const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const BASE = /^https:\/\//.test((window.MP_CONFIG || {}).dataBase || '') ? window.MP_CONFIG.dataBase.replace(/\/?$/, '/') : '';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
  const nf = (x, d = 2) => x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const signed = (x, d = 2) => { const v = +x.toFixed(d) || 0; return `${v > 0 ? '+' : ''}${nf(v, d)}%`; };
  const day = (s) => { const [y, m, d] = s.split('-').map(Number); return `${d} ${MON[m - 1]} ${y}`; };
  const today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10); // Nairobi
  const kept = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const keep = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window: lasts until the page closes */ } };
  const get = (path) => fetch(`${BASE}data/${path}`).then((r) => { if (!r.ok) throw new Error(`${path} ${r.status}`); return r.json(); });
  const once = {}; const file = (path) => (once[path] ||= get(path).catch((e) => { delete once[path]; throw e; }));

  // ---------- since you last looked ----------
  let shut = null;
  async function away(box, d, market, name) {
    if (!box || !market || !d.sections?.equities?.rows?.length) return;
    const book = X.visit(kept('mp-seen'), market, Date.now()); keep('mp-seen', book);
    const from = X.away(book); if (!from || shut === from) { box.innerHTML = ''; return; }
    let H, A; try { [H, A] = await Promise.all([window.MPRisk.metrics(d), file(`company-actions.json?v=${d.historyIndex?.last || ''}`)]); } catch (e) { console.warn('since you last looked', e); return; }
    if (shut === from) return;
    const list = X.news({ d, H, A, from, today: today(), watch: window.MPWatch?.symbols() || [], name }); if (!list.length) return;
    const line = (x) => { const ref = x.ref || (x.refs?.length === 1 ? x.refs[0] : ''); return x.to ? `<a href="#${x.to}" data-target="${x.to}">${esc(x.text)}</a>` : ref ? `<span data-ov="${esc(ref)}" tabindex="0">${esc(x.text)}</span>` : esc(x.text); };
    const html = `<section class="ex-away" aria-labelledby="exAwayT"><div class="ex-head"><h3 id="exAwayT">Since you last looked, ${day(from)}</h3><button type="button" class="pill-btn" data-ex-shut>Hide</button></div><ul>${list.map((x) => `<li>${line(x)}</li>`).join('')}</ul></section>`;
    if (box._html === html && box.firstChild) return; box._html = html; box.innerHTML = html;
    box.querySelector('[data-ex-shut]').addEventListener('click', () => { shut = from; keep('mp-seen', X.seen(kept('mp-seen') || book)); box.innerHTML = ''; });
  }

  // ---------- bond ladder ----------
  const L = { bonds: null, issue: '', face: '100000', list: [] };
  const holdings = () => (L.bonds ||= (kept('mp-ladder') || []).filter((r) => Array.isArray(r) && typeof r[0] === 'string' && isNum(r[1]) && r[1] > 0));
  const amount = (s) => { const t = String(s).replace(/[,\s]/g, ''); return /^\d+(\.\d+)?$/.test(t) ? +t : null; };
  const short = (x) => (x >= 1e9 ? `${+(x / 1e9).toFixed(1)}bn` : x >= 1e6 ? `${+(x / 1e6).toFixed(1)}m` : x >= 1e3 ? `${+(x / 1e3).toFixed(1)}k` : nf(x, 0));
  function bars(years, W) {
    const H = 250, l = 44, r = 6, t = 12, b = 26; const top = Math.max(...years.map((y) => y.coupon + y.back)); const step = (W - l - r) / years.length, w = Math.min(34, step * 0.66);
    const y = (v) => t + (1 - v / top) * (H - t - b); const every = Math.ceil(38 / step);
    return `<svg class="chart ex-plot" viewBox="0 0 ${W} ${H}" role="img" aria-label="Money coming back each year from ${years[0].y} to ${years[years.length - 1].y}">${[0, 0.5, 1].map((k) => `<line class="grid" x1="${l}" x2="${W - r}" y1="${y(top * k).toFixed(1)}" y2="${y(top * k).toFixed(1)}"/><text x="${l - 6}" y="${(y(top * k) + 4).toFixed(1)}" text-anchor="end">${short(top * k)}</text>`).join('')}${years.map((p, i) => {
      const x = l + step * i + (step - w) / 2; const h0 = y(0) - y(p.coupon), h1 = y(0) - y(p.back);
      return `<g><title>${p.y}: coupons KES ${nf(p.coupon, 0)}${p.back ? `, principal KES ${nf(p.back, 0)}` : ', no principal'}</title><rect class="hit" x="${(l + step * i).toFixed(1)}" y="${t}" width="${step.toFixed(1)}" height="${H - t - b}"/><rect class="ex-c" x="${x.toFixed(1)}" y="${y(p.coupon).toFixed(1)}" width="${w.toFixed(1)}" height="${h0.toFixed(1)}"/>${p.back ? `<rect class="ex-b" x="${x.toFixed(1)}" y="${(y(p.coupon) - h1 - 1).toFixed(1)}" width="${w.toFixed(1)}" height="${h1.toFixed(1)}"/>` : ''}${i % every ? '' : `<text x="${(x + w / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle">${p.y}</text>`}</g>`; }).join('')}</svg>`;
  }
  function ladderOut(W) {
    const own = holdings(); if (!own.length) return '<p class="muted">Add the bonds you hold, or are thinking of, to see when each shilling comes back. The list stays on this device.</p>';
    const R = X.ladder({ list: L.list, holdings: own, today: today() }); const by = new Map(L.list.map((b) => [b.issue, b]));
    const chips = `<div class="table-wrap"><table class="data no-tx ex-held"><thead><tr><th class="l" scope="col">Bond</th><th scope="col">Face value, KES</th><th class="hide-sm" scope="col">Coupon</th><th scope="col">Repaid by</th><th scope="col"><span class="sr">Remove</span></th></tr></thead><tbody>${own.map(([issue, face], i) => { const b = by.get(issue); const h = R?.held.find((x) => x.issue === issue && x.face === face); return `<tr><td class="l sym">${esc(issue)}</td><td>${nf(face, 0)}</td><td class="hide-sm">${b ? `${nf(b.coupon, 3)}%` : '—'}</td><td>${h ? day(h.maturity) : 'Repaid, or not on the list'}</td><td class="wl-x"><button type="button" class="wl-rm" data-ex-drop="${i}" aria-label="Remove ${esc(issue)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></td></tr>`; }).join('')}</tbody></table></div>`;
    if (!R) return chips;
    const next = R.months.filter((m) => m.coupon || m.back); const mName = (m) => `${MON[+m.slice(5) - 1]} ${m.slice(0, 4)}`;
    const gaps = R.gaps.length && R.gaps.length <= 8 ? ` Nothing is repaid in ${R.gaps.length === 1 ? R.gaps[0] : `${R.gaps.slice(0, -1).join(', ')} or ${R.gaps[R.gaps.length - 1]}`}, once repayments have begun.` : '';
    return `${chips}<div class="fx-big ex-big"><div><span>Face value held</span><b>KES ${short(R.face)}</b></div><div><span>Coupons in the next 12 months</span><b>KES ${short(R.next12)}</b></div><div><span>Average time to repayment</span><b>${nf(R.life, 1)} years</b></div></div>
      <div class="hlegend"><span class="hleg"><i class="dot" style="background:var(--c2)"></i>Principal repaid</span><span class="hleg"><i class="dot" style="background:var(--c1)"></i>Coupons, after tax</span></div>${bars(R.years, W)}
      <p class="muted small">Coupons are after withholding tax: 15%, 10% on bonds that ran ten years or longer from issue, and none on infrastructure bonds.${gaps}</p>
      <h3 class="ac-h3">The next twelve months</h3><div class="table-wrap"><table class="data no-tx ex-months"><thead><tr><th class="l" scope="col">Month</th><th class="l" scope="col">From</th><th scope="col">Coupons, KES</th><th scope="col">Principal, KES</th></tr></thead><tbody>${next.map((m) => `<tr><td class="l">${mName(m.m)}</td><td class="l ex-wrap">${m.issues.map(esc).join(', ')}</td><td>${nf(m.coupon, 0)}</td><td>${m.back ? nf(m.back, 0) : '—'}</td></tr>`).join('') || '<tr><td colspan="4" class="l muted">Nothing falls due.</td></tr>'}</tbody></table></div>`;
  }
  function ladder(F) {
    L.list = (F.list || []).filter((b) => b.maturity > today()); if (!L.list.length) return '';
    if (!L.list.some((b) => b.issue === L.issue)) L.issue = L.list[0].issue;
    return `<div class="chart-card" id="exLadder"><h2>Bond ladder</h2><form class="ex-form" novalidate><label class="fx-f"><span>Bond</span><select class="select" name="issue">${L.list.map((b) => `<option value="${esc(b.issue)}"${b.issue === L.issue ? ' selected' : ''}>${esc(b.issue)}, ${b.coupon}%, ${b.maturity.slice(0, 4)}</option>`).join('')}</select></label><label class="fx-f"><span>Face value, KES</span><input class="input" name="face" inputmode="numeric" autocomplete="off" value="${esc(L.face)}" aria-describedby="exFaceNo"></label><button type="submit" class="pill-btn main">Add</button><small class="fx-no" id="exFaceNo" role="status"></small></form><div data-ex-out></div></div>`;
  }
  function bindLadder(el) {
    const box = el.querySelector('#exLadder'); if (!box) return; const f = box.querySelector('form'), out = box.querySelector('[data-ex-out]'), no = box.querySelector('.fx-no');
    const paint = () => { out.innerHTML = ladderOut(Math.round(Math.max(300, Math.min(1100, out.clientWidth || 720)))); }; paint();
    f.addEventListener('input', () => { L.issue = f.elements.issue.value; L.face = f.elements.face.value; no.textContent = ''; f.elements.face.removeAttribute('aria-invalid'); });
    f.addEventListener('submit', (e) => {
      e.preventDefault(); const x = amount(f.elements.face.value); const bad = !(x > 0) ? 'Type an amount above zero, such as 100,000.' : x > 1e12 ? 'That is more than any bond issue. Check the zeros.' : holdings().length >= 40 ? 'The ladder holds up to 40 lines.' : '';
      no.textContent = bad; if (bad) { f.elements.face.setAttribute('aria-invalid', 'true'); return; }
      const was = holdings().find((r) => r[0] === f.elements.issue.value); if (was) was[1] += x; else L.bonds.push([f.elements.issue.value, x]); keep('mp-ladder', L.bonds); paint();
    });
    out.addEventListener('click', (e) => { const b = e.target.closest('[data-ex-drop]'); if (!b) return; L.bonds.splice(+b.dataset.exDrop, 1); keep('mp-ladder', L.bonds); paint(); (out.querySelector('[data-ex-drop]') || f.elements.issue).focus({ preventScroll: true }); });
  }

  // ---------- shares around their results and dividends ----------
  const S = { what: 'results', s: '' }; const SHOW = [['results', 'All results'], ['fy', 'Full-year results'], ['h1', 'Half-year results'], ['div', 'Dividends']];
  const fits = (k) => (S.what === 'results' ? k !== 'div' : k === S.what);
  function path(p, W, what) {
    const H = 270, l = 48, r = 12, t = 14, b = 42; let lo = Math.min(0, ...p), hi = Math.max(0, ...p); const pad = (hi - lo) * 0.12 || 0.2; lo -= pad; hi += pad;
    const x = (i) => l + i / (p.length - 1) * (W - l - r), y = (v) => t + (hi - v) / (hi - lo) * (H - t - b); const step = [0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 50].find((s) => (hi - lo) / s <= 5) || 100;
    const ticks = []; for (let k = Math.ceil(lo / step); k * step <= hi; k++) ticks.push(k * step);
    return `<svg class="chart ex-plot" viewBox="0 0 ${W} ${H}" role="img" aria-label="Average move against the NASI from ten trading days before to ten after; the figures are in the table below">${ticks.map((v) => `<line class="${Math.abs(v) < 1e-9 ? 'zero' : 'grid'}" x1="${l}" x2="${W - r}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text x="${l - 8}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${signed(v, step < 0.5 ? 2 : 1)}</text>`).join('')}<line class="ex-day" x1="${x(X.SIDE).toFixed(1)}" x2="${x(X.SIDE).toFixed(1)}" y1="${t}" y2="${H - b}"/><path class="hl" stroke="var(--c1)" d="${p.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('')}"/>${[-10, -5, 0, 5, 10].map((d) => `<text x="${x(d + X.SIDE).toFixed(1)}" y="${H - b + 18}" text-anchor="middle">${d > 0 ? `+${d}` : d}</text>`).join('')}<text x="${W - r}" y="${H - 6}" text-anchor="end">Trading days from the day ${what === 'div' ? 'after the books close' : 'the results came out'}</text></svg>`;
  }
  function study(el, d, tools) {
    file(`history/events.json?v=${d.historyIndex?.last || ''}`).then((E) => {
      const names = [...new Set(E.rows.map((r) => r.s))].sort(); if (!names.includes(S.s)) S.s = '';
      el.innerHTML = `<div class="chart-card" id="exStudy"><h2>Shares around results and dividends</h2><div class="controls"><div class="seg" role="group" aria-label="Event">${SHOW.map(([k, t]) => `<button type="button" data-ex-what="${k}" class="${k === S.what ? 'on' : ''}" aria-pressed="${k === S.what}">${t}</button>`).join('')}</div><select class="select" aria-label="Share"><option value="">All shares</option>${names.map((s) => `<option value="${esc(s)}"${s === S.s ? ' selected' : ''}>${esc(tools.coName(s) || s)}</option>`).join('')}</select></div><div data-ex-out aria-live="polite"></div></div>`;
      const out = el.querySelector('[data-ex-out]');
      const paint = () => {
        const rows = E.rows.filter((r) => fits(r.k) && (!S.s || r.s === S.s)); const R = X.study(rows); const W = Math.round(Math.max(300, Math.min(1100, out.clientWidth || 720)));
        if (!R) { out.innerHTML = '<div class="empty">None since 2022 with prices on both sides.</div>'; return; }
        const div = S.what === 'div'; const few = R.n < 10; const tone = (x) => (Math.abs(x) < 0.005 ? '' : x > 0 ? 'up' : 'down');
        const line = (t, k) => `<tr><th scope="row" class="l">${t}</th><td class="${tone(k.mean)}">${signed(k.mean)}</td><td class="${tone(k.median)}">${signed(k.median)}</td><td>${k.up} of ${R.n}</td><td class="hide-sm">${few || !isNum(k.t) ? 'Too few' : nf(k.t, 1)}</td></tr>`;
        out.innerHTML = `<p class="ac-say">${R.n} ${div ? 'dividend' : 'set'}${R.n === 1 ? '' : 's'}${div ? '' : ' of results'} since ${day(rows.reduce((a, r) => (r.d < a ? r.d : a), rows[0].d))}. The line is how far the share moved compared with the NASI, on average${div ? ', with the dividend added back' : ''}.</p>${path(R.path, W, S.what)}
        <div class="table-wrap"><table class="data no-tx sc-side"><thead><tr><th class="l" scope="col">Against the NASI</th><th scope="col">Average</th><th scope="col">Middle one</th><th scope="col">Rose more</th><th class="hide-sm" scope="col">t-statistic</th></tr></thead><tbody>${line('The nine days before', R.before)}${line('The day and the next', R.first)}${line('The nine days after', R.after)}</tbody></table></div>
        <p class="muted small">${few ? 'With so few cases, chance decides most of this. ' : 'A t-statistic beyond 2 or −2 is hard to put down to chance, though several companies report on the same days, so read it with some care. '}${div ? 'Day 0 is the first trading day after the books close, when a buyer no longer gets the dividend. The peak there means that a share has usually given up only part of the dividend by the end of that day, and the rest on the next. Dividends in foreign currency are left out.' : 'Day 0 is the day the results appeared on the NSE website, or the next trading day. The news may have been out earlier.'} Shares that seldom trade move late. Past averages do not say what the next one will do.</p>`;
      };
      paint();
      el.querySelector('.seg').addEventListener('click', (e) => { const b = e.target.closest('[data-ex-what]'); if (!b) return; S.what = b.dataset.exWhat; el.querySelectorAll('[data-ex-what]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); }); paint(); });
      el.querySelector('.select').addEventListener('change', (e) => { S.s = e.target.value; paint(); });
    }, (e) => { console.warn('results and dividends', e); el.innerHTML = ''; });
  }

  // ---------- the picture to share ----------
  const C = { bg: '#17171A', text: '#F3EDE2', muted: '#A89E8E', line: '#35343A', accent: '#FF6B1A', up: '#3FB68B', down: '#EE6A62' }; const W = 1080, H = 1350, M = 80;
  const tone = (x) => (!isNum(x) || Math.abs(x) < 0.005 ? C.muted : x > 0 ? C.up : C.down);
  async function canvas(kicker, when) {
    try { await Promise.all(['600 40px "Playfair Display"', '700 40px "Libre Baskerville"', '400 40px Roboto', '600 40px Roboto'].map((f) => document.fonts.load(f))); } catch { /* the system fonts will do */ }
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d'); g.fillStyle = C.bg; g.fillRect(0, 0, W, H); g.textBaseline = 'alphabetic';
    const put = (t, x, y, font, color = C.text, align = 'left', max = W - 2 * M) => { g.font = font; g.fillStyle = color; g.textAlign = align; let s = String(t); if (g.measureText(s).width > max) { while (s.length > 1 && g.measureText(`${s}…`).width > max) s = s.slice(0, -1); s = `${s.trimEnd()}…`; } g.fillText(s, x, y); return g.measureText(s).width; };
    const rule = (y) => { g.fillStyle = C.line; g.fillRect(M, y, W - 2 * M, 2); };
    [[0, 26], [14, 40], [28, 18]].forEach(([x, h]) => { g.fillStyle = C.accent; g.fillRect(M + x, 118 - h, 9, h); }); put('Market Pulse', M + 56, 116, '700 34px "Libre Baskerville", Georgia, serif'); put(when, W - M, 116, '400 30px Roboto, sans-serif', C.muted, 'right', 520); rule(156);
    put(kicker, M, 232, '400 34px Roboto, sans-serif', C.muted);
    rule(H - 128); put('Source: Nairobi Securities Exchange prices. Not investment advice.', M, H - 76, '400 26px Roboto, sans-serif', C.muted);
    return { cv, g, put, rule };
  }
  const arrow = (x) => (!isNum(x) ? '' : Math.abs(x) < 0.005 ? '' : x > 0 ? '▲ ' : '▼ ');
  /** The day: the NASI, the other indices, and the largest moves. */
  async function dayPicture(m, name) {
    const { cv, put, rule } = await canvas(m.open ? 'The Nairobi market so far today' : 'The Nairobi market at the close', m.when);
    let y = 360; if (isNum(m.index?.level)) { put(nf(m.index.level), M, y, '600 128px "Playfair Display", Georgia, serif'); put(`${arrow(m.index.pct)}${signed(m.index.pct || 0)}`, W - M, y, '600 58px Roboto, sans-serif', tone(m.index.pct), 'right'); }
    const rows = m.rows.filter((r) => isNum(r.pct)).sort((a, b) => b.pct - a.pct), n = (f) => rows.filter(f).length; put(`NASI, all shares. ${n((r) => r.pct > 0)} rose, ${n((r) => r.pct < 0)} fell, ${n((r) => r.pct === 0)} did not move.`, M, y + 74, '400 32px Roboto, sans-serif', C.muted); y += 114; const block = (title, list) => { put(title, M, y + 40, '700 34px "Libre Baskerville", Georgia, serif'); y += 66; for (const r of list) { rule(y); put(r.s, M, y + 52, '600 34px Roboto, sans-serif'); put(name(r.s) || '', M + 150, y + 52, '400 30px Roboto, sans-serif', C.muted, 'left', 420); put(nf(r.p), W - M - 190, y + 52, '400 34px Roboto, sans-serif', C.text, 'right'); put(signed(r.pct), W - M, y + 52, '600 34px Roboto, sans-serif', tone(r.pct), 'right'); y += 72; } y += 20; };
    const up = rows.filter((r) => r.pct > 0).slice(0, 4), down = rows.filter((r) => r.pct < 0).slice(-4).reverse(); if (up.length) block('Rose most', up); if (down.length) block('Fell most', down);
    return cv;
  }
  /** One share: its price and the last twelve months. rows: [{ d, c }] */
  async function sharePicture({ s, name, price, pct, when, rows }) {
    const { cv, g, put, rule } = await canvas(name || s, when); put(s, W - M, 232, '600 34px Roboto, sans-serif', C.text, 'right');
    put(`KES ${nf(price)}`, M, 372, '600 118px "Playfair Display", Georgia, serif', C.text, 'left', 640); if (isNum(pct)) put(`${arrow(pct)}${signed(pct)}`, W - M, 372, '600 54px Roboto, sans-serif', tone(pct), 'right');
    const v = rows.map((r) => r.c); if (v.length > 1) {
      const lo = Math.min(...v), hi = Math.max(...v), t = 480, b = 1010, span = hi - lo || 1; const x = (i) => M + i / (v.length - 1) * (W - 2 * M), y = (p) => t + (hi - p) / span * (b - t);
      g.beginPath(); v.forEach((p, i) => (i ? g.lineTo(x(i), y(p)) : g.moveTo(x(i), y(p)))); g.strokeStyle = C.accent; g.lineWidth = 5; g.lineJoin = 'round'; g.lineCap = 'round'; g.stroke();
      g.beginPath(); g.arc(x(v.length - 1), y(v[v.length - 1]), 9, 0, 7); g.fillStyle = C.accent; g.fill();
      put(day(rows[0].d), M, b + 56, '400 28px Roboto, sans-serif', C.muted); put(day(rows[rows.length - 1].d), W - M, b + 56, '400 28px Roboto, sans-serif', C.muted, 'right');
      rule(b + 88); put('Lowest and highest close', M, b + 142, '400 32px Roboto, sans-serif', C.muted); put(`${nf(lo)} to ${nf(hi)}`, W - M, b + 142, '600 32px Roboto, sans-serif', C.text, 'right');
    }
    return cv;
  }
  /** Phones offer their own share sheet; elsewhere the picture is downloaded. */
  async function send(cv, file_, title) {
    const blob = await new Promise((ok) => cv.toBlob(ok, 'image/png')); if (!blob) throw new Error('no picture'); const f = new File([blob], file_, { type: 'image/png' });
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f], title }); return 'shared'; } catch (e) { if (e.name === 'AbortError') return 'closed'; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file_; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); return 'saved';
  }
  const shareDay = async (m, name) => send(await dayPicture(m, name), X.fileName('', m.day), 'The Nairobi market');
  const shareStock = async (x) => send(await sharePicture(x), X.fileName(x.s, x.day), x.name || x.s);
  return { away, ladder, bindLadder, study, shareDay, shareStock };
})();
