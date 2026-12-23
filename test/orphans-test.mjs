// Clean-up of report files left by deleted accounts: only files of accounts that surely no longer exist may go.
import assert from 'node:assert/strict';
import { removeOrphans } from '../supabase/functions/reports/orphans.js';
const id = (n) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const [LIVE, GONE, UNSURE] = [id(1), id(2), id(3)];
const files = new Set([`${LIVE}/r1/market.pdf`, `${GONE}/r1/market.pdf`, `${GONE}/r1/portfolio.pdf`, `${GONE}/r2/market.pdf`, `${GONE}/loose.pdf`, `${UNSURE}/r1/market.pdf`, 'notes/keep.txt']);
const bucket = {
  async list(path) {
    const pre = path ? path + '/' : ''; const seen = new Map();
    for (const f of files) if (f.startsWith(pre)) { const [head, ...rest] = f.slice(pre.length).split('/'); seen.set(head, rest.length ? null : 'file-id'); }
    return { data: [...seen].map(([name, fid]) => ({ name, id: fid })), error: null };
  },
  async remove(paths) { for (const p of paths) assert.ok(files.delete(p), 'removes only what is there: ' + p); return { error: null }; },
};
const db = { storage: { from: (b) => { assert.equal(b, 'reports'); return bucket; } }, auth: { admin: { async getUserById(u) {
  if (u === LIVE) return { data: { user: { id: u } }, error: null };
  return { data: { user: null }, error: { status: u === GONE ? 404 : 500, message: 'x' } };
} } } };
assert.equal(await removeOrphans(db), 4);
assert.deepEqual([...files].sort(), [`${LIVE}/r1/market.pdf`, `${UNSURE}/r1/market.pdf`, 'notes/keep.txt'].sort());
assert.equal(await removeOrphans(db), 0, 'a second run finds nothing');
console.log('orphans: only files of deleted accounts are removed');
