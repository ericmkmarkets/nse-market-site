/* Treasury bond auctions (Fixed income section): cards for sales still taking bids, then every
   primary, switch, tap and buyback auction since January 2025. Data: sections.fixedIncome.auctions
   in data/latest.json (scripts/auctions.mjs). app.js calls open() and results() while it builds
   the section and bind() once the HTML is on the page. */
(() => {
  'use strict';
  const TYPES = { primary: 'Primary', switch: 'Switch', tap: 'Tap sale', buyback: 'Buyback' };
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
  const day = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? `${+m[3]} ${MON[+m[2] - 1]} ${m[1]}` : '—'; };
  const bn = (m) => (isNum(m) ? (m / 1000).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '—');
  const rate = (x, d = 3) => (isNum(x) ? `${x.toFixed(d)}%` : '—');
  const today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10); // Nairobi
  const closes = (a) => a.saleEnd || a.auctionDate || a.settlementDate;
  const taking = (a) => a.status !== 'result' && closes(a) >= today(); // the snapshot can be older than the deadline
  const link = (url, text) => (/^https:\/\/(www\.)?centralbank\.go\.ke\//.test(url || '') ? `<a href="${esc(url)}" target="_blank" rel="noopener">${text}</a>` : '');
  function left(date) {
    const n = Math.round((Date.parse(date) - Date.parse(today())) / 864e5);
    return n <= 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`;
  }

  const ov = (a, b) => ` data-ov="${esc(`bond:${b.isin || b.issue}|${a.settlementDate}`)}" tabindex="0"`; // opens the overview popup (overview.js)
  function card(a) {
    const from = a.sources?.length ? `<div class="au-from">Swap from ${a.sources.map(esc).join(', ')}</div>` : '';
    const bonds = a.bonds.map((b) => `<div class="au-bond"${ov(a, b)}><b>${esc(b.issue)}</b><span>${isNum(b.yearsLeft) ? `${b.yearsLeft} yrs` : ''}</span><span>${isNum(b.coupon) ? `${rate(b.coupon)} coupon` : ''}</span></div>`).join('');
    const upcoming = a.saleStart && a.saleStart > today();
    return `<div class="au-card"><div class="au-head"><h4>${esc(TYPES[a.type] || a.type)}${a.type === 'primary' || a.type === 'switch' ? ' auction' : ''}</h4><span>${isNum(a.offeredM) ? `<b>KES ${bn(a.offeredM)} bn</b> on offer` : 'Amount in prospectus'}</span></div>${from}${bonds}
      <dl class="au-dates">${upcoming ? `<div><dt>Bids open</dt><dd>${day(a.saleStart)}</dd></div>` : ''}<div><dt>Bids close</dt><dd>${day(closes(a))} <span class="muted">${left(closes(a))}</span></dd></div>${a.auctionDate && a.auctionDate !== closes(a) ? `<div><dt>Auction</dt><dd>${day(a.auctionDate)}</dd></div>` : ''}<div><dt>Settlement</dt><dd>${day(a.settlementDate)}</dd></div></dl>
      ${link(a.prospectusUrl, 'Prospectus (PDF)')}</div>`;
  }

  function open(list) {
    const xs = (list || []).filter(taking).sort((a, b) => (closes(a) < closes(b) ? -1 : 1));
    if (!list?.length) return '';
    return `<p class="group-title">Bond auctions open for bids</p>${xs.length ? `<div class="au-cards">${xs.map(card).join('')}</div>` : '<div class="empty">No bond auction is open right now.</div>'}`;
  }

  let filter = 'all';
  let rows = [];
  const stack = (a, f, at) => a.bonds.map((b) => `<div${at ? ov(a, b) : ''}>${f(b)}</div>`).join('');
  function tableHtml() {
    const xs = rows.filter((a) => filter === 'all' || a.type === filter);
    if (!xs.length) return '<div class="empty">No auctions of this type.</div>';
    const pending = (a) => (a.status === 'result' ? '' : '<span class="muted">Results not posted</span>');
    return `<div class="table-wrap"><table class="data au-table"><thead><tr><th class="l" data-tx-default="desc">Settlement</th><th class="l hide-sm">Type</th><th class="l">Bond</th><th>Avg rate</th><th class="hide-sm">Coupon</th><th class="hide-sm">Offered</th><th class="hide-sm">Bids</th><th>Accepted</th><th class="hide-sm">Subscribed</th><th class="l hide-sm nosort">Notice</th></tr></thead><tbody>${xs.map((a) => `<tr${a.bonds.length ? ov(a, a.bonds[0]).replace(' tabindex="0"', '') : ''}><td class="l" data-sort="${esc(a.settlementDate)}">${day(a.settlementDate)}<div class="au-type">${esc(TYPES[a.type] || a.type)}</div></td><td class="l hide-sm">${esc(TYPES[a.type] || a.type)}</td><td class="l sym" data-sort="${esc(a.issues[0])}"${a.sources?.length ? ` title="Swapped from ${esc(a.sources.join(', '))}"` : ''}>${stack(a, (b) => esc(b.issue), true)}</td><td data-sort="${esc(a.bonds[0].avgRate ?? '')}">${pending(a) || stack(a, (b) => rate(b.avgRate))}</td><td class="hide-sm" data-sort="${esc(a.bonds[0].coupon ?? '')}">${stack(a, (b) => rate(b.coupon))}</td><td class="hide-sm">${bn(a.offeredM)}</td><td class="hide-sm">${bn(a.bidsM)}</td><td>${bn(a.acceptedM)}</td><td class="hide-sm">${isNum(a.performance) ? `${Math.round(a.performance)}%` : '—'}</td><td class="l hide-sm">${link(a.resultsUrl, 'Results') || link(a.prospectusUrl, 'Prospectus')}</td></tr>`).join('')}</tbody></table></div>`;
  }

  function results(list, updated = '') {
    rows = (list || []).filter((a) => !taking(a));
    if (!rows.length) return '';
    const types = ['all', ...Object.keys(TYPES).filter((t) => rows.some((a) => a.type === t))];
    if (!types.includes(filter)) filter = 'all';
    return `<div class="chart-card au-results"><h4>Treasury bond auction results, KES bn</h4>${updated}<div class="controls"><div class="seg" role="group" aria-label="Auction type">${types.map((t) => `<button type="button" data-au="${t}" class="${t === filter ? 'on' : ''}" aria-pressed="${t === filter}">${t === 'all' ? 'All' : TYPES[t]}</button>`).join('')}</div></div><div class="au-body">${tableHtml()}</div></div>`;
  }

  function bind(el) {
    const box = el.querySelector('.au-results'); if (!box) return;
    box.querySelectorAll('[data-au]').forEach((b) => b.addEventListener('click', () => {
      filter = b.dataset.au;
      box.querySelectorAll('[data-au]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
      box.querySelector('.au-body').innerHTML = tableHtml();
    }));
  }

  window.MPAuctions = { open, results, bind };
})();
