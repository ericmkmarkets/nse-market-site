// Personal portfolio overview for the report e-mail: numbers, an HTML block and an A4 PDF.
// The maths must match site/assets/js/pf-core.js (average cost, fees included); test/report-test.mjs compares the two.

const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const r2 = (x) => Math.round(x * 100) / 100;
const ORDER = { deposit: 0, income: 1, dividend: 2, buy: 3, sell: 4, fee: 5, withdrawal: 6 };
const CASH_IN = new Set(['deposit', 'sell', 'income', 'dividend']);
// Ziidi Trader holds no cash: buys come straight from M-PESA and proceeds go back to it (same rule as pf-core.js moneyMove).
const DIRECT_CASH = new Set(['ziidi']);

/** Database rows (numerics arrive as strings or numbers) + market snapshot -> overview numbers. */
export function overview(rows, equities = {}) {
  const quotes = new Map((equities.rows || []).map((r) => [r.s, r]));
  const tx = rows.map((r) => ({ date: r.trade_date, kind: r.kind, symbol: r.symbol || String(r.name || '').toUpperCase().trim(), name: r.name || r.symbol || '',
    broker: r.broker || '', qty: +r.quantity || 0, price: +r.price || 0, amount: +r.amount || 0, fees: +r.fees || 0, seq: r.seq || 0 }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) || ORDER[a.kind] - ORDER[b.kind] || a.seq - b.seq);
  const T = { deposit: 0, withdrawal: 0, fee: 0, income: 0, dividend: 0 };
  const pos = new Map(); const last = new Map(); const sold = new Map();
  let cash = 0, tradeFees = 0, realised = 0, incomplete = false;
  const cashBy = new Map();
  for (const t of tx) {
    const e = CASH_IN.has(t.kind) ? t.amount : -t.amount;
    if (DIRECT_CASH.has(t.broker)) { if (t.kind !== 'deposit' && t.kind !== 'withdrawal') { if (e < 0) T.deposit -= e; else T.withdrawal += e; } }
    else { cash += e; cashBy.set(t.broker, (cashBy.get(t.broker) || 0) + e); if (t.kind === 'deposit' || t.kind === 'withdrawal') T[t.kind] += t.amount; }
    if (t.kind === 'deposit' || t.kind === 'withdrawal') continue;
    if (t.kind in T) { T[t.kind] += t.amount; continue; }
    const key = `${t.broker}|${t.symbol}`; const p = pos.get(key) || { symbol: t.symbol, name: t.name, qty: 0, cost: 0 };
    tradeFees += t.fees; if (t.price) last.set(t.symbol, t.price);
    if (t.kind === 'buy') { p.qty += t.qty; p.cost += t.amount; } else {
      let cost;
      if (p.qty + 1e-9 < t.qty) { cost = p.cost; p.qty = 0; p.cost = 0; incomplete = true; }
      else { cost = p.qty ? (p.cost / p.qty) * t.qty : 0; p.qty -= t.qty; p.cost -= cost; if (p.qty < 1e-9) { p.qty = 0; p.cost = 0; } }
      const pl = r2(t.amount - cost); realised += pl; sold.set(t.symbol, (sold.get(t.symbol) || 0) + pl);
    }
    pos.set(key, p);
  }
  const by = new Map();
  for (const p of pos.values()) { if (p.qty <= 1e-9) continue; const s = by.get(p.symbol) || { symbol: p.symbol, name: p.name, qty: 0, cost: 0 }; s.qty += p.qty; s.cost += p.cost; by.set(p.symbol, s); }
  let invested = 0, marketValue = 0, day = 0, dayBase = 0;
  const holdings = [...by.values()].map((s) => {
    const q = quotes.get(s.symbol); const live = !!q && isNum(q.p); const price = live ? q.p : last.get(s.symbol) ?? null;
    const value = price === null ? s.cost : s.qty * price;
    invested += s.cost; marketValue += value; if (q && isNum(q.c)) day += s.qty * q.c; if (q && isNum(q.pc)) dayBase += s.qty * q.pc;
    return { ...s, avg: s.cost / s.qty, price, live, value, gain: value - s.cost, gainPct: s.cost ? (value / s.cost - 1) * 100 : null, dayPct: q && isNum(q.pct) ? q.pct : null };
  }).sort((a, b) => b.value - a.value);
  const accountValue = cash + marketValue; const net = T.deposit - T.withdrawal; const gain = accountValue - net;
  const assets = marketValue + Math.max(0, cash); holdings.forEach((h) => { h.weight = assets ? h.value / assets * 100 : 0; });
  return {
    empty: !tx.length, incomplete, asOf: equities.asOf || null, holdings,
    accountValue: r2(accountValue), net: r2(net), gain: r2(gain), gainPct: net > 0 ? gain / net * 100 : T.deposit ? gain / T.deposit * 100 : null,
    cashBy: [...cashBy].map(([broker, v]) => ({ broker, cash: r2(v) })).sort((a, b) => b.cash - a.cash),
    cash: r2(cash), cashWeight: assets ? Math.max(0, cash) / assets * 100 : 0, invested: r2(invested), marketValue: r2(marketValue), unrealised: r2(marketValue - invested),
    realised: r2(realised), realisedBy: [...sold].map(([symbol, pl]) => ({ symbol, pl: r2(pl) })).sort((a, b) => b.pl - a.pl),
    day: r2(day), dayPct: dayBase ? day / dayBase * 100 : null, fees: { trading: r2(tradeFees), other: r2(T.fee) }, dividends: r2(T.dividend), income: r2(T.income),
  };
}

