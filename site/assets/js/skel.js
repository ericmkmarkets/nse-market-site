/* Market Pulse: the outline a page shows while its figures are on the way. MPSkel(section id) returns the HTML;
   it has the shape of the page that follows, so the content does not jump into place. */
(() => {
  'use strict';
  const n = (k, f) => Array.from({ length: k }, (_, i) => f(i)).join('');
  const bar = (w, h = 14) => `<i style="width:${w};height:${h}px"></i>`;
  const ctl = (k) => `<div class="sk-row">${n(k, (i) => bar(i ? '120px' : '240px', 42))}</div>`;
  const table = (k = 9) => `<div class="sk-table">${n(k, (i) => `<div>${bar(`${[34, 26, 40, 30][i % 4]}%`)}${bar('12%')}${bar('10%')}</div>`)}</div>`;
  const cards = (k, h) => `<div class="sk-cards">${n(k, () => `<i style="height:${h}px"></i>`)}</div>`;
  const KIND = {
    news: () => `<div class="sk-news">${n(6, () => `<div><span>${bar('90%', 18)}${bar('70%', 18)}${bar('40%')}</span><i></i></div>`)}</div>`,
    calendar: () => `${bar('46%')}${cards(3, 96)}${bar('100%', 340)}`, documents: () => `${ctl(2)}${cards(6, 120)}`,
    history: () => `${ctl(1)}${cards(3, 42)}${bar('100%', 300)}${table(5)}`, risk: () => `${ctl(2)}${bar('100%', 340)}${table(6)}`, screener: () => `${ctl(3)}${table()}`,
    indices: () => cards(6, 130), global: () => cards(6, 130), commodities: () => cards(6, 130), crypto: () => cards(6, 130), fixed: () => `${cards(3, 130)}${table(6)}`, macro: () => cards(6, 130),
  };
  window.MPSkel = (id) => `<div class="skel" role="status"><span class="sr">Loading</span><div aria-hidden="true">${(KIND[id] || (() => table()))()}</div></div>`;
})();
