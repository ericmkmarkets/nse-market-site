// Column sorting: numbers must be read whole (22 Dec 2026 bug: the first digit was taken for a sign).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const window = {};
const document = { addEventListener() {}, querySelectorAll: () => [] };
vm.runInNewContext(readFileSync(new URL('../site/assets/js/tables.js', import.meta.url), 'utf8'), { window, document });
const { asNum } = window.MPTables;

const cases = { '60.00': 60, '4.00': 4, '900.00': 900, '2.03': 2.03, '7': 7, '1,234.50': 1234.5, '0.25': 0.25, '+0.25%': 0.25, '-5.06%': -5.06, '−3.23%': -3.23, 'KES 12.5bn': 12.5e9, '$64,000': 64000, 'Banking': null };
for (const [text, want] of Object.entries(cases)) assert.equal(asNum(text), want, text);

const prices = ['60.00', '4.00', '9.00', '900.00', '2.03', '5.06', '7.14', '6.20'];
assert.deepEqual([...prices].sort((a, b) => asNum(a) - asNum(b)), ['2.03', '4.00', '5.06', '6.20', '7.14', '9.00', '60.00', '900.00']);
console.log('tables: all checks passed');
