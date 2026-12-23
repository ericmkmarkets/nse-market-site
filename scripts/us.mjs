// Prices of US shares and funds that Kenyans can buy through Hisa and PandaPanda, for the portfolio view.
// Writes data/us.json: { at, d: [dates], rows: { AAPL: { n, p, prev, day } }, c: { AAPL: [closes on d] } }.
// The portfolio turns them into shillings with the Central Bank rate. Anything not listed keeps its last traded price.
import { writeFile } from 'node:fs/promises';

export const US_LIST = `AAPL Apple|MSFT Microsoft|NVDA Nvidia|AMZN Amazon|GOOGL Alphabet (class A)|GOOG Alphabet (class C)|META Meta Platforms|TSLA Tesla|AVGO Broadcom|BRK.B Berkshire Hathaway (class B)
JPM JPMorgan Chase|V Visa|MA Mastercard|BAC Bank of America|WFC Wells Fargo|GS Goldman Sachs|MS Morgan Stanley|C Citigroup|AXP American Express|PYPL PayPal|SOFI SoFi Technologies|HOOD Robinhood|COIN Coinbase|BLK BlackRock
LLY Eli Lilly|JNJ Johnson & Johnson|UNH UnitedHealth|PFE Pfizer|MRK Merck|ABBV AbbVie|MRNA Moderna|NVO Novo Nordisk ADR
WMT Walmart|COST Costco|HD Home Depot|KO Coca-Cola|PEP PepsiCo|PG Procter & Gamble|MCD McDonald's|SBUX Starbucks|NKE Nike|DIS Walt Disney|TGT Target
XOM Exxon Mobil|CVX Chevron|BA Boeing|CAT Caterpillar|GE GE Aerospace|F Ford|GM General Motors|T AT&T|VZ Verizon
NFLX Netflix|AMD Advanced Micro Devices|INTC Intel|QCOM Qualcomm|MU Micron|ARM Arm Holdings ADR|TSM Taiwan Semiconductor ADR|ASML ASML Holding|ORCL Oracle|CRM Salesforce|ADBE Adobe|CSCO Cisco|IBM IBM|PLTR Palantir|SNOW Snowflake|CRWD CrowdStrike|SHOP Shopify|UBER Uber|ABNB Airbnb|SPOT Spotify|RBLX Roblox|SMCI Super Micro Computer
BABA Alibaba ADR|NIO NIO ADR|RIVN Rivian|LCID Lucid|GME GameStop|AMC AMC Entertainment|MSTR Strategy
SPY SPDR S&P 500 ETF|VOO Vanguard S&P 500 ETF|IVV iShares Core S&P 500 ETF|VTI Vanguard Total Stock Market ETF|QQQ Invesco QQQ Trust|QQQM Invesco Nasdaq 100 ETF|DIA SPDR Dow Jones ETF|IWM iShares Russell 2000 ETF|VT Vanguard Total World Stock ETF|VXUS Vanguard Total International ETF|VWO Vanguard Emerging Markets ETF|SCHD Schwab US Dividend Equity ETF|VYM Vanguard High Dividend Yield ETF|VUG Vanguard Growth ETF|VTV Vanguard Value ETF|XLK Technology Select Sector SPDR|XLF Financial Select Sector SPDR|SMH VanEck Semiconductor ETF|ARKK ARK Innovation ETF|GLD SPDR Gold Shares|SLV iShares Silver Trust|BND Vanguard Total Bond Market ETF|TLT iShares 20+ Year Treasury Bond ETF|IBIT iShares Bitcoin Trust`
  .split(/[|\n]/).map((x) => { const i = x.indexOf(' '); return { s: x.slice(0, i), n: x.slice(i + 1) }; });
const yahoo = (s) => s.replace('.', '-');
const num = (x) => typeof x === 'number' && Number.isFinite(x) && x > 0;
const nyDay = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(t * 1000);

