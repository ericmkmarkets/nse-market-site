/* Market Pulse portfolio engine: statement parsing, ticker matching and P/L maths.
   Pure functions, no DOM. Used by portfolio.js in the browser and by test/portfolio-test.mjs in Node. */
(function (root) {
  'use strict';

  // ---------- brokers (NSE trading participants + Ziidi) ----------
  // Logos are the firms' own site icons, loaded at view time from Google's favicon service.
  const BROKERS = [
    { id: 'aib-axys', name: 'AIB-AXYS Africa', domain: 'aib-axysafrica.com', color: '#0B2D6B' },
    { id: 'ziidi', name: 'Ziidi Trader (M-PESA)', domain: 'safaricom.co.ke', color: '#3BB54A' },
    { id: 'abc', name: 'ABC Capital', domain: 'abccapital.co.ke', color: '#B5121B' },
    { id: 'absa', name: 'Absa Securities', domain: 'absabank.co.ke', color: '#DC0032' },
    { id: 'capital-a', name: 'Capital A Investment Bank', domain: 'caib.co.ke', color: '#1C3F94' },
    { id: 'cinemark', name: 'Cinemark Investment Bank', domain: 'cinemarkinvestmentbank.com', color: '#5B2C83' },
    { id: 'dry', name: 'Dry Associates', domain: 'dryassociates.com', color: '#0E6E5C' },
    { id: 'dyer', name: 'Dyer & Blair Investment Bank', domain: 'dyerandblair.com', color: '#0C2340' },
    { id: 'efg', name: 'EFG Hermes Kenya', domain: 'efg-hermes.com', color: '#002855' },
    { id: 'equity', name: 'Equity Investment Bank', domain: 'equitybankgroup.com', color: '#A32A29' },
    { id: 'faida', name: 'Faida Investment Bank', domain: 'fib.co.ke', color: '#E87722' },
    { id: 'drummond', name: 'Francis Drummond & Co', domain: 'drummond.co.ke', color: '#2E3B4E' },
    { id: 'genghis', name: 'Genghis Capital', domain: 'genghis-capital.com', color: '#C8102E' },
    { id: 'green-margin', name: 'Green Margin Capital', domain: 'greenmargincapital.com', color: '#2E7D32' },
    { id: 'investcent', name: 'Investcent Investment Bank', domain: 'investcent.co', color: '#283593' },
    { id: 'kcb', name: 'KCB Investment Bank', domain: 'kcbgroup.com', color: '#00A651' },
    { id: 'kestrel', name: 'Kestrel Capital', domain: 'kestrelcapital.com', color: '#13294B' },
    { id: 'kingdom', name: 'Kingdom Securities', domain: 'kingdomsecurities.co.ke', color: '#00843D' },
    { id: 'ncba', name: 'NCBA Investment Bank', domain: 'ncbagroup.com', color: '#7A2E8E' },
    { id: 'oms', name: 'OMS Africa', domain: 'omsafrica.co.ke', color: '#004B87' },
    { id: 'pergamon', name: 'Pergamon Investment Bank', domain: 'pib.africa', color: '#0D3B66' },
    { id: 'rencap', name: 'Renaissance Capital', domain: 'rencap.com', color: '#1D1D1B' },
    { id: 'rock', name: 'Rock Investment Bank', domain: 'rib.co.ke', color: '#37474F' },
    { id: 'sbg', name: 'SBG Securities (Stanbic)', domain: 'sbgsecurities.co.ke', color: '#0033A1' },
    { id: 'sib', name: 'Standard Investment Bank', domain: 'sib.co.ke', color: '#003A70' },
    { id: 'sterling', name: 'Sterling Capital', domain: 'sterlingib.com', color: '#8B6D2F' },
    { id: 'suntra', name: 'Suntra Investment Bank', domain: 'suntra.co.ke', color: '#F2A900' },
    { id: 'victoria', name: 'Victoria Wealth Management', domain: 'victoriabank.co.ke', color: '#6A1B9A' },
    // Apps and newer licensees that place NSE orders for retail clients
    { id: 'hisa', name: 'Hisa (app)', domain: 'hisa.co', color: '#0F9D58' },
    { id: 'pandapanda', name: 'PandaPanda (US shares)', domain: 'pandapanda.app', color: '#111827' },
    { id: 'dosikaa', name: 'Dosikaa (app)', domain: 'dosikaa.com', color: '#1565C0' },
    { id: 'fintrust', name: 'Fintrust Securities', domain: 'fintrust.co.ke', color: '#0B4F6C' },
  ];
  const brokerById = (id) => BROKERS.find((b) => b.id === id) || { id, name: String(id || 'Unknown broker').replace(/^custom:/, ''), domain: '', color: '#5A544B' };

  // ---------- NSE company name -> ticker (order matters: specific before generic) ----------
  const NAME_TO_TICKER = [
    [/KENYA\s*RE(\b|-)|KENYA REINSURANCE/, 'KNRE'], [/KENYA POWER|KENYA POWER & LIGHTING|KPLC/, 'KPLC'],
    [/KENGEN|KENYA ELECTRICITY GENERATING/, 'KEGN'], [/KENYA AIRWAYS/, 'KQ'], [/KENYA ORCHARDS/, 'ORCH'],
    [/KENYA COMMERCIAL BANK|KCB GROUP|^KCB\b/, 'KCB'], [/SAFARICOM/, 'SCOM'], [/EQUITY (BANK|GROUP)/, 'EQTY'],
    [/BRITISH AMERICAN TOBACCO|^BAT\b/, 'BAT'], [/NCBA/, 'NCBA'], [/HOME AFRIKA/, 'HAFR'],
    [/FTG HOLDINGS|FLAME TREE/, 'FTGH'], [/CIC INSURANCE/, 'CIC'], [/WILLIAMSON TEA/, 'WTK'],
    [/ABSA BANK|BARCLAYS BANK OF KENYA/, 'ABSA'], [/CO-?OPERATIVE BANK/, 'COOP'], [/LIBERTY KENYA/, 'LBTY'],
    [/EAST AFRICAN BREWERIES|^EABL\b/, 'EABL'], [/STANBIC/, 'SBIC'], [/STANDARD CHARTERED/, 'SCBK'],
    [/I\s*&\s*M (GROUP|HOLDINGS|BANK)/, 'IMH'], [/DIAMOND TRUST/, 'DTK'], [/HF GROUP|HOUSING FINANCE/, 'HFCB'], [/FAMILY BANK/, 'FMLY'], [/KENYA PIPELINE/, 'KPC'], [/QUICK\s*MART/, 'QMRT'],
    [/JUBILEE/, 'JUB'], [/BRITAM/, 'BRIT'], [/SANLAM/, 'SLAM'], [/CENTUM/, 'CTUM'], [/NATION MEDIA/, 'NMG'],
    [/KAKUZI/, 'KUKZ'], [/SASINI/, 'SASN'], [/KAPCHORUA/, 'KAPC'], [/LIMURU TEA/, 'LIMT'], [/EAAGADS/, 'EGAD'],
    [/BAMBURI/, 'BAMB'], [/(EAST AFRICAN|E\.?A\.?) PORTLAND/, 'PORT'], [/CROWN PAINTS/, 'CRWN'], [/CARBACID/, 'CARB'],
    [/BOC KENYA/, 'BOC'], [/EAST AFRICAN CABLES/, 'CABL'], [/TOTAL\s*ENERGIES|TOTAL KENYA/, 'TOTL'], [/UMEME/, 'UMME'],
    [/NAIROBI SECURITIES EXCHANGE|^NSE PLC/, 'NSE'], [/TPS EASTERN|SERENA/, 'TPSE'], [/SCANGROUP/, 'SCAN'],
    [/STANDARD GROUP/, 'SGL'], [/LONGHORN/, 'LKL'], [/UNGA GROUP/, 'UNGA'], [/EVEREADY/, 'EVRD'],
    [/CAR (&|AND) GENERAL/, 'CGEN'], [/SAMEER/, 'SMER'], [/OLYMPIA CAPITAL/, 'OCH'], [/TRANS-?CENTURY/, 'TCL'],
    [/HOMEBOYZ/, 'HBE'], [/EXPRESS KENYA/, 'XPRS'], [/KURWITU/, 'KURV'], [/NAIROBI BUSINESS VENTURES/, 'NBV'],
    [/BK GROUP/, 'BKG'], [/UCHUMI/, 'UCHM'], [/DEACONS/, 'DCON'], [/SHRI KRISHANA/, 'SKL'],
    [/AFRICA MEGA AGRICORP/, 'AMAC'], [/LAPTRUST/, 'LAPR'], [/FAHARI/, 'FAHR'], [/NEW\s*GOLD/, 'GLD'],
  ];
  const cleanName = (s) => String(s || '').toUpperCase().replace(/\s+ORD\.?\s+[\d.]+$/, '').replace(/\s+/g, ' ').trim();
  /* US shares and funds (Hisa, PandaPanda) are kept as "US:AAPL", so they never clash with an NSE ticker.
     Every amount is stored in shillings; the dollar price and the rate paid are kept in the note. */
  const US_RE = /^(?:US|NYSE|NASDAQ|NYSEARCA|AMEX)\s*:\s*([A-Z]{1,5}(?:[.\-][A-Z])?)$/;
  const isUS = (s) => /^US:/.test(String(s || ''));
  const usTicker = (s) => String(s || '').replace(/^US:/, '');
  const usNote = (usd, rate, note = '') => `USD ${+(+usd).toFixed(4)} × ${+(+rate).toFixed(4)}${note ? ` · ${note}` : ''}`;
  function parseUsNote(note) { const m = /^USD ([\d.]+) × ([\d.]+)(?: · (.*))?$/.exec(String(note || '')); return m && +m[1] > 0 && +m[2] > 0 ? { usd: +m[1], rate: +m[2], note: m[3] || '' } : null; }

  // Returns a ticker, or the cleaned company name when the name is not recognised.
  function resolveTicker(name, liveSymbols) {
    const n = cleanName(name);
    if (!n) return '';
    const us = US_RE.exec(n); if (us) return `US:${us[1].replace('-', '.')}`;
    if (liveSymbols && liveSymbols.has(n)) return n;
    for (const [re, t] of NAME_TO_TICKER) if (re.test(n)) return t;
    if (/^[A-Z0-9]{2,6}$/.test(n)) return n;
    return n;
  }
  const titleCase = (s) => cleanName(s).toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\b(Ltd|Plc)\b/gi, (m) => m.toUpperCase() === 'PLC' ? 'PLC' : 'Ltd').replace(/\bKcb\b/, 'KCB').replace(/\bNcba\b/, 'NCBA').replace(/\bCic\b/, 'CIC').replace(/\bFtg\b/, 'FTG').replace(/\bAbsa\b/, 'ABSA');

  // ---------- CSV ----------
  function parseCSV(text) {
    const s = String(text || '').replace(/^\uFEFF/, '');
    const rows = []; let row = []; let f = ''; let q = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (q) {
        if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
      else f += c;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    return rows.filter((r) => r.some((x) => String(x).trim() !== ''));
  }
  const num = (x) => { if (x === null || x === undefined) return 0; const s = String(x).replace(/[,\s]|KES|KSH|KShs?/gi, '').replace(/(Cr|Dr)$/i, ''); if (s === '' || s === '-') return 0; const v = parseFloat(s.startsWith('.') ? '0' + s : s); return Number.isFinite(v) ? v : 0; };
  const r2 = (x) => Math.round(x * 100) / 100;
  const MON = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
  // "20-Jan-2026", "2026-01-20", "20/01/2026" (day first, Kenyan style) -> "2026-01-20"
  /** A day that exists: 30 February and month 13 give ''. */
  function parseDate(x) { const d = readDate(x); const t = d ? Date.parse(`${d}T00:00:00Z`) : NaN; return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d ? d : ''; }
  function readDate(x) {
    const s = String(x || '').trim();
    let m = /^(\d{1,2})[-\s/]([A-Za-z]{3})[A-Za-z]*[-\s/](\d{2,4})$/.exec(s);
    if (m && MON[m[2].toUpperCase()]) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${String(MON[m[2].toUpperCase()]).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
    if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(s);
    if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return '';
  }

  // ---------- statement parsers ----------
  // AIB-AXYS "statement-equity" CSV: Date, Type, Cheque/Deposit No., Voucher Ref. No., Particulars, Quantity, Price, Debit, Credit, Balance
  function parseAxys(rows, { today = isoToday() } = {}) {
    const hi = rows.findIndex((r) => r.some((c) => /particulars/i.test(c)) && r.some((c) => /voucher/i.test(c)));
    if (hi < 0) return null;
    const H = rows[hi].map((c) => c.trim().toLowerCase());
    const col = (re) => H.findIndex((c) => re.test(c));
    const C = { date: col(/^date/), type: col(/^type/), chq: col(/cheque|deposit no/), ref: col(/voucher/), part: col(/particulars/), qty: col(/quantity|qty/), price: col(/price/), dr: col(/debit/), cr: col(/credit/), bal: col(/balance/) };
    const txns = []; const warnings = []; let opening = null; let closing = null; let seq = 0;
    for (const r of rows.slice(hi + 1)) {
      const part = (r[C.part] || '').trim(); const type = (r[C.type] || '').trim().toLowerCase();
      const dr = num(r[C.dr]); const cr = num(r[C.cr]); const qty = num(r[C.qty]); const price = num(r[C.price]);
      const ref = (r[C.ref] || r[C.chq] || '').trim() || null; const date = parseDate(r[C.date]);
      if (/opening balance/i.test(part)) {
        const m = /(\d{2}-\d{2}-\d{4})/.exec(part); opening = { date: m ? m[1].split('-').reverse().join('-') : '', amount: cr - dr };
        if (Math.abs(cr - dr) > 0.004) txns.push({ date: opening.date || date, kind: cr > dr ? 'deposit' : 'withdrawal', amount: r2(Math.abs(cr - dr)), ref: 'OPENING', note: 'Opening balance', seq: seq++ });
        continue;
      }
      if (!date) { if (readDate(r[C.date])) warnings.push(`Left out a line: the date ${String(r[C.date]).trim()} does not exist`); continue; }
      if (date > today) { warnings.push(`Left out a line: ${date} is in the future`); continue; }
      if (C.bal >= 0 && r[C.bal]) closing = (/dr$/i.test(String(r[C.bal]).trim()) ? -1 : 1) * num(r[C.bal]);
      const base = { date, ref, seq: seq++ };
      if (type === 'purchase' || type === 'buy') {
        const gross = qty * price; txns.push({ ...base, kind: 'buy', name: titleCase(part), rawName: part, qty, price, amount: r2(dr), fees: r2(Math.max(0, dr - gross)) });
      } else if (type === 'sale' || type === 'sell') {
        const gross = qty * price; txns.push({ ...base, kind: 'sell', name: titleCase(part), rawName: part, qty, price, amount: r2(cr), fees: r2(Math.max(0, gross - cr)) });
      } else if (/dividend/i.test(type) || /dividend/i.test(part)) {
        const m = /dividend\s+(?:from|on|for)?\s*([A-Z&.\- ]{3,})/i.exec(part);
        txns.push({ ...base, kind: cr >= dr ? 'dividend' : 'fee', name: m ? titleCase(m[1]) : '', rawName: m ? m[1] : '', amount: r2(Math.abs(cr - dr)), note: part });
      } else if (type === 'receipt' || type === 'deposit') {
        txns.push({ ...base, kind: cr >= dr ? 'deposit' : 'withdrawal', amount: r2(Math.abs(cr - dr)), note: /mpesa/i.test(part) ? 'M-PESA deposit' : part.slice(0, 80) });
      } else if (type === 'payment' || type === 'withdrawal') {
        const charge = /^\s*gross transaction charges/i.test(part);
        txns.push({ ...base, kind: charge ? 'fee' : (dr >= cr ? 'withdrawal' : 'deposit'), amount: r2(Math.abs(dr - cr)), ref: ref && charge ? ref + '-FEE' : ref, note: charge ? 'Withdrawal charge' : 'Withdrawal to client' });
      } else {
        // Journals: maintenance fees (debit), referral credits and other adjustments (credit)
        if (dr > 0 && cr === 0) txns.push({ ...base, kind: 'fee', amount: r2(dr), note: /maintenance/i.test(part) ? 'Account maintenance fee' : part.slice(0, 80) });
        else if (cr > 0 && dr === 0) txns.push({ ...base, kind: 'income', amount: r2(cr), note: /ref+e?r+al/i.test(part) ? 'Referral credit' : part.slice(0, 80) });
        else if (dr || cr) warnings.push(`Skipped a ${type || 'journal'} line on ${date}: ${part.slice(0, 60)}`);
      }
    }
    return { format: 'AIB-AXYS statement', txns, warnings, closing };
  }

  // Generic template: date,type,symbol,quantity,price,fees,amount,ref,note  (type = deposit|withdrawal|buy|sell|fee|dividend|income)
  const TEMPLATE_HEAD = ['date', 'type', 'symbol', 'quantity', 'price', 'fees', 'amount', 'ref', 'note', 'currency', 'rate', 'broker'];
  const noteBroker = (note) => { const b = BROKERS.find((x) => note === x.name || note.startsWith(`${x.name} · `)); return b ? [b.id, note.slice(b.name.length).replace(/^ · /, '')] : null; }; // files exported before there was a broker column
  const brokerId = (x) => { const n = String(x || '').trim(); if (!n) return ''; const b = BROKERS.find((q) => q.id === n.toLowerCase() || q.name.toLowerCase() === n.toLowerCase()); return b ? b.id : `custom:${n.replace(/^custom:/, '').slice(0, 60)}`; };
  function parseGeneric(rows, { usdRate, today = isoToday() } = {}) {
    const H = rows[0].map((c) => c.trim().toLowerCase());
    if (!H.includes('date') || !H.includes('type')) return null;
    const g = (r, k) => { const i = H.indexOf(k); return i < 0 ? '' : (r[i] || '').trim(); };
    const txns = []; const warnings = []; let seq = 0;
    for (const r of rows.slice(1)) {
      const date = parseDate(g(r, 'date')); let kind = g(r, 'type').toLowerCase();
      kind = { purchase: 'buy', sale: 'sell', receipt: 'deposit', payment: 'withdrawal', charge: 'fee', interest: 'income' }[kind] || kind;
      const skip = (why) => { warnings.push(`Skipped row ${seq + 2}: ${why}`); seq++; }; const trade = kind === 'buy' || kind === 'sell';
      if (!date) { skip(readDate(g(r, 'date')) ? `the date ${g(r, 'date')} does not exist` : 'unknown date or type'); continue; }
      if (!KINDS.includes(kind)) { skip('unknown date or type'); continue; }
      if (date > today) { skip(`${date} is in the future`); continue; }
      const qty = num(g(r, 'quantity')); const price = num(g(r, 'price')); const fees = num(g(r, 'fees')); const free = kind === 'buy' && qty > 0 && price === 0 && /^0(\.0*)?$/.test(g(r, 'price')) && !num(g(r, 'amount')); // bonus shares
      if (qty < 0 || (trade && !(qty > 0))) { skip('the quantity must be more than zero'); continue; }
      if (price < 0 || (trade && !(price > 0) && !free)) { skip('the price must be more than zero'); continue; }
      if (fees < 0) { skip('the fees are below zero'); continue; }
      if (trade && !g(r, 'symbol')) { skip('it does not say which share'); continue; }
      if (!trade && !num(g(r, 'amount'))) { skip('it has no amount'); continue; }
      let amount = num(g(r, 'amount'));
      if (!amount && (kind === 'buy' || kind === 'sell')) amount = kind === 'buy' ? qty * price + fees : qty * price - fees;
      let sym = g(r, 'symbol'); let note = g(r, 'note'); let k = 1; let brk = brokerId(g(r, 'broker')); if (!H.includes('broker') && noteBroker(note)) [brk, note] = noteBroker(note);
      const cur = g(r, 'currency').toUpperCase(); const us = US_RE.test(cleanName(sym));
      if (cur === 'USD' || (us && cur !== 'KES')) { // dollars become shillings at the rate given, or the Central Bank's for that day
        k = num(g(r, 'rate')) || (usdRate ? usdRate(date) : 0) || 0;
        if (!(k > 0)) { warnings.push(`Skipped row ${seq + 2}: it is in dollars, so it needs the KES per USD rate`); seq++; continue; }
        if (sym && !us) sym = `US:${sym.trim().toUpperCase()}`;
        note = price ? usNote(price, k, note) : note;
      } else if (cur && cur !== 'KES') { warnings.push(`Skipped row ${seq + 2}: ${cur} is not supported, only KES and USD`); seq++; continue; }
      txns.push({ date, kind, name: us || k !== 1 ? usTicker(resolveTicker(sym)) : sym, rawName: sym, qty, price: k === 1 ? price : +(price * k).toFixed(4), fees: r2(fees * k), amount: r2(Math.abs(amount) * k), ref: g(r, 'ref') || null, note, ...(brk ? { broker: brk } : {}), seq: seq++ });
    }
    return { format: 'Market Pulse template', txns, warnings };
  }

  function parseStatement(text, liveSymbols, opts) {
    const rows = parseCSV(text);
    if (!rows.length) return { error: 'The file is empty.' };
    const out = parseAxys(rows, opts) || parseGeneric(rows, opts);
    if (!out) return { error: 'This file does not look like a broker statement or the Market Pulse template. Export your statement as CSV, or use the template.' };
    for (const t of out.txns) if (t.rawName !== undefined && (t.kind === 'buy' || t.kind === 'sell' || t.kind === 'dividend') && t.rawName) t.symbol = resolveTicker(t.rawName, liveSymbols);
    out.check = checkStatement(out);
    return out;
  }
  // ---------- the same row twice ----------
  const says = (t, who) => [t.date, t.kind, who, +(+t.qty || 0).toFixed(4), +(+t.price || 0).toFixed(4), r2(+t.amount || 0), r2(+t.fees || 0)].join('|');
  const hash = (s) => { let a = 0x811c9dc5, b = 0x1505; for (let i = 0; i < s.length; i++) { a = Math.imul(a ^ s.charCodeAt(i), 0x01000193) >>> 0; b = (Math.imul(b, 33) + s.charCodeAt(i)) >>> 0; } return a.toString(36) + b.toString(36); };
  /* Rows without a reference of their own get one made from what they say (two equal rows in one file: #1 and #2), so
     the store recognises them when the file is imported again. saved = transactions already there; those without a
     reference (from before this rule) are matched by content. Returns { rows to add, known = left out here }. */
  function withRefs(txns, saved = []) {
    const old = new Map(); for (const t of saved) if (!t.ref) { const e = { used: false }; for (const w of new Set([cleanName(t.name), t.symbol || ''])) { const k = `${t.broker}|${says(t, w)}`; (old.get(k) || old.set(k, []).get(k)).push(e); } }
    const n = new Map(); const rows = []; let known = 0;
    for (const t of txns) {
      if (t.ref) { rows.push(t); continue; }
      const who = cleanName(t.name) || t.symbol || ''; const e = [who, t.symbol || ''].flatMap((w) => old.get(`${t.broker}|${says(t, w)}`) || []).find((x) => !x.used);
      const k = `${t.broker}|${says(t, who)}`; const i = (n.get(k) || 0) + 1; n.set(k, i);
      if (e) { e.used = true; known++; continue; }
      rows.push({ ...t, ref: `auto:${hash(says(t, who))}#${i}` });
    }
    return { rows, known };
  }
  /** The account as a file parseGeneric() reads back without loss. */
  function exportCsv(txns) {
    const q = (v) => (/[",\n\r]/.test(String(v ?? '')) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? '')); const trade = (t) => t.kind === 'buy' || t.kind === 'sell';
    return `${TEMPLATE_HEAD.join(',')}\n${sortTx(txns).map((t) => [t.date, t.kind, t.symbol || t.name || '', t.qty || '', trade(t) ? +t.price || 0 : t.price || '', t.fees || '', t.amount, t.ref || '', t.note || '', 'KES', '', brokerById(t.broker).name].map(q).join(',')).join('\n')}\n`;
  }

  // Rebuild the cash balance from the parsed lines and compare with the statement's own closing balance.
  function checkStatement(p) {
    let cash = 0;
    for (const t of p.txns) cash += cashEffect(t);
    return { cash: r2(cash), closing: p.closing ?? null, ok: p.closing === undefined || p.closing === null ? null : Math.abs(cash - p.closing) < 0.06 };
  }

  // ---------- portfolio maths ----------
  const KINDS = ['deposit', 'withdrawal', 'buy', 'sell', 'fee', 'income', 'dividend'];
  const ORDER = { deposit: 0, income: 1, dividend: 2, buy: 3, sell: 4, fee: 5, withdrawal: 6 };
  function cashEffect(t) {
    const a = +t.amount || 0;
    return t.kind === 'deposit' || t.kind === 'sell' || t.kind === 'income' || t.kind === 'dividend' ? a : -a;
  }
  /* By day; within a day money and buys come first. Shares sold and bought back on one day follow the order of the
     statement, unless that would sell more than was held (some statements list the sales first). */
  function sortTx(txns) {
    const l = [...txns].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) || (ORDER[a.kind] - ORDER[b.kind]) || ((a.seq ?? 0) - (b.seq ?? 0)));
    const held = new Map(); const key = (t) => `${t.broker || ''}|${t.symbol || cleanName(t.name)}`; const step = (q, t) => q + (t.kind === 'buy' ? 1 : -1) * (+t.qty || 0);
    for (let i = 0; i < l.length;) {
      let j = i; const day = new Map(); for (; j < l.length && l[j].date === l[i].date; j++) if (l[j].kind === 'buy' || l[j].kind === 'sell') { const k = key(l[j]); (day.get(k) || day.set(k, []).get(k)).push(j); }
      for (const [k, at] of day) {
        const rows = at.map((x) => l[x]); const q0 = held.get(k) || 0; held.set(k, rows.reduce(step, q0));
        if (!rows.some((t) => t.kind === 'sell') || !rows.some((t) => t.kind === 'buy') || !rows.every((t) => t.source === 'statement')) continue;
        const by = [...rows].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0)); let q = q0; if (new Set(by.map((t) => t.seq)).size === by.length && by.every((t) => (q = step(q, t)) > -1e-9)) at.forEach((x, n) => { l[x] = by[n]; });
      }
      i = j;
    }
    return l;
  }

  /* Brokers that hold no cash for the client: Ziidi Trader pays for buys straight from M-PESA and sends sale
     proceeds back to it. Every cash movement there is money in or out of the portfolio, and its cash stays 0.
     Other brokers keep a cash balance (the "trading space") that deposits fill and withdrawals empty. */
  const DIRECT_CASH = new Set(['ziidi']);
  /* A dividend usually goes straight to the owner's bank or M-PESA, not to the broker. Those worked out from the
     calendar (auto) and those recorded with the note "Paid to M-PESA or bank" are money out, not trading space. */
  const PAID_OUT = /^paid to (m-?pesa|bank)/i;
  const paidOut = (t) => t.kind === 'dividend' && (!!t.auto || PAID_OUT.test(t.note || ''));
  /* One transaction's effect: { cash, flow }. flow = money into (+) or out of (-) the portfolio. */
  function moneyMove(t) {
    const e = cashEffect(t);
    if (paidOut(t)) return { cash: 0, flow: -e };
    if (DIRECT_CASH.has(t.broker)) return { cash: 0, flow: t.kind === 'deposit' || t.kind === 'withdrawal' ? 0 : -e };
    return { cash: e, flow: t.kind === 'deposit' ? +t.amount || 0 : t.kind === 'withdrawal' ? -(+t.amount || 0) : 0 };
  }

  // ---------- trading costs ----------
  /* What one NSE equity trade costs, as % of the deal value (shares x price), plus stamp duty.
     Statutory levies are the same at every broker; only brokerage differs.
     CDSC levy goes from 0.08% to 0.12% on 1 Jan 2027 (Legal Notice 197 of 2025). */
  const CDSC_RISE = '2027-01-01', CDSC_MORE = 0.04; // % of value
  function levies(date) {
    const cdsc = (date || isoToday()) >= CDSC_RISE ? 0.12 : 0.08;
    const parts = { 'NSE levy': 0.12, 'CMA levy': 0.12, 'CDSC levy': cdsc, 'Investor compensation fund': 0.01, 'CDSC guarantee fund': 0.01 };
    return { parts, total: Object.values(parts).reduce((a, b) => a + b, 0) };
  }
  // Stamp duty on the contract note: KES 2 per KES 10,000 (or part) of deal value.
  const stampDuty = (value) => (value > 0 ? 2 * Math.ceil(value / 10000) : 0);
  /* Brokerage by broker. basis: 'fitted' = worked out from real contract notes, 'published' = the firm's or a
     review site's published rate, 'cap' = regulatory maximum (used when the firm publishes no retail rate). */
  const CAP = { brokerage: (v) => (v <= 100000 ? 1.76 : 1.5), basis: 'cap', src: 'Regulatory maximum: 1.76% up to KES 100,000, negotiable (≤1.5%) above. Edit it to your contract-note rate.' };
  const FEE_SCHEDULES = {
    'aib-axys': { brokerage: 1.30, basis: 'fitted', src: 'AIB-AXYS: 1.30% brokerage + levies + KES 2 stamp duty, worked out from AIB-AXYS contract notes (2026).' },
    ziidi: { brokerage: 1.14, basis: 'published', src: 'Ziidi Trader (M-PESA): 1.14% brokerage + levies + stamp duty (kenyammfcalculator.co.ke, Sep 2026).' },
    hisa: { allIn: 1.0, basis: 'published', src: 'Hisa: flat 1% on every trade in every market (hisa.co, Dec 2026). A review also mentions a margin of about 1.5% when shillings become dollars; that sits in the rate, so type the rate the app gave you.' },
    pandapanda: { allIn: 2.0, basis: 'published', src: 'PandaPanda Basic: the first 3 investments of a month are free, then 2%, and about 3% inside the dollar rate. Panda Plus: 10 free, then 1%, and about 1.5% in the rate (pandapanda.app/pricing, Aug 2026). Type 0 as the fee for a free one.' },
  };
  const feeSchedule = (brokerId, custom) => {
    const c = custom && custom[brokerId];
    if (c && (isNum(c.brokerage) || isNum(c.allIn))) return { ...c, basis: 'yours', src: 'Your own rate.' };
    return FEE_SCHEDULES[brokerId] || CAP;
  };
  /* Estimated cost of one trade. fit (from fitFees) wins over the schedule because it is what this
     client actually paid. Returns { total, brokerage, levies, stamp, pct }. */
  function estimateFee(brokerId, value, date, { custom, fit } = {}) {
    value = Math.abs(+value || 0); date ||= isoToday();
    if (!value) return { total: 0, brokerage: 0, levies: 0, stamp: 0, pct: 0, basis: 'none' };
    const L = levies(date);
    if (fit && fit.ok) { const t = fit.fixed + fit.pct / 100 * value + (date >= CDSC_RISE ? CDSC_MORE / 100 * value : 0); return { total: r2(t), brokerage: null, levies: r2(L.total / 100 * value), stamp: stampDuty(value), pct: t / value * 100, basis: 'fitted', src: fit.src }; }
    const sch = feeSchedule(brokerId, custom);
    if (isNum(sch.allIn)) { const t = sch.allIn / 100 * value; return { total: r2(t), brokerage: r2(t), levies: 0, stamp: 0, pct: sch.allIn, basis: sch.basis, src: sch.src }; }
    const bp = typeof sch.brokerage === 'function' ? sch.brokerage(value) : sch.brokerage;
    const b = bp / 100 * value, l = L.total / 100 * value, st = stampDuty(value);
    return { total: r2(b + l + st), brokerage: r2(b), levies: r2(l), stamp: st, pct: (b + l + st) / value * 100, basis: sch.basis, src: sch.src };
  }
  /* Learn a broker's real charges from the client's own trades: fee = fixed + pct% x value (least squares).
     Needs 4+ trades with fees and a spread of sizes; ok only if every trade is within max(KES 0.5, 3%). */
  function fitFees(txns) {
    const out = {};
    const by = new Map();
    for (const t of txns) { if ((t.kind !== 'buy' && t.kind !== 'sell') || !(+t.fees > 0) || !(+t.qty > 0) || !(+t.price > 0)) continue; const b = t.broker || ''; (by.get(b) || by.set(b, []).get(b)).push({ v: +t.qty * +t.price, f: +t.fees - (t.date >= CDSC_RISE ? CDSC_MORE / 100 * t.qty * t.price : 0), d: t.date }); } // at the levy of 2026; estimateFee adds the rise
    for (const [b, pts] of by) {
      const n = pts.length; if (n < 4) continue;
      const sx = pts.reduce((a, p) => a + p.v, 0), sy = pts.reduce((a, p) => a + p.f, 0), sxx = pts.reduce((a, p) => a + p.v * p.v, 0), sxy = pts.reduce((a, p) => a + p.v * p.f, 0);
      const den = n * sxx - sx * sx; if (den <= 0 || Math.max(...pts.map((p) => p.v)) < 2 * Math.min(...pts.map((p) => p.v))) continue;
      let slope = (n * sxy - sx * sy) / den, fixed = (sy - slope * sx) / n;
      if (fixed < 0) { fixed = 0; slope = sxy / sxx; }
      const err = Math.max(...pts.map((p) => Math.abs(p.f - (fixed + slope * p.v))));
      const ok = pts.every((p) => Math.abs(p.f - (fixed + slope * p.v)) <= Math.max(0.5, p.f * 0.03));
      const pct = slope * 100; const lev = levies('2026-12-31').total;
      out[b] = { ok, n, pct: +pct.toFixed(4), fixed: +fixed.toFixed(2), maxErr: r2(err), brokerage: +(pct - lev).toFixed(2),
        src: `From your ${n} trades: ${pct.toFixed(2)}% of value + KES ${fixed.toFixed(2)} per trade (within KES ${err.toFixed(2)}).` };
    }
    return out;
  }

  /** KES for one unit of a foreign currency at the latest Central Bank rate (the bank quotes some the other way round). */
  const kesRate = (rows, cur) => { const q = (rows || []).find((x) => x.code === cur); return q ? (/^KES\s*\//.test(q.name || '') || ['UGX', 'TZS', 'RWF', 'BIF'].includes(cur) ? 1 / q.rate : q.rate) : null; };
  /** Prices for compute(): the NSE rows, and US shares (data/us.json) as New York price in dollars x the Central Bank rate. */
  function quoteMap(equities, us, usd) {
    const m = new Map((equities?.rows || []).map((r) => [r.s, r]));
    if (us?.rows && usd) for (const [s, q] of Object.entries(us.rows)) m.set(`US:${s}`, { s: `US:${s}`, n: q.n, p: q.p * usd, c: q.prev ? (q.p - q.prev) * usd : null, pc: q.prev ? q.prev * usd : null, pct: q.prev ? (q.p / q.prev - 1) * 100 : null, sec: 'US shares', usd: q.p });
    return m;
  }
  /* quotes: Map symbol -> { p, c, pc, pct, sec, h:[closes], name }
     Average-cost method (as Kenyan broker apps report "invested value"): buy fees are added to cost,
     sale fees are taken from proceeds, so realised P/L = net proceeds - average cost of the shares sold. */
  function compute(txns, quotes = new Map(), opts = {}) {
    const pos = new Map(); // broker|symbol -> {qty,cost,...}
    const realised = []; const warnings = [];
    let cash = 0, deposits = 0, withdrawals = 0, tradeFees = 0, otherFees = 0, income = 0, dividends = 0, divOut = 0, bought = 0, sold = 0;
    const lastPrice = new Map();
    const cashBy = new Map();
    for (const t of sortTx(txns)) {
      const mv = moneyMove(t); cash += mv.cash; cashBy.set(t.broker || '', (cashBy.get(t.broker || '') || 0) + mv.cash);
      if (mv.flow > 0) deposits += mv.flow; else if (mv.flow < 0) withdrawals -= mv.flow;
      const a = +t.amount || 0;
      if (t.kind === 'fee') otherFees += a; else if (t.kind === 'income') income += a; else if (t.kind === 'dividend') { dividends += a; if (paidOut(t)) divOut += a; }
      if (t.kind !== 'buy' && t.kind !== 'sell') continue;
      const sym = t.symbol || cleanName(t.name); const key = `${t.broker || ''}|${sym}`;
      const p = pos.get(key) || { symbol: sym, name: t.name || sym, broker: t.broker || '', qty: 0, cost: 0, bfees: 0, first: t.date, lots: 0 };
      tradeFees += +t.fees || 0; if (t.price) lastPrice.set(sym, { p: +t.price, date: t.date });
      if (t.kind === 'buy') { if (p.qty <= 1e-9) p.first = t.date; p.qty += +t.qty; p.cost += a; p.bfees += +t.fees || 0; p.lots++; bought += +t.qty * +t.price; }
      else {
        sold += +t.qty * +t.price;
        const q = +t.qty; let cost;
        let bf;
        if (p.qty + 1e-9 < q) { warnings.push(`${sym}: sold ${q} on ${t.date} but only ${fmtQ(p.qty)} were bought before that date in ${brokerById(t.broker).name}. Add the earlier purchase so the profit is right.`); cost = p.qty > 0 ? p.cost : 0; bf = p.qty > 0 ? p.bfees : 0; p.qty = 0; p.cost = 0; p.bfees = 0; }
        else { const sh = p.qty ? q / p.qty : 0; cost = p.cost * sh; bf = p.bfees * sh; p.qty -= q; p.cost -= cost; p.bfees -= bf; if (p.qty < 1e-9) { p.qty = 0; p.cost = 0; p.bfees = 0; } }
        const sf = +t.fees || 0;
        realised.push({ date: t.date, symbol: sym, name: t.name || sym, broker: t.broker || '', qty: q, price: +t.price, proceeds: a, fees: sf, buyFees: r2(bf), cost: r2(cost), pl: r2(a - cost), plPct: cost ? (a - cost) / cost * 100 : null, pricePL: r2(a + sf - (cost - bf)), held: daysBetween(p.first, t.date) });
      }
      pos.set(key, p);
    }
    // aggregate open positions by symbol across brokers
    const bySym = new Map();
    for (const p of pos.values()) {
      if (p.qty <= 1e-9) continue;
      const s = bySym.get(p.symbol) || { symbol: p.symbol, name: p.name, brokers: new Set(), qty: 0, cost: 0, bfees: 0, parts: [], first: p.first };
      s.qty += p.qty; s.cost += p.cost; s.bfees += p.bfees; s.parts.push({ broker: p.broker, qty: p.qty }); s.brokers.add(p.broker); if (p.first < s.first) s.first = p.first; bySym.set(p.symbol, s);
    }
    let invested = 0, marketValue = 0, today = 0, todayBase = 0;
    const holdings = [...bySym.values()].map((s) => {
      const q = quotes.get(s.symbol); const lp = lastPrice.get(s.symbol);
      const price = q && isNum(q.p) ? q.p : lp ? lp.p : null;
      const value = price !== null ? s.qty * price : s.cost;
      const day = q && isNum(q.c) ? s.qty * q.c : 0;
      invested += s.cost; marketValue += value; today += day; if (q && isNum(q.pc)) todayBase += s.qty * q.pc;
      // cost to sell everything today, broker by broker (estimate)
      const exit = opts.feeFor && price !== null ? s.parts.reduce((x, pt) => x + opts.feeFor(pt.broker, pt.qty * price), 0) : 0;
      // break-even: the price at which selling every share, after selling fees, gives back the full cost (buy fees included)
      let be = null;
      if (opts.feeFor && s.qty > 0) { be = s.cost / s.qty; for (let i = 0; i < 30; i++) { const nx = (s.cost + s.parts.reduce((x, pt) => x + opts.feeFor(pt.broker, pt.qty * be), 0)) / s.qty; if (Math.abs(nx - be) < 1e-6) { be = nx; break; } be = nx; } }
      const { parts, ...rest } = s;
      return { ...rest, brokers: [...s.brokers], buyFees: r2(s.bfees), priceGain: r2(value - (s.cost - s.bfees)), exitFees: r2(exit), netIfSold: r2(value - exit), netUpl: r2(value - exit - s.cost), breakEven: be, toBreakEven: be && price ? (be / price - 1) * 100 : null, avg: s.cost / s.qty, price, priceSrc: q && isNum(q.p) ? 'live' : lp ? `last trade ${lp.date}` : 'cost', value, upl: value - s.cost, uplPct: s.cost ? (value - s.cost) / s.cost * 100 : null, day, dayPct: q && isNum(q.pct) ? q.pct : null, sec: q?.sec || '' };
    }).sort((a, b) => b.value - a.value);
    const realisedTotal = realised.reduce((x, r) => x + r.pl, 0);
    const exitFees = holdings.reduce((x, h) => x + h.exitFees, 0);
    const priceGain = realised.reduce((x, r) => x + r.pricePL, 0) + holdings.reduce((x, h) => x + h.priceGain, 0);
    const netContrib = deposits - withdrawals;
    const accountValue = cash + marketValue;
    const gain = accountValue - netContrib;
    return {
      cashBy: [...cashBy].filter(([b]) => !DIRECT_CASH.has(b)).map(([broker, v]) => ({ broker, cash: r2(v) })).sort((x, y) => y.cash - x.cash),
      cash: r2(cash), deposits: r2(deposits), withdrawals: r2(withdrawals), netContrib: r2(netContrib),
      fees: { trading: r2(tradeFees), other: r2(otherFees), total: r2(tradeFees + otherFees) }, income: r2(income), dividends: r2(dividends), divOut: r2(divOut),
      bought: r2(bought), sold: r2(sold),
      holdings, realised, realisedTotal: r2(realisedTotal), invested: r2(invested), marketValue: r2(marketValue), unrealised: r2(marketValue - invested),
      openPct: invested ? (marketValue - invested) / invested * 100 : null,
      accountValue: r2(accountValue), gain: r2(gain), gainPct: netContrib > 0 ? gain / netContrib * 100 : (deposits ? gain / deposits * 100 : null),
      priceGain: r2(priceGain), exitFees: r2(exitFees),
      today: r2(today), todayPct: todayBase ? today / todayBase * 100 : null, warnings,
      first: txns.length ? sortTx(txns)[0].date : null,
    };
  }

  /* Daily value series from the first transaction to `today`.
     Share prices per day: the sheet's daily closes where we have them (hist: Map symbol -> Map date -> close),
     otherwise the last traded price seen in the user's own transactions, otherwise the live price today. */
  function series(txns, quotes = new Map(), hist = new Map(), todayIso) {
    const tx = sortTx(txns); if (!tx.length) return [];
    const end = todayIso || isoToday(); const start = tx[0].date;
    const out = []; let i = 0; let cash = 0, contrib = 0; const qty = new Map(); const last = new Map(); const pos = new Map();
    for (let d = start; d <= end; d = addDay(d)) {
      let flow = 0;
      while (i < tx.length && tx[i].date <= d) {
        const t = tx[i++]; const mv = moneyMove(t); cash += mv.cash; contrib += mv.flow; flow += mv.flow;
        if (t.kind === 'buy' || t.kind === 'sell') {
          const s = t.symbol || cleanName(t.name); qty.set(s, (qty.get(s) || 0) + (t.kind === 'buy' ? 1 : -1) * +t.qty); if (t.price) last.set(s, +t.price);
          const k = `${t.broker || ''}|${s}`; const p = pos.get(k) || { q: 0, c: 0 };
          if (t.kind === 'buy') { p.q += +t.qty; p.c += +t.amount || 0; } else { const q = Math.min(p.q, +t.qty); p.c -= p.q ? p.c / p.q * q : 0; p.q -= q; if (p.q < 1e-9) { p.q = 0; p.c = 0; } }
          pos.set(k, p);
        }
      }
      let shares = 0;
      for (const [s, q] of qty) {
        if (q <= 1e-9) continue;
        const hc = hist.get(s)?.get(d); if (isNum(hc)) last.set(s, hc);
        const lq = quotes.get(s);
        const p = d === end && lq && isNum(lq.p) ? lq.p : last.get(s) ?? (lq && isNum(lq.p) ? lq.p : 0);
        shares += q * p;
      }
      let invested = 0; for (const p of pos.values()) invested += p.c;
      out.push({ date: d, value: r2(cash + shares), shares: r2(shares), cash: r2(cash), invested: r2(invested), contrib: r2(contrib), flow: r2(flow) });
    }
    return out;
  }

  /* Profit and return over standard periods from the daily series.
     profit = end value - start value - money put in during the period (+ money taken out).
     return % = profit / (start value + money put in during the period): the return on the money at work.
     (A time-weighted measure misleads once profits are withdrawn and the account sits near empty.) */
  const PERIODS = [['1M', 1], ['3M', 3], ['6M', 6], ['YTD', 'ytd'], ['1Y', 12], ['ALL', 'all']];
  function periods(ser) {
    if (!ser.length) return [];
    const end = ser.at(-1).date; const idx = new Map(ser.map((p, i) => [p.date, i]));
    const back = (m) => { const t = new Date(end + 'T00:00:00Z'), day = t.getUTCDate(); t.setUTCDate(1); t.setUTCMonth(t.getUTCMonth() - m); t.setUTCDate(Math.min(day, new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate())); return t.toISOString().slice(0, 10); }; // 31 March less a month is the end of February
    return PERIODS.map(([label, m]) => {
      const from = m === 'all' ? ser[0].date : m === 'ytd' ? end.slice(0, 4) + '-01-01' : back(m);
      if (m !== 'all' && m !== 'ytd' && from < ser[0].date) return { label, from, available: false };
      const i0 = from <= ser[0].date ? 0 : idx.get(from) ?? ser.findIndex((p) => p.date >= from);
      const v0 = i0 > 0 ? ser[i0 - 1].value : 0; const v1 = ser.at(-1).value;
      let flows = 0, inflow = 0, outflow = 0;
      for (let k = i0; k < ser.length; k++) { const f = ser[k].flow; if (!f) continue; flows += f; if (f > 0) inflow += f; else outflow -= f; }
      const profit = v1 - v0 - flows; const base = v0 + inflow;
      return { label, from: ser[i0].date, available: true, start: r2(v0), end: r2(v1), inflow: r2(inflow), outflow: r2(outflow), profit: r2(profit), pct: base > 0.5 ? profit / base * 100 : null };
    });
  }

  // ---------- dividends, bonus shares and splits (from the corporate calendar, data/company-actions.json) ----------
  const DIV_TAX = 0.05; // withholding tax on dividends to Kenyan residents
  const SETTLE = 3;     // NSE trades settle on T+3 (Equity Trading Rules, July 2025, 6.7.1)
  const openBy = (d, trading) => { while (!trading(d)) d = addDay(d, -1); return d; };
  /* Last day the share trades with the dividend or bonus: the day the books close. The NSE marks it ex on the next trading day,
     and that is when the price falls (test/portfolio-test.mjs has the evidence). trading(day) says if the NSE is open. */
  const lastCumDay = openBy;
  /* Last day to buy so that the trade has also settled, and the buyer is on the register, by the day the books close. */
  function settledBy(books, trading) {
    let d = openBy(books, trading);
    for (let n = 0; n < SETTLE;) { d = addDay(d, -1); if (trading(d)) n++; }
    return d;
  }
  const weekday = (d) => new Date(d + 'T00:00:00Z').getUTCDay() % 6 !== 0;
  /* What the owner of these transactions was entitled to. Returns { rows, txns }:
     rows  = one per company, broker and books closure: shares held, gross and net amount, pay date, state
             received (a dividend the user recorded), paid (worked out, pay date passed) or due;
     txns  = extra transactions for the engine: bonus shares at no cost, and paid dividends as money out.
     Anything the user recorded is left alone. fx(cur) = KES for one unit of a foreign currency. */
  function entitlements(txns, actions, { trading = weekday, today = isoToday(), fx = () => null, tax = DIV_TAX } = {}) {
    const held = sortTx(txns.filter((t) => t.kind === 'buy' || t.kind === 'sell')); if (!held.length) return { rows: [], txns: [] };
    const extra = []; const rows = []; const used = new Set();
    const groups = new Map();
    for (const a of actions || []) {
      if (!['dividend', 'bonus', 'split'].includes(a.k)) continue;
      const rec = a.books || (a.pay ? addDay(a.pay, -21) : null); if (!rec) continue; // no books closure day given: about three weeks before payment
      const k = `${a.s}|${rec}|${a.k === 'dividend' ? 'dividend' : a.k}`; const g = groups.get(k) || { s: a.s, rec, k: a.k, books: a.books, pay: a.pay, list: [] };
      g.list.push(a); g.pay = g.pay || a.pay; groups.set(k, g);
    }
    for (const g of [...groups.values()].sort((a, b) => (a.rec < b.rec ? -1 : a.rec > b.rec ? 1 : a.k === 'dividend' ? -1 : 1))) {
      const cum = lastCumDay(g.rec, trading); const qty = new Map();
      for (const t of [...held, ...extra.filter((x) => x.kind === 'buy')]) if (t.symbol === g.s && t.date <= cum) { const b = t.broker || ''; qty.set(b, (qty.get(b) || 0) + (t.kind === 'buy' ? 1 : -1) * +t.qty); }
      for (const [broker, q] of qty) {
        if (q < 1e-9) continue;
        if (g.k !== 'dividend') {
          const [x, y] = g.list[0].ratio.split(':').map(Number); const add = Math.floor(g.k === 'bonus' ? q * x / y : q * (x / y - 1)); if (!(add > 0) || g.rec > today) { if (add > 0) rows.push({ s: g.s, broker, k: g.k, qty: q, add, ratio: g.list[0].ratio, books: g.books, pay: g.pay, cum, state: 'due' }); continue; }
          const own = txns.some((t) => t.kind === 'buy' && t.symbol === g.s && (t.broker || '') === broker && !(+t.amount > 0) && t.date >= cum && t.date <= addDay(g.rec, 200));
          rows.push({ s: g.s, broker, k: g.k, qty: q, add, ratio: g.list[0].ratio, books: g.books, pay: g.pay, cum, state: own ? 'received' : 'paid' });
          if (!own) extra.push({ auto: true, broker, date: g.rec, kind: 'buy', symbol: g.s, name: g.s, qty: add, price: 0, fees: 0, amount: 0, note: `${g.k === 'bonus' ? 'Bonus issue' : 'Share split'} ${g.list[0].ratio}`, seq: 1e6 });
          continue;
        }
        const cur = g.list[0].cur || 'KES'; const rate = cur === 'KES' ? 1 : fx(cur); const per = g.list.reduce((a, x) => a + x.amt, 0);
        // a few entries never got their payment day: count them as paid two months after the books closed
        const pay = g.pay || addDay(g.rec, 60); const gross = isNum(rate) ? r2(q * per * rate) : null; const net = gross === null ? null : r2(gross * (1 - tax));
        const own = txns.filter((t) => t.kind === 'dividend' && t.symbol === g.s && (t.broker || '') === broker && !used.has(t) && t.date >= g.rec && t.date <= addDay(pay, 60)).sort((a, b) => Math.abs(daysBetween(a.date, pay)) - Math.abs(daysBetween(b.date, pay)))[0];
        if (own) used.add(own);
        const state = own ? 'received' : pay <= today && (g.pay || addDay(g.rec, 90) <= today) ? 'paid' : 'due';
        rows.push({ s: g.s, broker, k: 'dividend', type: g.list.map((x) => x.type).join(' and '), qty: q, per, cur, books: g.books, rec: g.rec, pay: g.pay || null, cum, gross, net: own ? +own.amount : net, state, date: own ? own.date : pay });
        if (state === 'paid' && net > 0) extra.push({ auto: true, broker, date: pay, kind: 'dividend', symbol: g.s, name: g.s, amount: net, note: 'Worked out from the corporate calendar', seq: 1e6 });
      }
    }
    // dividends recorded for something the calendar does not list
    for (const t of txns) if (t.kind === 'dividend' && !used.has(t)) rows.push({ s: t.symbol || cleanName(t.name), broker: t.broker || '', k: 'dividend', type: '', qty: null, per: null, cur: 'KES', books: null, pay: t.date, gross: null, net: +t.amount || 0, state: 'received', date: t.date });
    return { rows: rows.sort((a, b) => ((a.date || a.pay || a.books) < (b.date || b.pay || b.books) ? 1 : -1)), txns: extra };
  }

  // ---------- against the market ----------
  /* Money-weighted return over a period (XIRR). flows: [{ t: 0..1 share of the period, a: amount }], money put in
     negative, money taken out and the end value positive. Returns the growth over the whole period (0.1 = 10%),
     the root closest to zero, or null when there is none. */
  function moneyReturn(flows) {
    const f = (g) => flows.reduce((x, c) => x + c.a * Math.pow(1 + g, 1 - c.t), 0);
    if (!flows.some((c) => c.a < 0) || !flows.some((c) => c.a > 0)) return null;
    const grid = [-0.9999, -0.99, -0.95]; for (let g = -0.9; g < 1; g += 0.02) grid.push(g); for (let g = 1; g < 60; g *= 1.15) grid.push(g);
    let best = null;
    for (let i = 1; i < grid.length; i++) {
      let lo = grid[i - 1], hi = grid[i]; let a = f(lo); const b = f(hi); if (a === 0) hi = lo; else if (a * b > 0) continue;
      for (let k = 0; k < 80 && hi - lo > 1e-10; k++) { const m = (lo + hi) / 2; const v = f(m); if (a * v <= 0) hi = m; else { lo = m; a = v; } }
      const g = (lo + hi) / 2; if (best === null || Math.abs(g) < Math.abs(best)) best = g;
    }
    return best;
  }
  /* The same money in an index, from day i0 of the series: every shilling put in buys the index at that day's close, and
     when money leaves, the same share of the pot leaves (so it can never go below zero). Returns the daily values. */
  function inIndex(ser, i0, closes) {
    let px = null; for (let i = i0; i >= 0 && px === null; i--) px = closes.get(ser[i].date) ?? null;
    for (let n = 0, d = addDay(ser[i0].date, -1); px === null && n < 14; n++, d = addDay(d, -1)) px = closes.get(d) ?? null;
    if (px === null) return null;
    let v = i0 > 0 ? ser[i0 - 1].value : 0; let out = 0, inn = v; const vals = [];
    if (i0 > 0) for (let d = ser[i0 - 1].date, n = 0; n < 14; n++, d = addDay(d, -1)) if (closes.has(d)) { px = closes.get(d); break; }
    const flows = []; const T = ser.length - i0;
    if (v > 0) flows.push({ t: 0, a: -v });
    for (let i = i0; i < ser.length; i++) {
      const c = closes.get(ser[i].date); if (isNum(c)) { v *= c / px; px = c; }
      const f = ser[i].flow; const t = (i - i0 + 1) / T;
      if (f > 0) { v += f; inn += f; flows.push({ t, a: -f }); } else if (f < 0) { const before = ser[i].value - f; const w = before > 0 ? v * Math.min(1, -f / before) : v; v -= w; out += w; if (w > 0) flows.push({ t, a: w }); }
      vals.push(v);
    }
    flows.push({ t: 1, a: v });
    return { vals, end: v, profit: v + out - inn, pct: moneyReturn(flows) };
  }
  /* A yearly rate that changes over time as an index of closes, one for every day: what a shilling left in it becomes.
     `keep`: the part of the interest left after tax. `term`: days until the interest is added (91 for T-bills); none: a rate that is already compounded, like inflation. */
  function rateIndex(file, { keep = 1, term = 0, to = isoToday() } = {}) {
    const out = new Map(); const { d = [], c = [] } = file || {}; let v = 1;
    for (let i = 0; i < d.length && d[i] <= to; i++) {
      const r = c[i] / 100 * keep; const f = !isNum(c[i]) ? 1 : term ? Math.pow(1 + r * term / 365, 1 / term) : Math.pow(1 + r, 1 / 365); const end = i + 1 < d.length ? d[i + 1] : addDay(to);
      for (let x = d[i]; x < end && x <= to; x = addDay(x)) { out.set(x, v); v *= f; }
    }
    return out;
  }
  /* Portfolio against the index over the usual periods. Under a year: the return over the period; longer: a year. */
  function versus(ser, closes) {
    if (!ser.length || !closes?.size) return [];
    return periods(ser).filter((p) => p.available).map((p) => {
      const i0 = ser.findIndex((x) => x.date === p.from); const T = ser.length - i0; const flows = p.start > 0 ? [{ t: 0, a: -p.start }] : [];
      for (let i = i0; i < ser.length; i++) if (ser[i].flow) flows.push({ t: (i - i0 + 1) / T, a: -ser[i].flow });
      flows.push({ t: 1, a: ser.at(-1).value }); const ix = inIndex(ser, i0, closes); const yearly = T > 366;
      const shape = (g) => (g === null || g === undefined ? null : (yearly ? Math.pow(1 + g, 365 / T) - 1 : g) * 100);
      return { label: p.label, from: p.from, yearly, you: shape(moneyReturn(flows)), index: shape(ix?.pct), profit: p.profit, indexProfit: ix ? r2(ix.profit) : null };
    });
  }

  const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
  const fmtQ = (q) => (Math.round(q * 1000) / 1000).toString();
  const isoToday = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10); // EAT
  const addDay = (d, n = 1) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const daysBetween = (a, b) => (a && b ? Math.round((Date.parse(b) - Date.parse(a)) / 864e5) : null);

  // Template CSV people can fill for brokers whose statements we don't read yet (e.g. Ziidi).
  const TEMPLATE_CSV = `${TEMPLATE_HEAD.join(',')}\n2026-01-20,deposit,,,,,5000,,M-PESA top up,,\n2026-01-21,buy,SCOM,100,29.75,9.35,2984.35,,,,\n2026-02-11,sell,SCOM,100,33.50,10.25,3339.75,,,,\n2026-02-16,withdrawal,,,,,1500,,To M-PESA,,\n2026-03-02,buy,US:AAPL,0.5,260,1.30,,,Bought on Hisa,USD,129.5\n`;

  /** What an e-mail link that did not work left in the address (#error=…&error_code=otp_expired&…), or null. */
  function linkProblem(hash, search = '') {
    const q = new URLSearchParams(String(hash || '').replace(/^#/, '')); const s = new URLSearchParams(search); const get = (k) => q.get(k) || s.get(k) || '';
    if (!get('error') && !get('error_code') && !get('error_description')) return null;
    return /expired|invalid/i.test(`${get('error_code')} ${get('error_description')}`)
      ? { code: 'expired', text: 'That link has expired or was already used. If you have opened one before, just sign in. If not, type your email and send yourself a new link.' }
      : { code: 'other', text: 'That link did not work. Try to sign in, or type your email and send yourself a new link.' };
  }
  const API = { linkProblem, settledBy, BROKERS, brokerById, levies, stampDuty, FEE_SCHEDULES, feeSchedule, estimateFee, fitFees, CDSC_RISE, KINDS, resolveTicker, isUS, usTicker, usNote, parseUsNote, cleanName, titleCase, parseCSV, parseDate, parseStatement, withRefs, exportCsv, kesRate, quoteMap, weekday, compute, series, periods, entitlements, lastCumDay, moneyReturn, inIndex, rateIndex, versus, paidOut, DIV_TAX, moneyMove, DIRECT_CASH, cashEffect, sortTx, TEMPLATE_CSV, TEMPLATE_HEAD, isoToday, addDay };
  root.PFCore = API; if (typeof module === 'object' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
