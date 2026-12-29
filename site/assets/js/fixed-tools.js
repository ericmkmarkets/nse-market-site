/* Fixed income tools: the T-bill and bond calculator, and the coming auctions and coupon dates.
   The sums are in bond-core.js. app.js calls coming() and calculator() while it builds the section
   and bind() once the HTML is on the page. What was typed survives a data refresh. */
(() => {
  'use strict';
  const B = window.MPBond; const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
  const day = (s) => { const [y, m, d] = s.split('-').map(Number); return `${d} ${MON[m - 1]} ${y}`; };
  const nf = (x, d = 2) => x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const kes = (x) => `KES ${nf(x)}`; const pc = (x, d = 2) => (isNum(x) ? `${nf(x, d)}%` : '—');
  const today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10); // Nairobi
  const holiday = (k) => window.MPDays?.holiday(k) || null;
  const away = (d) => { const n = B.between(today(), d); return n <= 0 ? 'Today' : n === 1 ? 'Tomorrow' : `In ${n} days`; };

  // ---------- coming dates ----------
  const AHEAD = 90; let show = 'all'; let events = [];
  function gather(F) {
    const T = F.tbills?.latest || []; const out = [];
    if (T.length) {
      const date = T.map((t) => t.date).sort().pop();
      const issues = Object.fromEntries(T.filter((t) => t.date === date).map((t) => [t.tenor, parseInt(String(t.issue).replace(/\D/g, ''), 10)]).filter(([, n]) => n));
      if (Object.keys(issues).length) for (const a of B.billAuctions({ latest: { date, issues }, today: today(), holiday })) out.push({ kind: 'sale', date: a.sale, what: 'T-bill auction', issue: a.issues.map((i) => i.issue).join(', '), note: `Pay by ${day(a.pay)}` });
    }
    for (const a of F.auctions || []) {
      const d = a.saleEnd || a.auctionDate; if (a.status === 'result' || !d || d < today()) continue;
      out.push({ kind: 'sale', date: d, what: a.type === 'buyback' ? 'Bond buyback closes' : a.type === 'switch' ? 'Bond switch closes' : 'Bond sale closes', issue: (a.issues || []).join(', '), note: a.settlementDate ? `Settles ${day(a.settlementDate)}` : '' });
    }
    for (const p of B.payments(F.list || [], today(), AHEAD, holiday)) out.push({ kind: 'coupon', date: p.date, what: p.last ? 'Last coupon and repayment' : p.part ? `Coupon and ${p.part * 100}% of the principal` : 'Coupon', issue: p.issue, amount: p.per100 * 1000 * (1 - p.tax), note: [p.paid !== p.date ? `Paid ${day(p.paid)}` : '', p.part ? 'Up to KES 1 million is repaid in full' : ''].filter(Boolean).join('. ') });
    return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.kind < b.kind ? 1 : -1));
  }
  const comingTable = () => {
    const xs = events.filter((e) => show === 'all' || e.kind === show);
    return xs.length ? `<div class="table-wrap"><table class="data fx-table"><thead><tr><th class="l" data-tx-default="asc">Date</th><th class="l">What</th><th class="l hide-sm">Issue</th><th>After tax, per KES 100,000</th><th class="l hide-sm">Note</th></tr></thead><tbody>${xs.map((e) => `<tr><td class="l" data-sort="${e.date}">${day(e.date)}<span class="fx-away">${away(e.date)}</span></td><td class="l">${esc(e.what)}<b class="fx-iss">${esc(e.issue)}</b></td><td class="l sym hide-sm">${esc(e.issue)}</td><td data-sort="${e.amount ?? ''}">${isNum(e.amount) ? nf(e.amount, 0) : ''}</td><td class="l hide-sm muted">${esc(e.note)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Nothing of this kind in the next three months.</div>';
  };
  function coming(F, updated = '') {
    events = gather(F); if (!events.length) return '';
    return `<div class="chart-card" id="fxComing"><h2>Coming auctions and coupon dates</h2>${updated}<div class="controls"><div class="seg" role="group" aria-label="Kind of date">${[['all', 'All'], ['sale', 'Auctions'], ['coupon', 'Coupons']].map(([k, t]) => `<button type="button" data-fx-show="${k}" class="${k === show ? 'on' : ''}" aria-pressed="${k === show}">${t}</button>`).join('')}</div></div><div data-fx-body>${comingTable()}</div></div>`;
  }

  // ---------- calculator ----------
  const SMALL = 1e6; // KES: up to here an early-repaying bond is repaid in full on its first date
  // the inputs, as typed; null = follow the latest market figure
  const S = { mode: 'bill', face: '100000', tenor: '364', rate: null, issue: '', by: 'yield', quote: null, settle: null, inflation: null };
  let D = { tbills: [], list: [], quotes: {}, inflation: null };
  function load(F, inflation) {
    const quotes = {}; // newest known yield of each bond: trades first, then the last auction
    for (const a of F.auctions || []) for (const b of a.bonds || []) if (isNum(b.avgRate) && !quotes[b.issue]) quotes[b.issue] = { y: b.avgRate, on: a.settlementDate, how: 'auctioned' };
    for (const r of F.trades?.rows || []) if (!quotes[r.issue] || r.last >= quotes[r.issue].on) quotes[r.issue] = { y: r.ytm, on: r.last, how: 'traded' };
    D = { tbills: F.tbills?.latest || [], list: (F.list || []).filter((b) => b.maturity > today()), quotes, inflation: isNum(inflation) ? inflation : null };
    if (!D.list.some((b) => b.issue === S.issue)) S.issue = (D.list.find((b) => b.issue === 'FXD1/2020/015') || D.list.find((b) => quotes[b.issue]) || D.list[0])?.issue || '';
  }
  const num = (s) => { const x = parseFloat(String(s ?? '').replace(/[,\s%]/g, '')); return Number.isFinite(x) ? x : null; };
  const billRate = () => num(S.rate) ?? D.tbills.find((t) => String(t.tenor) === S.tenor)?.rate ?? null;
  const inflation = () => (S.inflation === null ? D.inflation : num(S.inflation));
  const theBond = () => D.list.find((b) => b.issue === S.issue);
  function defaultQuote() {
    const q = D.quotes[S.issue], b = theBond(); if (!q || !b) return null;
    return S.by === 'yield' ? q.y : B.bond({ coupon: b.coupon, maturity: b.maturity, settle: S.settle || today(), yield: q.y, parts: b.parts })?.price ?? null;
  }
  const quote = () => (S.quote === null ? defaultQuote() : num(S.quote));

  /** What is wrong with a box, or '' */
  function wrong(name) {
    const n = (v) => /^[\d,.\s]+%?$/.test(String(v).trim()) && num(v) !== null; const last = theBond()?.maturity;
    if (name === 'face') return num(S.face) > 0 ? '' : 'Type an amount above zero, such as 100,000.';
    if (name === 'rate') { const x = S.rate; return x === null ? (billRate() > 0 ? '' : 'Type the rate from the auction, such as 8.8.') : !n(x) || !(num(x) > 0) ? 'Type the rate as a number, such as 8.8.' : num(x) >= 100 ? 'A rate this high is not possible. Check the decimal point.' : ''; }
    if (name === 'inflation') return S.inflation === null || S.inflation === '' ? '' : !/^-?[\d.,\s]+%?$/.test(S.inflation.trim()) || num(S.inflation) === null ? 'Type inflation as a number, such as 4.5.' : Math.abs(num(S.inflation)) >= 100 ? 'Check the decimal point.' : '';
    if (name === 'quote') { const x = S.quote, y = S.by === 'yield'; return x === null ? (quote() > 0 ? '' : `Type the ${S.by}: no recent one is known for this bond.`) : !n(x) || !(num(x) > 0) ? `Type the ${S.by} as a number, such as ${y ? '13.5' : '98.25'}.` : y && num(x) >= 100 ? 'A yield this high is not possible. Check the decimal point.' : !y && num(x) > 1000 ? 'The price is per 100 of face value, such as 98.25.' : ''; }
    if (name === 'settle') { const d = S.settle || today(); return last && d >= last ? `This bond ends on ${day(last)}. Choose an earlier day.` : d < '2010-01-01' ? 'Choose a day after 2010.' : ''; }
    return '';
  }
  const boxes = () => (S.mode === 'bill' ? ['face', 'rate', 'inflation'] : ['face', 'quote', 'settle', 'inflation']);
  const field = (name, label, value, attrs = 'inputmode="decimal"') => `<label class="fx-f"><span>${label}</span><input class="input" name="${name}" value="${esc(value)}" autocomplete="off" aria-describedby="fx-${name}-no" ${attrs}><small class="fx-no" id="fx-${name}-no" role="status"></small></label>`;
  const seg = (name, now, opts, label) => `<div class="seg" role="group" aria-label="${label}">${opts.map(([k, t]) => `<button type="button" data-fx-${name}="${k}" class="${k === now ? 'on' : ''}" aria-pressed="${k === now}">${t}</button>`).join('')}</div>`;
  const show3 = (x, d = 3) => (isNum(x) ? String(+x.toFixed(d)) : '');
  function form() {
    const face = field('face', 'Face value, KES', S.face.replace(/\B(?=(\d{3})+(?!\d))/g, ','), 'inputmode="numeric"');
    const inf = field('inflation', 'Inflation, % a year', S.inflation ?? show3(D.inflation, 2));
    if (S.mode === 'bill') return `<div class="fx-f"><span>Length</span>${seg('tenor', S.tenor, [['91', '91 days'], ['182', '182 days'], ['364', '364 days']], 'Length of the bill')}</div>${face}${field('rate', 'Rate, % a year', S.rate ?? show3(billRate(), 4))}${inf}`;
    const q = D.quotes[S.issue];
    return `<label class="fx-f"><span>Bond</span><select class="select" name="issue">${D.list.map((b) => `<option value="${esc(b.issue)}"${b.issue === S.issue ? ' selected' : ''}>${esc(b.issue)}, ${b.coupon}%, ${b.maturity.slice(0, 4)}</option>`).join('')}</select></label>${face}
      <div class="fx-f"><span>I know the</span>${seg('by', S.by, [['yield', 'Yield'], ['price', 'Price']], 'Yield or price')}</div>
      ${field('quote', S.by === 'yield' ? 'Yield, % a year' : 'Price per 100, without interest built up', S.quote ?? show3(defaultQuote(), 4))}
      ${q && S.quote === null ? `<p class="fx-hint">Last ${q.how} at ${pc(q.y, 3)} on ${day(q.on)}.</p>` : ''}
      ${field('settle', 'Paid for on', S.settle || today(), `type="date" min="2010-01-01" max="${esc(theBond()?.maturity || '')}"`)}${inf}`;
  }
  const row = (k, v, cls = '') => `<div${cls ? ` class="${cls}"` : ''}><dt>${k}</dt><dd>${v}</dd></div>`;
  function answer() {
    const bad = boxes().filter((k) => k !== 'inflation' && wrong(k)); if (bad.length) return '<p class="empty">The answer appears once the marked box is right.</p>';
    const face = num(S.face), inf = wrong('inflation') ? null : inflation();
    let r, rows, net, notes = [];
    if (S.mode === 'bill') {
      const rate = billRate(), days = +S.tenor;
      r = B.bill({ face, rate, days }); net = r.netYield;
      rows = row('You pay', kes(r.cost)) + row(`You receive after ${days} days`, kes(face)) + row('Interest', kes(r.interest)) + row('Tax on interest, 15%', `− ${kes(r.tax)}`) + row('Interest you keep', kes(r.net), 'fx-sum');
      if (face < 50000) notes.push('The Central Bank sells bills from KES 50,000 of face value.');
    } else {
      const b = theBond(), q = quote(); if (!b) return '<p class="empty">Choose a bond.</p>';
      const tax = B.taxRate(b.issue), terms = { coupon: b.coupon, maturity: b.maturity, settle: S.settle || today(), tax };
      r = B.bond({ ...terms, [S.by]: q, parts: b.parts });
      if (!r) return '<p class="empty">No answer for these figures. Check the price and the date.</p>';
      const k = face / 100, quoted = r.yield; const early = (b.parts || []).filter(([d]) => d > terms.settle);
      const whole = early.length && face <= SMALL; // the market prices the bond on its full schedule; a small holding leaves earlier
      if (whole) r = B.bond({ ...terms, price: r.price, parts: [[early[0][0], 1]] });
      net = r.netYield;
      rows = (S.by === 'yield' ? row('Price per 100', nf(r.price, 4)) : row('Yield to maturity', pc(quoted, 3)))
        + (whole ? row('Your yield before tax', pc(r.yield, 3)) : '')
        + row('Bond', kes(r.price * k)) + row('Interest built up since the last coupon', kes(r.accrued * k)) + row('You pay', kes(r.dirty * k), 'fx-sum')
        + row(tax ? `${early.length && !whole ? 'Next coupon' : 'Each coupon'} after ${tax * 100}% tax` : `${early.length && !whole ? 'First coupons' : 'Each coupon'}, tax free`, kes(r.halfNet * k)) + row('Next coupon date', day(r.dates[0])) + row('Coupons left', r.dates.length)
        + (r.taxOnGain ? row('Tax on the discount at the end', kes(r.taxOnGain * k)) : '') + r.repaid.map(([d, x]) => row('Repaid', `${kes(x * k)} on ${day(d)}`)).join('');
      if (whole) notes.push(`This bond repays part of its principal early, and holdings of up to KES 1 million in full on the first date, ${day(early[0][0])}.`);
      else if (early.length) notes.push('This bond repays part of its principal early; coupons shrink with what is still owed.');
      if (b.parts && !b.parts.length) notes.push('This bond repays part of its principal before maturity, on a date we could not confirm. The figures take it all as repaid at the end, so treat them as approximate.');
    }
    const realY = isNum(r.netEffective) && isNum(inf) ? B.real(r.netEffective, inf) : null;
    return `<div class="fx-big"><div><span>Yield after tax</span><b>${pc(net)}</b></div><div><span>After tax and inflation</span><b>${pc(realY)}</b></div></div><dl>${rows}</dl>${notes.map((n) => `<p class="fx-hint">${n}</p>`).join('')}`;
  }
  function calculator(F, inflationNow) {
    if (!F.tbills?.latest?.length && !F.list?.length) return ''; load(F, inflationNow);
    if (S.mode === 'bond' && !D.list.length) S.mode = 'bill';
    return `<div class="chart-card fx-calc" id="fxCalc"><h2>T-bill and bond calculator</h2><div class="controls">${seg('mode', S.mode, D.list.length ? [['bill', 'Treasury bill'], ['bond', 'Treasury bond']] : [['bill', 'Treasury bill']], 'Calculate for')}</div><div class="fx-two"><form class="fx-form" novalidate>${form()}</form><div class="fx-out" aria-live="polite">${answer()}</div></div></div>`;
  }

  function press(box, attr, value) { box.querySelectorAll(`[data-fx-${attr}]`).forEach((x) => { const on = x.getAttribute(`data-fx-${attr}`) === value; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); }); }
  function bind(el) {
    const list = el.querySelector('#fxComing');
    list?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-fx-show]'); if (!b) return;
      show = b.dataset.fxShow; press(list, 'show', show); list.querySelector('[data-fx-body]').innerHTML = comingTable();
    });
    const box = el.querySelector('#fxCalc'); if (!box) return;
    const f = box.querySelector('form'), out = box.querySelector('.fx-out');
    const check = () => boxes().forEach((k) => { const i = f.elements[k], t = i && f.querySelector(`#fx-${k}-no`), w = wrong(k); if (!i) return; i.toggleAttribute('aria-invalid', !!w); if (w) i.setAttribute('aria-invalid', 'true'); if (t.textContent !== w) t.textContent = w; }); check();
    const redraw = (focus) => { f.innerHTML = form(); out.innerHTML = answer(); check(); if (focus) f.querySelector(focus)?.focus(); };
    f.addEventListener('submit', (e) => e.preventDefault());
    box.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
      if (d.fxMode) { S.mode = d.fxMode; press(box, 'mode', S.mode); redraw(); }
      if (d.fxTenor) { S.tenor = d.fxTenor; S.rate = null; redraw(`[data-fx-tenor="${S.tenor}"]`); }
      if (d.fxBy && d.fxBy !== S.by) { // carry the figure over: the price that matches the yield, or the reverse
        const b0 = theBond(), q = quote(); const r = S.quote !== null && q > 0 && b0 ? B.bond({ coupon: b0.coupon, maturity: b0.maturity, settle: S.settle || today(), [S.by]: q, parts: b0.parts }) : null;
        S.by = d.fxBy; S.quote = r ? show3(r[S.by], 4) : null; redraw(`[data-fx-by="${S.by}"]`);
      }
    });
    f.addEventListener('input', (e) => {
      const { name, value } = e.target;
      if (name === 'issue') { S.issue = value; S.quote = null; redraw('[name="issue"]'); return; }
      if (name === 'face') S.face = value.replace(/[^\d.]/g, ''); else if (name === 'settle') S.settle = value || null; else if (name in S) S[name] = value.trim() === '' ? '' : value;
      if (name === 'quote') f.querySelector('.fx-hint')?.remove();
      out.innerHTML = answer(); check();
    });
    f.addEventListener('focusout', (e) => { if (e.target.name === 'face' && num(S.face)) e.target.value = nf(num(S.face), num(S.face) % 1 ? 2 : 0); });
  }

  window.MPFixed = { coming, calculator, bind };
})();