/** Yahoo's spark answer (either of its two shapes) -> Map symbol -> Map day -> close. */
export function readSpark(j) {
  const out = new Map();
  const put = (sym, ts, close, live, at) => {
    const m = new Map(); (ts || []).forEach((t, i) => { if (num(close?.[i])) m.set(nyDay(t), close[i]); });
    if (num(live) && at) m.set(nyDay(at), live);
    if (m.size) out.set(sym, m);
  };
  if (j?.spark?.result) for (const r of j.spark.result) { const x = r.response?.[0]; if (x) put(r.symbol, x.timestamp, x.indicators?.quote?.[0]?.close, x.meta?.regularMarketPrice, x.meta?.regularMarketTime); }
  else for (const [sym, x] of Object.entries(j || {})) if (Array.isArray(x?.close)) put(sym, x.timestamp, x.close);
  return out;
}
export function shapeUs(got, at, old = null) {
  const have = US_LIST.filter((x) => got.has(yahoo(x.s)));
  const days = [...new Set(have.flatMap((x) => [...got.get(yahoo(x.s)).keys()]))].sort();
  const rows = {}; const c = {};
  for (const { s, n } of have) {
    const m = got.get(yahoo(s)); const ks = [...m.keys()].sort(); const day = ks.at(-1);
    rows[s] = { n, p: +m.get(day).toFixed(4), prev: ks.length > 1 ? +m.get(ks.at(-2)).toFixed(4) : null, day };
    c[s] = days.map((d) => (m.has(d) ? +m.get(d).toFixed(2) : null));
  }
  // a name Yahoo left out this time keeps what the last build had
  if (old?.rows) for (const { s, n } of US_LIST) if (!rows[s] && old.rows[s] && old.c?.[s]) { const o = new Map(old.d.map((d, i) => [d, old.c[s][i]])); rows[s] = { ...old.rows[s], n }; c[s] = days.map((d) => o.get(d) ?? null); }
  return { at, d: days, rows, c };
}
/** Half-hourly while New York trades (14:25 to 21:15 UTC covers both clock changes), otherwise once after the close. */
export function stillFresh(at, now = Date.now()) {
  const t = Date.parse(at || ''); if (!Number.isFinite(t) || t > now) return false;
  if (now - t < 28 * 6e4) return true;
  const D = new Date(now); const min = D.getUTCHours() * 60 + D.getUTCMinutes(); const we = [0, 6].includes(D.getUTCDay());
  if (!we && min >= 13 * 60 + 25 && min < 21 * 60 + 15) return false;
  const close = Date.UTC(D.getUTCFullYear(), D.getUTCMonth(), D.getUTCDate(), 21, 15); const last = close > now ? close - 864e5 : close;
  return t >= last;
}
export async function buildUs(file, { getJSON, pages = '', now = Date.now(), warn = () => {}, wait = 300 } = {}) {
  let old = null; if (pages) { try { old = await getJSON(`${pages}/data/us.json?ts=${now}`, { timeout: 15000 }); } catch {} }
  let out = old;
  if (!(old?.rows && stillFresh(old.at, now))) {
    const got = new Map();
    for (let i = 0; i < US_LIST.length; i += 20) {
      try { for (const [k, v] of readSpark(await getJSON(`https://query1.finance.yahoo.com/v7/finance/spark?symbols=${US_LIST.slice(i, i + 20).map((x) => encodeURIComponent(yahoo(x.s))).join(',')}&range=2y&interval=1d`))) got.set(k, v); }
      catch (e) { warn(`US shares: ${e.message}`); }
      await new Promise((r) => setTimeout(r, wait));
    }
    if (got.size) out = shapeUs(got, new Date(now).toISOString(), old);
  }
  if (!out?.rows) throw new Error('no US prices yet');
  await writeFile(file, JSON.stringify(out));
  return `${Object.keys(out.rows).length} US shares, ${out.d.at(-1)}`;
}
