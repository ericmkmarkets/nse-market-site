/* Short explanations beside the measures. A small "i" is added after every heading, label or column name
   that matches a term below, wherever it is drawn (sections, popups, portfolio); pressing it opens a short
   note. Terms are matched on the visible words, so drawing code needs no changes. */
(() => {
  'use strict';
  // [what the label says, title, note]
  const TERMS = [
    [/^(volatility(, 1 year)?)$/i, 'Volatility', 'How widely the price swings, as a yearly percentage. A share at 30% usually ends a year within about 30% of its average result, either way, in two years out of three. Higher means less certain, not worse.'],
    [/^beta$/i, 'Beta', 'How much the share tends to move when the NASI moves 1%. A beta of 1.5 means about 1.5%, 0.5 means about half, and near 0 means it goes its own way. It says little for shares that seldom trade.'],
    [/^sharpe$/i, 'Sharpe ratio', 'Return above the 91-day T-bill rate for each unit of volatility. It asks whether the risk was paid for. Below 0, the T-bill did better. Compare it between shares over the same years.'],
    [/^largest fall( in period)?$/i, 'Largest fall', 'The worst drop from a high to a later low in the period. A 50% fall needs a 100% rise to recover.'],
    [/^weeks the price moved$/i, 'Weeks the price moved', 'The share of weeks in which the closing price changed. A low figure means the share seldom trades, so its volatility and beta look calmer than they are, and selling can take time.'],
    [/^return a year(with dividends)?$/i, 'Return a year', 'The yearly growth rate that links the first value to the last, with dividends put back into the share. Fees and tax are not taken off.'],
    [/^return against risk/i, 'Return against risk', 'Each dot is a share. Higher up means a better return, further right means wider price swings. The upper left is where most investors would like to be.'],
    [/^(p\/e|p\/e ratio|average p\/e)$/i, 'Price to earnings', 'The share price divided by earnings per share: how many shillings buyers pay for one shilling of yearly profit. It means nothing for a company making a loss.'],
    [/^price to book$/i, 'Price to book', 'The share price divided by the company’s net assets per share. Below 1, the market values the company at less than its accounts do. It is most useful for banks and insurers.'],
    [/^(div yld|dividend yield|average dividend yield)$/i, 'Dividend yield', 'Dividends of one year divided by today’s price, before the 5% withholding tax for residents. A very high yield can mean the price has fallen because a cut is expected.'],
    [/^(mkt cap|market cap|market value)$/i, 'Market value', 'Share price times the number of shares issued: what the whole company costs at today’s price.'],
    [/^share of nse value$/i, 'Share of NSE value', 'This company’s market value as a part of all NSE companies together. A large share moves the NASI more.'],
    [/^(from high)$/i, 'From high', 'How far the price is below its highest close of the last 12 months.'],
    [/^52-week high$/i, '52-week high and low', 'The highest and lowest closing prices of the last year. They show the range, not what the share is worth.'],
    [/^average daily volume$/i, 'Average daily volume', 'Shares traded on a typical day over the last 30 trading days. If your order is a large part of it, expect to move the price or wait.'],
    [/^(intraday breadth.*|risers per faller)$/i, 'Breadth', 'How many shares rise against how many fall. An index can rise on a few large companies while most shares fall, and breadth shows it.'],
    [/^middle move$/i, 'Middle move', 'Half of the shares did better than this today and half did worse. One extreme share does not shift it, unlike an average.'],
    [/^turnover$/i, 'Turnover', 'The value of all shares traded in the day. A price move on high turnover says more than the same move on a few deals.'],
    [/^foreign investors, by month$/i, 'Foreign flows', 'What investors from abroad bought less what they sold. They hold much of the large companies, so long spells of selling tend to weigh on those prices.'],
    [/^books close$/i, 'Books close', 'The day the company takes its list of shareholders for the dividend or bonus. The NSE trades the share with the dividend up to and including this day, and without it from the next trading day. A trade takes three working days to settle, so buying at least that much earlier is the surest.'],
    [/^(your return a year|return a year on your money)$/i, 'Return a year on your money', 'The yearly rate that explains your result, given when each shilling went in or came out (XIRR).'],
    [/^government yield curve$/i, 'Yield curve', 'Yields on government debt by time to maturity. It usually slopes up, since lending for longer should pay more. When long yields fall below short ones, investors expect rates to come down.'],
    [/^(avg yield|avg rate)$/i, 'Yield', 'What a buyer earns a year by paying this price and holding to maturity, before tax. When the price goes up, the yield goes down.'],
    [/^coupon$/i, 'Coupon', 'The yearly interest on the bond’s face value, paid half every six months. It is fixed, while the yield changes with the price.'],
    [/^price per 100$/i, 'Price per 100', 'What buyers paid for KES 100 of face value. Above 100, the coupon is higher than the market now asks. Below 100, it is lower.'],
    [/^subscribed$/i, 'Subscribed', 'Bids received as a percentage of the amount offered. Above 100%, investors wanted to lend more than the government asked for.'],
    [/^central bank rate$/i, 'Central Bank Rate', 'The rate the Central Bank of Kenya sets every two months to steer borrowing costs. A lower rate tends to help share prices and existing bonds.'],
    [/^kesonia$/i, 'KESONIA', 'The average rate at which banks lend each other shillings overnight. It shows how easy cash is between banks, and new loans are priced from it.'],
    [/^cbk discount window$/i, 'Discount window', 'The rate at which banks can borrow overnight from the Central Bank as a last resort.'],
    [/^cash reserve ratio$/i, 'Cash reserve ratio', 'The part of deposits that banks must keep at the Central Bank without interest. A lower ratio leaves them more to lend.'],
    [/^inflation \(12-month\)$/i, 'Inflation', 'How much prices in the shops rose in a year. Take it from an interest rate to see what you really earn.'],
    [/^trade balance$/i, 'Trade balance', 'Exports less imports of goods. A deficit has to be paid for with money from abroad, such as remittances, tourism and loans.'],
    [/^cboe volatility index \(vix\)$/i, 'VIX', 'How large a move in US shares option prices expect over the next 30 days, as a yearly figure. It tends to jump when markets are afraid.'],
    [/^us dollar index$/i, 'US Dollar Index', 'The dollar against six major currencies. When it rises, commodities and emerging markets often weaken.'],
    [/^(revenue|net revenue|total income)( |$)/i, 'Revenue', 'What the company earned from its customers in the year, before any costs. Net revenue leaves out taxes on sales, such as excise duty on beer and cigarettes.'],
    [/^operating income( |$)/i, 'Operating income', 'A bank’s version of revenue: interest earned less interest paid to depositors, plus fees and trading income, before loan losses and running costs.'],
    [/^insurance revenue( |$)/i, 'Insurance revenue', 'The part of the premiums that belongs to cover given in the year. Insurers have reported it since 2023 under the rules of IFRS 17, so older premium figures do not compare.'],
    [/^profit after tax( |$)/i, 'Profit after tax', 'What is left of the year’s income after every cost and tax. One-off gains or write-offs can swing it, so look at several years.'],
    [/^earnings per share( |$)/i, 'Earnings per share', 'Profit that belongs to the company’s shareholders divided by the average number of shares. New shares or a bonus issue lower it even when profit holds up.'],
    [/^return on equity( |$)/i, 'Return on equity', 'Profit as a percentage of the shareholders’ money in the business, on average over the year. A high figure can mean a good business or one with a lot of debt. It is left out when equity is below zero.'],
    [/^shareholders’ equity( |$)/i, 'Shareholders’ equity', 'What the company owns less what it owes, at the end of the year. Below zero, it owes more than it owns.'],
    // portfolio
    [/^portfolio value$/i, 'Portfolio value', 'What the shares you hold would fetch at the latest prices, before selling fees. Free cash is not in it.'],
    [/^trading space$/i, 'Trading space', 'Free cash at your brokers: deposits and sales less purchases, fees and withdrawals.'],
    [/^against the market$/i, 'Against the market', 'Your result next to the same money put into the NASI on the same days, so good or bad timing counts on both sides.'],
    [/^realised profit & loss$/i, 'Realised profit and loss', 'Profit or loss on shares you have sold, after buying and selling fees. On shares you still hold it stays unrealised and can still change.'],
    [/^break-?even( price)?$/i, 'Break-even price', 'The price at which a sale would return what you paid, with the fees of buying and of selling.'],
    [/^(avg cost|average cost)$/i, 'Average cost', 'What you paid per share on average, buying fees included. A bonus issue lowers it, because the same money now covers more shares.'],
  ];
  const WHERE = ['#sections', '.ov', '.pf']; const WHAT = 'th, dt, .c-name, h2, h3, h4, .kicker';
  const LABELS = WHERE.flatMap((w) => WHAT.split(', ').map((x) => `${w} ${x}`)).join(', ');

  function mark(root) {
    for (const n of root.querySelectorAll(LABELS)) {
      if (n.dataset.xp !== undefined || n.closest('[data-xp-off]')) continue; n.dataset.xp = '';
      const text = n.textContent.trim().replace(/\s+/g, ' '); if (!text || text.length > 60) continue;
      const i = TERMS.findIndex((t) => t[0].test(text)); if (i < 0) continue;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'xp'; b.dataset.term = i; b.setAttribute('aria-label', `What is ${TERMS[i][1]}?`); b.setAttribute('aria-expanded', 'false');
      const ind = n.querySelector(':scope > .tx-ind'); if (ind) ind.before(b); else { const small = n.querySelector(':scope > small'); if (small) small.before(b); else n.append(b); }
    }
  }

  // ---------- the note ----------
  let tip = null, from = null;
  function shut(back) { if (!from) return; from.setAttribute('aria-expanded', 'false'); if (back && from.isConnected) from.focus({ preventScroll: true }); from = null; tip.hidden = true; }
  function open(b) {
    if (from === b) return shut(); shut(); const [, title, text] = TERMS[b.dataset.term];
    if (!tip) { tip = document.createElement('div'); tip.className = 'xp-tip'; tip.setAttribute('role', 'status'); document.body.append(tip); }
    tip.hidden = false; tip.innerHTML = '<b></b><p></p>'; tip.firstChild.textContent = title; tip.lastChild.textContent = text; from = b; b.setAttribute('aria-expanded', 'true');
    const r = b.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight, m = 12; const below = r.bottom + 8 + h < innerHeight - m || r.top - 8 - h < m;
    tip.style.left = `${Math.max(m, Math.min(innerWidth - w - m, r.left + r.width / 2 - 28))}px`; tip.style.top = `${below ? r.bottom + 8 : r.top - 8 - h}px`;
  }
  // before the page's own handlers: a press here must not sort the column, open a popup or close one
  window.addEventListener('click', (e) => { const b = e.target.closest?.('.xp'); if (b) { e.preventDefault(); e.stopImmediatePropagation(); open(b); } else if (from && !e.target.closest?.('.xp-tip')) shut(); }, true);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && from) { e.preventDefault(); e.stopImmediatePropagation(); shut(true); }
    else if ((e.key === 'Enter' || e.key === ' ') && e.target.classList?.contains('xp')) e.stopPropagation(); // the button's own click follows
  }, true);
  window.addEventListener('scroll', () => shut(), { capture: true, passive: true }); window.addEventListener('resize', () => shut());

  // added in the same frame as the label itself, so nothing moves afterwards
  new MutationObserver((list) => { if (list.some((m) => [...m.addedNodes].some((n) => n.nodeType === 1 && !n.classList.contains('xp') && n !== tip))) mark(document); if (from && !from.isConnected) shut(); }).observe(document.documentElement, { childList: true, subtree: true });
  mark(document);
  window.MPExplain = { TERMS };
})();
