// The dates ahead for the PDF report (latest.json `ahead`: [{ d: 'yyyy-mm-dd', t: text }]): the home page's own list, with company names.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import '../site/assets/js/nse-days.js';
import '../site/assets/js/market.js';
import '../site/assets/js/bond-core.js';

// logos.js is a page script; only its table of names is wanted here
const w = {}; vm.runInNewContext(readFileSync(new URL('../site/assets/js/logos.js', import.meta.url), 'utf8'), { window: w });
export const companyName = (s) => w.MPLogos?.name(s) || s;

export function aheadList(out, today, days = 21) {
  return globalThis.MPMarket.ahead({ today, days, ...(out.soon || {}), fixed: out.sections?.fixedIncome || {}, bills: globalThis.MPBond.billAuctions, holiday: globalThis.MPDays.holiday, name: companyName })
    .slice(0, 24).map(({ d, text }) => ({ d, t: text }));
}
