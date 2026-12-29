/** Runs every check: syntax of the page scripts, then all test files. New files are picked up by name. Usage: node test/all.mjs */
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const dir = new URL('..', import.meta.url).pathname, js = (d) => readdirSync(dir + d).filter((f) => /\.m?js$/.test(f)).map((f) => `${d}/${f}`);
const jobs = [
  ...[...js('site/assets/js'), ...js('scripts'), 'site/sw.js', 'workers/refresh-timer/index.js'].map((f) => ['--check', f]),
  ...js('test').filter((f) => f.endsWith('-test.mjs')).map((f) => [f]), ['test/mock-run.mjs', '/tmp/mock.json']];
let bad = 0;
for (const j of jobs) {
  const r = spawnSync(process.execPath, j, { cwd: dir, encoding: 'utf8', timeout: 180000 });
  if (r.status !== 0) { bad++; console.log(`FAILED ${j.join(' ')}\n${r.stdout}${r.stderr}`); }
}
console.log(`${jobs.length - bad} of ${jobs.length} checks passed`);
process.exit(bad ? 1 : 0);
