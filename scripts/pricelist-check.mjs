// temporary: read a run of past lists on a GitHub runner and print them
import { updateOfficial } from './pricelist.mjs';
import { writeFileSync } from 'node:fs';
const days = process.argv.slice(2);
const o = await updateOfficial({ store: null, days, max: 20, log: console.log, warn: (m) => console.log('::warning::' + m) });
for (const d of Object.keys(o.days)) { const x = o.days[d]; console.log('DAY', d, x.publishedAt, JSON.stringify(x.idx), x.mcapBn, x.shares, x.turnover, x.deals, Object.keys(x.rows).length); }
const s = JSON.stringify(o); for (let i = 0; i < s.length; i += 3000) console.log('JSON|' + s.slice(i, i + 3000));
