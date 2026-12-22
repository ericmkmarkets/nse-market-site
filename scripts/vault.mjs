// The price history store: a separate Google Sheet ("Market Pulse - Price History") with one worksheet per data
// type, read through its own Apps Script web app (apps-script/HistoryVault.gs). Repo secret HISTORY_URL holds the
// web app address. Without it, or when it does not answer, the build falls back to the live sheet, Yahoo and CBK.
//
//   ?v=catalogue            { updatedAt, head, series: [[id, name, type, worksheet, unit, source, symbol, backfill source, backfill until, ...]] }
//   ?v=tab&name=<tab>       { ids, d: [day], c: [[value|null per day] per id] }
//
// sources.json "hideHistoryFrom": ["Refinitiv"] keeps every value that came from that source off the site.

export const STOCK_TABS = { c: 'NSE Stocks Close', v: 'NSE Stocks Volume', p: 'NSE Stocks Change %' };

export async function openVault({ url, getJSON, hide = [], log = () => {} }) {
  if (!/^https:\/\/script\.google(usercontent)?\.com\//.test(url || '')) return null;
  const ask = async (q) => {
    for (let i = 0; ; i++) {
      try { const j = await getJSON(`${url}?${new URLSearchParams(q)}`, { timeout: 90000 }); if (!j.ok) throw new Error(j.error || 'no data'); return j; }
      catch (e) { if (i >= 2) throw new Error(`history store: ${String(e.message).replace(url, '<history>')}`); await new Promise((r) => setTimeout(r, 2000 * (i + 1))); }
    }
  };
  const cat = await ask({ v: 'catalogue' });
  const at = Object.fromEntries(cat.head.map((h, i) => [h, i]));
  const info = new Map(cat.series.map((r) => [r[at['Series id']], { name: r[at.Name], unit: r[at.Unit], tab: r[at.Worksheet], source: r[at.Source], from: r[at['Backfill source']], until: r[at['Backfill until']] }]));
  const tabs = new Map();
  /** worksheet -> {series id: {day: value}} */
  const tab = (name) => {
    if (!tabs.has(name)) tabs.set(name, ask({ v: 'tab', name }).then((t) => {
      const out = {};
      t.ids.forEach((id, k) => {
        const x = info.get(id); const cut = x && hide.includes(x.from) ? x.until : ''; const o = {};
        if (!(x && hide.includes(x.source))) t.d.forEach((d, i) => { const v = t.c[k][i]; if (typeof v === 'number' && d > cut) o[d] = v; });
        out[id] = o;
      });
      log(`history store: ${name}, ${t.ids.length} series, ${t.d.length} days`);
      return out;
    }));
    return tabs.get(name);
  };
  return { updatedAt: cat.updatedAt || null, tab, info,
    /** every series that is not an NSE stock */
    async series() { const names = [...new Set([...info.values()].map((x) => x.tab))].filter((n) => !Object.values(STOCK_TABS).includes(n)); const out = {}; for (const n of names) Object.assign(out, await tab(n)); return out; },
  };
}

/** The store's days as they are, then whatever is newer than its last day. Nothing older is added, so hidden days stay hidden. */
export function extend(store, other) {
  const last = Object.keys(store).sort().pop(); if (!last) return { ...other };
  const out = { ...store }; for (const d of Object.keys(other || {})) if (d > last) out[d] = other[d];
  return out;
}
