// The page's own safety rules: only scripts the policy names may run, and no script hides in an attribute.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
const root = new URL('../site/', import.meta.url); const html = readFileSync(new URL('index.html', root), 'utf8');
const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1]; assert.ok(csp, 'the page has a policy');
const rule = Object.fromEntries(csp.split(';').map((x) => x.trim().split(/\s+/)).filter((x) => x[0]).map(([k, ...v]) => [k, v]));
assert.ok(!rule['script-src'].includes("'unsafe-inline'")); assert.ok(!rule['script-src'].includes("'unsafe-eval'")); assert.deepEqual(rule['object-src'], ["'none'"]);
for (const [, code] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) assert.ok(rule['script-src'].includes(`'sha256-${createHash('sha256').update(code).digest('base64')}'`), `add 'sha256-${createHash('sha256').update(code).digest('base64')}' to script-src for: ${code.slice(0, 60)}`);
assert.ok(html.indexOf('Content-Security-Policy') < html.indexOf('<script'), 'the policy comes before the first script');
assert.doesNotMatch(html, /\son[a-z]+="/);
for (const f of readdirSync(new URL('assets/js/', root))) assert.doesNotMatch(readFileSync(new URL(`assets/js/${f}`, root), 'utf8'), /<[a-z]+[^<>`]*\son(error|load|click|input|change|submit)=/, `${f}: use addEventListener`);
for (const [, src] of html.matchAll(/(?:src|href)="((?:assets|config|manifest)[^"]+)"/g)) assert.ok(existsSync(new URL(src, root)), `${src} is missing`);
console.log('page: ok');
