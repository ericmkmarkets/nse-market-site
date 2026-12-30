/** Refinitiv backup prices stay in the sheet: nothing published reads the tabs that hold them, and RefBackup.gs writes nothing the site reads. */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const root = new URL('..', import.meta.url), read = (f) => readFileSync(new URL(f, root), 'utf8');
const list = (d) => readdirSync(new URL(d + '/', root), { recursive: true }).filter((f) => /\.(m?js|ts|html)$/.test(f)).map((f) => `${d}/${f}`);
const published = [...list('scripts'), ...list('site'), ...list('supabase'), 'apps-script/SiteFeed.gs', 'apps-script/HistoryStore.gs'];
assert.ok(published.length > 20);
for (const f of published) assert.doesNotMatch(read(f), /Ref_Prices|Live_Prices|Market_View/, `${f} reads a tab that can hold backup prices`);

const code = read('apps-script/RefBackup.gs').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
assert.doesNotMatch(code, /siteFeedPush_|sitefeed_prices|writeRaw_|writeHistory_|archive|Hist_|'B\d/);
const writes = [...code.matchAll(/(?:render_\(|\b)sheet_\(([^)]+)\)/g)].map((m) => m[1]);
assert.deepEqual([...new Set(writes)].sort(), ['BK.TAB', 'CFG.SHEETS.DASH', 'CFG.SHEETS.RAW', 'UPG.MKT']);
assert.match(code, /sheet_\(CFG\.SHEETS\.RAW\)\.getRange\('A1'\)\.getValue\(\)/, 'Raw_Tables is only read');
assert.match(code, /sheet_\(CFG\.SHEETS\.DASH\)\.getRange\('D8:D9'\)/, 'column D: the site and SiteFeed read A to C');
console.log('ok');
