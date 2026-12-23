/* Company logos for NSE tickers, shown wherever a Kenyan stock appears.
   Each logo is the company's own website icon (Google's favicon service, by domain). When a
   company has no known site, or the icon fails to load or is only the 16 px placeholder,
   the ticker's initials show on a colour picked from the ticker, so every row still lines up.
   Add or fix a company here: TICKER: [name, domain]. */
(() => {
  'use strict';
  const CO = {
    ABSA: ['Absa Bank Kenya', 'absabank.co.ke'], AMAC: ['Africa Mega Agricorp', ''], BAT: ['BAT Kenya', 'batkenya.com'],
    BKG: ['BK Group', 'bk.rw'], BOC: ['BOC Kenya', 'boc.co.ke'], BRIT: ['Britam Holdings', 'britam.com'],
    CARB: ['Carbacid Investments', 'carbacid.co.ke'], CGEN: ['Car & General', 'cargen.com'], CIC: ['CIC Insurance Group', 'cic.co.ke'],
    COOP: ['Co-operative Bank', 'co-opbank.co.ke'], CRWN: ['Crown Paints Kenya', 'crownpaints.co.ke'], CTUM: ['Centum Investment', 'centum.co.ke'],
    DTK: ['Diamond Trust Bank', 'dtbafrica.com'], EABL: ['East African Breweries', 'eabl.com'], EGAD: ['Eaagads', ''],
    EQTY: ['Equity Group Holdings', 'equitygroupholdings.com'], EVRD: ['Eveready East Africa', 'eveready.co.ke'], FMLY: ['Family Bank', 'familybank.co.ke'],
    FTGH: ['Flame Tree Group', 'flametreegroup.com'], GLD: ['Absa NewGold ETF', 'newgold.co.za'], HAFR: ['Home Afrika', 'homeafrika.com'],
    HFCB: ['HF Group', 'hfgroup.co.ke'], IMH: ['I&M Group', 'imbankgroup.com'], JUB: ['Jubilee Holdings', 'jubileeinsurance.com'],
    KAPC: ['Kapchorua Tea Kenya', 'williamsontea.com'], KCB: ['KCB Group', 'kcbgroup.com'], KEGN: ['KenGen', 'kengen.co.ke'],
    KNRE: ['Kenya Re', 'kenyare.co.ke'], KPC: ['Kenya Pipeline Company', 'kpc.co.ke'], KPLC: ['Kenya Power', 'kplc.co.ke'],
    KQ: ['Kenya Airways', 'kenya-airways.com'], KUKZ: ['Kakuzi', 'kakuzi.co.ke'], KURV: ['Kurwitu Ventures', ''],
    LBTY: ['Liberty Kenya Holdings', 'libertykenya.co.ke'], LIMT: ['Limuru Tea', ''], LKL: ['Longhorn Publishers', 'longhornpublishers.com'],
    NBV: ['Nairobi Business Ventures', ''], NCBA: ['NCBA Group', 'ncbagroup.com'], NMG: ['Nation Media Group', 'nationmedia.com'],
    NSE: ['Nairobi Securities Exchange', 'nse.co.ke'], OCH: ['Olympia Capital Holdings', ''], PORT: ['East African Portland Cement', 'eapcc.co.ke'],
    QMRT: ['Quickmart', 'quickmart.co.ke'], SASN: ['Sasini', 'sasini.co.ke'], SBIC: ['Stanbic Holdings', 'stanbicbank.co.ke'],
    SCAN: ['WPP Scangroup', 'wpp-scangroup.com'], SCBK: ['Standard Chartered Kenya', 'sc.com'], SCOM: ['Safaricom', 'safaricom.co.ke'],
    SGL: ['Standard Group', 'standardmedia.co.ke'], SKL: ['Shri Krishana Overseas', ''], SLAM: ['Sanlam Kenya', 'sanlam.co.ke'],
    SMER: ['Sameer Africa', 'sameerafrica.com'], SMWF: ['Satrix MSCI World Feeder ETF', 'satrix.co.za'], TOTL: ['TotalEnergies Marketing Kenya', 'totalenergies.co.ke'],
    TPSE: ['TPS Eastern Africa (Serena)', 'serenahotels.com'], TRFC: ['TRIFIC Green USD I-REIT', ''], TCL: ['TransCentury', ''], ALP: ['ALP Industrial REIT', ''], WSAB: ['Wall Street Africa Banking ETF', ''], DNTE: ['Dangote GDR', ''], UCHM: ['Uchumi Supermarkets', ''],
    UMME: ['Umeme', 'umeme.co.ug'], UNGA: ['Unga Group', 'ungagroup.com'], WTK: ['Williamson Tea Kenya', 'williamsontea.com'],
    BAMB: ['Bamburi Cement', 'bamburicement.com'], DCON: ['Deacons East Africa', ''], XPRS: ['Express Kenya', ''], HBE: ['Homeboyz Entertainment', ''],
    ARM: ['ARM Cement', ''], CABL: ['East African Cables', 'eacables.com'], MSC: ['Mumias Sugar', ''],
    ILAM: ['ILAM Fahari I-REIT', 'ilamafrica.com'], LAPR: ['Laptrust Imara I-REIT', 'laptrust.org'],
  };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hue = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
  const key = (sym) => String(sym || '').toUpperCase().replace(/\.(NR|KE)$/, '').trim();

  const name = (sym) => CO[key(sym)]?.[0] || '';
  const domain = (sym) => CO[key(sym)]?.[1] || '';
  /** <span class="tlogo"> with initials underneath and the icon on top (removed if it fails). */
  function logo(sym, size = 22) {
    const k = key(sym); const d = domain(k);
    const ini = k.replace(/[^A-Z0-9]/g, '').slice(0, k.length > 3 ? 2 : 3) || '?';
    const img = d ? `<img data-tlogo alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="https://www.google.com/s2/favicons?domain=${encodeURIComponent(d)}&amp;sz=64">` : '';
    return `<span class="tlogo" style="--s:${size}px;--h:${hue(k)}" aria-hidden="true"><i>${esc(ini)}</i>${img}</span>`;
  }
  // Google answers unknown sites with a 16 px globe; treat that like a failed load.
  function check(img) {
    if (img.dataset.w) return; img.dataset.w = '1';
    const off = () => img.remove();
    const test = () => { if (!img.naturalWidth || img.naturalWidth <= 16) off(); else img.classList.add('ok'); };
    img.addEventListener('error', off); img.addEventListener('load', test);
    if (img.complete) test();
  }
  const wire = (root = document) => root.querySelectorAll('img[data-tlogo]').forEach(check);
  if ('MutationObserver' in window) new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches?.('img[data-tlogo]')) check(n); else if (n.querySelector) wire(n); } }).observe(document.documentElement, { childList: true, subtree: true });
  window.MPLogos = { logo, name, domain, wire };
})();
