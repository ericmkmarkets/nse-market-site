// Regenerates site/assets/data/world.json (SVG country outlines) from Natural Earth 110m.
//   cd /tmp/x && npm i world-atlas@2 topojson-client@3 d3-geo@3
//   NODE_PATH=/tmp/x/node_modules node tools/build-world-map.mjs   (run from the repo root)
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const require = createRequire(process.env.NODE_PATH ? `${process.env.NODE_PATH}/` : import.meta.url);
const topo = require('world-atlas/countries-110m.json');
const { feature } = require('topojson-client');
const { geoNaturalEarth1, geoPath } = require('d3-geo');

const W = 960, H = 470;
const fc = feature(topo, topo.objects.countries);
fc.features = fc.features.filter((f) => f.id !== '010'); // drop Antarctica
const proj = geoNaturalEarth1().fitExtent([[4, 4], [W - 4, H - 4]], fc);
const path = geoPath(proj).digits(1);
const countries = fc.features.map((f) => ({ id: String(f.id ?? ''), n: f.properties.name, d: path(f) })).filter((c) => c.d);
const sources = JSON.parse(readFileSync('sources.json', 'utf8'));
const markers = {};
for (const c of sources.world.countries) {
  const f = fc.features.find((x) => String(x.id) === c.iso);
  const pt = c.marker ? proj(c.marker) : f ? path.centroid(f) : null;
  if (pt) markers[c.iso] = pt.map((v) => +v.toFixed(1));
}
mkdirSync('site/assets/data', { recursive: true });
writeFileSync('site/assets/data/world.json', JSON.stringify({ w: W, h: H, countries, markers }));
console.log(countries.length, 'countries', Object.keys(markers).length, 'markers');
