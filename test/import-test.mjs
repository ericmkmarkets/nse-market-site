// Importing the same file twice, impossible rows, the broker column, and trades bought and sold on one day.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const P = createRequire(import.meta.url)('../site/assets/js/pf-core.js');
const H = P.TEMPLATE_HEAD.join(','); const live = new Set(['SCOM', 'KCB']); const today = '2026-12-30';
const read = (rows, o = {}) => P.parseStatement(`${H}\n${rows.join('\n')}\n`, live, { today, ...o });
const line = (o) => P.TEMPLATE_HEAD.map((k) => o[k] ?? '').join(',');
const buy = { date: '2026-03-02', type: 'buy', symbol: 'SCOM', quantity: 100, price: 20, fees: 30, amount: 2030 };

// ---- impossible rows are left out, each with its line number and the reason
{
  const r = read([line(buy), line({ ...buy, date: '2027-01-15' }), line({ ...buy, date: '2026-02-30' }), line({ ...buy, quantity: -100 }), line({ ...buy, price: -20 }), line({ ...buy, fees: -1 }), line({ ...buy, quantity: '' }), line({ ...buy, price: 'abc', amount: '' }), line({ ...buy, date: '31/04/2026' }), line({ ...buy, symbol: '' }), line({ date: '2026-03-03', type: 'withdrawal', amount: -500 }), line({ date: '2026-03-03', type: 'deposit' })]);
  assert.equal(r.txns.length, 2); assert.equal(r.txns[1].amount, 500);
  const w = r.warnings.join('\n');
  for (const re of [/row 3: .*future/i, /row 4: .*2026-02-30.*does not exist/i, /row 5: .*quantity/i, /row 6: .*price/i, /row 7: .*fees/i, /row 8: .*quantity/i, /row 9: .*price/i, /row 10: .*31\/04\/2026.*does not exist/i, /row 11: .*share/i, /row 13: .*amount/i]) assert.match(w, re);
  assert.equal(r.warnings.length, 10);
  assert.equal(read([line({ ...buy, price: 0, amount: 0, fees: 0, note: 'Bonus shares' })]).txns.length, 1, 'bonus shares cost nothing');
}
assert.equal(P.parseDate('29/02/2028'), '2028-02-29'); assert.equal(P.parseDate('2026-02-29'), ''); assert.equal(P.parseDate('31-Nov-2026'), ''); assert.equal(P.parseDate('2026-13-01'), '');

// ---- the same file again: nothing new. Two identical trades in one file are two trades.
{
  const rows = [line(buy), line(buy), line({ date: '2026-03-01', type: 'deposit', amount: 5000 })]; const save = (r, saved = []) => P.withRefs(r.txns.map((t) => ({ ...t, broker: t.broker || 'faida' })), saved);
  const a = save(read(rows)); assert.equal(a.rows.length, 3); assert.equal(new Set(a.rows.map((t) => `${t.kind}|${t.ref}`)).size, 3); assert.ok(a.rows.every((t) => t.ref)); assert.equal(a.known, 0);
  const b = save(read(rows)); assert.deepEqual(b.rows.map((t) => t.ref), a.rows.map((t) => t.ref), 'the database then skips them');
  // linking a share to a ticker later does not change its reference
  assert.equal(P.withRefs([{ ...a.rows[0], ref: null, symbol: 'KCB' }], []).rows[0].ref, a.rows[0].ref);
  // rows saved before this rule have no reference: they are recognised by what they say, each one once
  const old = a.rows.slice(0, 1).map((t) => ({ ...t, ref: null })); const c = save(read(rows), old); assert.equal(c.known, 1); assert.equal(c.rows.length, 2);
  // a different broker is a different trade; a row with its own reference keeps it
  assert.equal(save(read(rows), old.map((t) => ({ ...t, broker: 'dyer' }))).known, 0);
  assert.equal(save(read([line({ ...buy, ref: 'CN1' })]), old).rows[0].ref, 'CN1');
}

// ---- export and import again: same trades, same brokers, same notes
{
  const tx = [{ ...P.parseStatement(`${H}\n${line(buy)}`, live, { today }).txns[0], broker: 'ziidi' }, { date: '2026-04-01', kind: 'dividend', symbol: 'KCB', name: 'KCB', amount: 95, fees: 0, note: 'Paid to M-PESA or bank', broker: 'aib-axys' }, { date: '2026-04-02', kind: 'buy', symbol: 'KCB', name: 'KCB', qty: 10, price: 50, amount: 510, fees: 10, note: 'a "quoted", note', broker: 'custom:My Own Broker', ref: 'R1' }];
  const back = P.parseStatement(P.exportCsv(tx), live, { today });
  assert.deepEqual(back.warnings, []); assert.deepEqual(back.txns.map((t) => [t.date, t.kind, t.symbol, t.qty || 0, t.price || 0, t.amount, t.fees, t.note, t.ref || null]), tx.map((t) => [t.date, t.kind, t.symbol, t.qty || 0, t.price || 0, t.amount, t.fees, t.note || '', t.ref || null]));
  assert.deepEqual(back.txns.map((t) => t.broker), ['ziidi', 'aib-axys', 'custom:My Own Broker']);
  // files exported before the column existed carry the broker in the note
  const oldFile = P.parseStatement(`date,type,symbol,quantity,price,fees,amount,ref,note,currency,rate\n2026-04-01,dividend,KCB,,,,95,,AIB-AXYS Africa · Paid to M-PESA or bank,KES,\n2026-04-01,deposit,,,,,95,,Ziidi Trader (M-PESA),KES,\n`, live, { today });
  assert.deepEqual(oldFile.txns.map((t) => [t.broker, t.note]), [['aib-axys', 'Paid to M-PESA or bank'], ['ziidi', '']]);
  assert.equal(read([line({ ...buy, broker: 'Nobody Ltd' })]).txns[0].broker, 'custom:Nobody Ltd'); // a broker that is not on the list, as when typed in
  assert.equal(read([line({ ...buy, broker: 'faida investment bank' })]).txns[0].broker, 'faida');
}

// ---- sold and bought back on one day: the statement's order counts, unless it would sell shares not yet held
{
  const T = (kind, qty, price, seq, date = '2026-05-04') => ({ broker: 'x', kind, date, symbol: 'SCOM', name: 'SCOM', qty, price, fees: 0, amount: qty * price, seq, source: 'statement' });
  const first = T('buy', 100, 20, 0, '2026-05-01');
  assert.equal(P.compute([first, T('sell', 100, 25, 1), T('buy', 100, 24, 2)]).realisedTotal, 500);
  assert.equal(P.compute([first, T('buy', 100, 24, 1), T('sell', 100, 25, 2)]).realisedTotal, 300);
  const day = P.compute([T('sell', 100, 25, 1), T('buy', 100, 24, 2)]); assert.equal(day.realisedTotal, 100); assert.equal(day.warnings.length, 0);
  assert.equal(P.compute([first, { ...T('sell', 100, 25, 0), source: 'manual' }, { ...T('buy', 100, 24, 0), source: 'manual' }]).realisedTotal, 300, 'typed in by hand: the order is not known');
}
console.log('import: all checks passed');