const n2 = (x, d = 2) => (isNum(x) ? Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : 'n/a');
const kes = (x) => `${x < -0.004 ? '-' : ''}KES ${n2(x)}`;
const signed = (x) => (isNum(x) ? `${x > 0.004 ? '+' : x < -0.004 ? '-' : ''}${n2(x)}` : 'n/a');
const pct = (x) => (isNum(x) ? `${signed(x)}%` : 'n/a');
const qty = (x) => x.toLocaleString('en-US', { maximumFractionDigits: 4 });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const C = { bg: '#0E0E0F', cream: '#F3EDE2', orange: '#FF6B1A', orangeInk: '#D9520B', paper: '#FCFAF6', sand: '#E6DDCC', rule: '#D8CDB8', ink: '#17171A', muted: '#6F685F', up: '#1F8A5B', down: '#C93A31' };
const col = (x) => (!isNum(x) || Math.abs(x) < 0.005 ? C.muted : x > 0 ? C.up : C.down);
const NOTE = 'Average-cost method: buying fees are part of the cost, selling fees are taken off the proceeds. Not investment advice.';

/** Table row for the market e-mail (600 px wide, inline styles only). */
export function overviewHtml(o, siteUrl) {
  const SANS = 'Inter,Arial,Helvetica,sans-serif', SERIF = "'Playfair Display',Georgia,serif", MONO = "'IBM Plex Mono',Consolas,monospace";
  const kick = `<div style="font:bold 10px ${MONO};letter-spacing:2px;text-transform:uppercase;color:${C.orangeInk};margin:0 0 6px 0;">Your portfolio</div>`;
  const wrap = (x) => `<tr><td style="padding:12px 24px 18px 24px;">${kick}${x}</td></tr>`;
  if (o.empty) return wrap(`<div style="font:13px ${SANS};color:${C.ink};">No transactions saved yet. <a href="${esc(siteUrl)}#portfolio" style="color:${C.orangeInk};">Add your trades</a> and the next report will include them.</div>`);
  const th = (t, a = 'right') => `<th align="${a}" style="font:bold 10px ${MONO};text-transform:uppercase;color:${C.muted};padding:6px 6px;border-bottom:1px solid ${C.rule};">${t}</th>`;
  const td = (t, a = 'right', c = C.ink) => `<td align="${a}" style="font:13px ${SANS};color:${c};padding:6px 6px;border-bottom:1px solid ${C.sand};">${t}</td>`;
  const cell = (l, v, c = C.ink) => `<td width="33%" valign="top" style="padding:10px 6px 0 0;font:11px ${SANS};color:${C.muted};">${l}<div style="font:bold 14px ${SANS};color:${c};margin-top:2px;">${v}</div></td>`;
  const top = o.holdings.slice(0, 10);
  return wrap(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.cream};border-left:3px solid ${C.orange};"><tr><td style="padding:12px 14px;">
<div style="font:bold 26px ${SERIF};color:${C.ink};">${kes(o.accountValue)}</div><div style="font:bold 13px ${SANS};color:${col(o.gain)};margin-top:2px;">${signed(o.gain)} (${pct(o.gainPct)}) all time</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${cell('Last session', o.holdings.length ? `${signed(o.day)} (${pct(o.dayPct)})` : 'no shares held', col(o.day))}${cell('Shares', kes(o.marketValue))}${cell('Cash', kes(o.cash))}</tr></table></td></tr></table>
${top.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin-top:8px;"><tr>${th('Stock', 'left')}${th('Price')}${th('Value')}${th('Day')}${th('Gain')}</tr>${top.map((h) => `<tr>${td(`<b>${esc(h.symbol)}</b>`, 'left')}${td(n2(h.price) + (h.live ? '' : ' *'))}${td(n2(h.value))}${td(pct(h.dayPct), 'right', col(h.dayPct))}${td(`${signed(h.gain)}<br><span style="font-size:11px;">${pct(h.gainPct)}</span>`, 'right', col(h.gain))}</tr>`).join('')}</table>` : ''}
<div style="font:11px ${SANS};color:${C.muted};margin-top:8px;">${o.holdings.length > top.length ? `Top ${top.length} of ${o.holdings.length} holdings. ` : ''}${top.some((h) => !h.live) ? '* last price you traded at; no live price. ' : ''}${o.asOf ? `Prices as of ${esc(o.asOf)}. ` : ''}The full overview is in the second PDF.</div>`);
}

/** A4 PDF. `lib` is pdf-lib, passed in so this file has no imports. */
export async function overviewPdf(o, { name = '', date, generatedAt }, lib) {
  const { PDFDocument, StandardFonts, rgb } = lib;
  const hex = (h) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
  const doc = await PDFDocument.create(); doc.setTitle(`Portfolio overview ${date}`); doc.setCreator('NSE Market Pulse');
  const F = await doc.embedFont(StandardFonts.Helvetica), B = await doc.embedFont(StandardFonts.HelveticaBold), S = await doc.embedFont(StandardFonts.TimesRomanBold);
  const W = 595.28, H = 841.89, M = 36; const L = W - 2 * M; let pg, y;
  // The built-in fonts only cover Latin-1; anything else would throw.
  const safe = (s) => String(s ?? '').normalize('NFKD').replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[^\x20-\x7e\xa0-\xff]/g, '');
  const cut = (s, f, size, w) => { s = safe(s); if (f.widthOfTextAtSize(s, size) <= w) return s; while (s && f.widthOfTextAtSize(s + '...', size) > w) s = s.slice(0, -1); return s + '...'; };
  const text = (s, x, yy, { f = F, size = 9, c = C.ink, right = false } = {}) => { s = safe(s); pg.drawText(s, { x: right ? x - f.widthOfTextAtSize(s, size) : x, y: yy, size, font: f, color: hex(c) }); };
  const rect = (x, yy, w, h, c) => pg.drawRectangle({ x, y: yy, width: w, height: h, color: hex(c) });
  const page = (first) => {
    pg = doc.addPage([W, H]); rect(0, 0, W, H, C.paper);
    const h = first ? 84 : 40; rect(0, H - h, W, h, C.bg); rect(0, H - h - 3, W, 3, C.orange);
    if (first) { text('NSE MARKET PULSE', M, H - 28, { f: B, size: 8, c: C.orange }); text('Portfolio overview', M, H - 54, { f: S, size: 24, c: C.cream }); text(date, W - M, H - 54, { right: true, c: C.cream, size: 10 }); if (name) text(cut(name, F, 10, 200), W - M, H - 28, { right: true, c: C.cream, size: 10 }); }
    else text('Portfolio overview (continued)', M, H - 25, { f: S, size: 13, c: C.cream });
    y = H - h - 26;
  };
  const need = (h) => { if (y - h < 60) page(false); };
  const head = (t) => { need(60); y -= 8; text(t, M, y, { f: S, size: 14 }); y -= 8; rect(M, y, L, 0.8, C.rule); y -= 14; };
  page(true);
  if (o.empty) { text('No transactions are saved in your account yet, so there is nothing to report.', M, y, { size: 11 }); }
  else {
    // headline
    text('Overall portfolio value', M, y, { size: 9, c: C.muted }); text('All-time gain', W - M, y, { size: 9, c: C.muted, right: true }); y -= 26;
    text(kes(o.accountValue), M, y, { f: S, size: 26 }); text(`${signed(o.gain)} (${pct(o.gainPct)})`, W - M, y + 3, { f: B, size: 14, c: col(o.gain), right: true }); y -= 22;
    const tiles = [['Shares at market', kes(o.marketValue)], ['Cost of shares held', kes(o.invested)], ['Gain on holdings', signed(o.unrealised), col(o.unrealised)], ['Last session', o.holdings.length ? signed(o.day) : '0.00', col(o.day)], ['Cash at broker', kes(o.cash)]];
    const tw = (L - 4 * 8) / 5; tiles.forEach(([l, v, c], i) => { const x = M + i * (tw + 8); rect(x, y - 36, tw, 42, C.cream); rect(x, y - 36, 2, 42, C.orange); text(l, x + 8, y - 8, { size: 7.5, c: C.muted }); let sz = 10; while (B.widthOfTextAtSize(safe(v), sz) > tw - 12) sz -= 0.5; text(v, x + 8, y - 26, { f: B, size: sz, c: c || C.ink }); }); y -= 56;
    // holdings
    head(`Holdings (${o.holdings.length})`);
    if (!o.holdings.length) { text('No shares held right now.', M, y, { c: C.muted }); y -= 16; }
    else {
      const cols = [['Stock', M], ['Shares', 238], ['Avg cost', 292], ['Price', 340], ['Value', 402], ['Day', 446], ['Gain', 508], ['Weight', W - M]];
      const header = () => { cols.forEach(([t, x], i) => text(t, x, y, { f: B, size: 7.5, c: C.muted, right: i > 0 })); y -= 6; rect(M, y, L, 0.5, C.rule); y -= 13; };
      header();
      for (const h of o.holdings) {
        if (y < 74) { page(false); header(); }
        text(cut(h.symbol, B, 9, 120), M, y, { f: B }); const sw = B.widthOfTextAtSize(cut(h.symbol, B, 9, 120), 9); if (safe(h.name) !== safe(h.symbol)) text(cut(h.name, F, 7.5, 158 - sw - 6), M + sw + 6, y, { size: 7.5, c: C.muted });
        const v = [qty(h.qty), n2(h.avg), n2(h.price) + (h.live ? '' : '*'), n2(h.value), pct(h.dayPct), pct(h.gainPct), `${h.weight.toFixed(1)}%`]; const cc = [C.ink, C.ink, C.ink, C.ink, col(h.dayPct), col(h.gain), C.ink];
        v.forEach((t, i) => text(t, cols[i + 1][1], y, { size: 8.5, right: true, c: cc[i] })); y -= 6; rect(M, y, L, 0.4, C.sand); y -= 12;
      }
      if (o.holdings.some((h) => !h.live)) { text('* No live price for this counter: the last price you traded at is used.', M, y, { size: 7.5, c: C.muted }); y -= 14; }
      // allocation: one hue, largest first, so the bars read as sizes
      head('Allocation'); const items = o.holdings.slice(0, 8).map((h) => [h.symbol, h.weight]); const rest = o.holdings.slice(8).reduce((a, h) => a + h.weight, 0); if (rest) items.push(['Other shares', rest]); if (o.cash > 0.5) items.push(['Cash', o.cashWeight]);
      for (const [l, w] of items) { need(16); text(cut(l, F, 9, 80), M, y, {}); rect(M + 88, y - 1, L - 140, 8, C.sand); rect(M + 88, y - 1, Math.max(1, (L - 140) * w / 100), 8, l === 'Cash' ? C.muted : C.orange); text(`${w.toFixed(1)}%`, W - M, y, { right: true }); y -= 15; }
    }
    // where the gain came from
    head('Where the gain came from');
    const lines = [['Realised profit or loss, after fees', o.realised], ['Unrealised profit or loss on holdings', o.unrealised], ['Dividends', o.dividends], ['Other income', o.income], ['Other charges', -o.fees.other]].filter(([l, v], i) => i < 2 || Math.abs(v) > 0.004);
    for (const [l, v] of lines) { need(16); text(l, M, y); text(signed(v), W - M, y, { right: true, c: col(v) }); y -= 15; }
    need(20); rect(M, y + 9, L, 0.6, C.rule); y -= 3; text('All-time gain', M, y, { f: B }); text(signed(o.gain), W - M, y, { f: B, right: true, c: col(o.gain) }); y -= 15;
    need(16); text(`Net money put in: ${kes(o.net)}. Trading fees paid, already inside the figures above: ${kes(o.fees.trading)}.`, M, y, { size: 8, c: C.muted }); y -= 14;
    if (o.realisedBy.length) { head('Realised profit or loss by stock'); for (const r of o.realisedBy.slice(0, 15)) { need(15); text(cut(r.symbol, F, 9, 300), M, y); text(signed(r.pl), W - M, y, { right: true, c: col(r.pl) }); y -= 14; } if (o.realisedBy.length > 15) { need(15); text(`and ${o.realisedBy.length - 15} more on the website`, M, y, { size: 8, c: C.muted }); y -= 14; } }
    if (o.incomplete) { need(16); text('Some sales have no matching purchase in your account, so their profit may be overstated. Add the earlier purchases.', M, y, { size: 8, c: C.down }); }
  }
  const pages = doc.getPages(); pages.forEach((p, i) => { pg = p; rect(M, 44, L, 0.5, C.rule); text(`${o.asOf ? `Prices as of ${o.asOf}. ` : ''}Generated ${generatedAt}.`, M, 32, { size: 7.5, c: C.muted }); text(NOTE, M, 21, { size: 7.5, c: C.muted }); text(`${i + 1} / ${pages.length}`, W - M, 32, { size: 7.5, c: C.muted, right: true }); });
  return doc.save();
}
