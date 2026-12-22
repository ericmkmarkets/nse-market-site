import { readPriceList, validateRows, dateMatches, listUrl } from '../scripts/pricelist.mjs';
import { execFileSync } from 'node:child_process'; import { readFileSync } from 'node:fs';
const get = (u, f) => { try { return execFileSync('curl', ['-sSL', '--max-time', '40', '-A', 'Mozilla/5.0', '-o', f, '-w', '%{http_code} %{content_type} %{size_download}', u]).toString(); } catch (e) { return 'ERR ' + e.message.slice(0, 80); } };
const days = process.argv.slice(2);
for (const d of days) {
  const f = `/tmp/${d}.pdf`; const s = get(listUrl(d), f); console.log('FETCH', d, listUrl(d), s);
  if (!s.startsWith('200 application/pdf')) continue;
  try { const r = await readPriceList(readFileSync(f), { log: console.log }); const v = validateRows(r.raw, {});
    console.log('DATA ' + JSON.stringify({ d, dt: r.dateText, ok: dateMatches(r.dateText, d), idx: r.idx, tot: r.totals, raw: r.raw, rej: v.rejected })); } catch (e) { console.log('FAIL', d, e.message); }
}
