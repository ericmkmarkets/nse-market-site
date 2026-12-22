import { execFileSync } from 'node:child_process'; import { readFileSync, readdirSync } from 'node:fs'; import { listUrl } from '../scripts/pricelist.mjs';
execFileSync('sudo', ['apt-get', 'install', '-y', '-qq', '--no-install-recommends', 'poppler-utils']);
for (const d of process.argv.slice(2)) {
  execFileSync('curl', ['-sSL', '-A', 'Mozilla/5.0', '-o', `/tmp/${d}.pdf`, listUrl(d)]);
  execFileSync('pdftoppm', ['-jpeg', '-gray', '-jpegopt', 'quality=45', '-scale-to', '2000', '-l', '2', `/tmp/${d}.pdf`, `/tmp/pg-${d}`]);
  for (const f of readdirSync('/tmp').filter((x) => x.startsWith(`pg-${d}`))) { const b = readFileSync('/tmp/' + f).toString('base64'); console.log('IMG', f, b.length); for (let i = 0; i < b.length; i += 20000) console.log('B64 ' + f + ' ' + b.slice(i, i + 20000)); }
}
