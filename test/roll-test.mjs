// Which digits roll, and through what, when a figure changes.
import assert from 'node:assert/strict';
import '../site/assets/js/roll.js';
const steps = globalThis.MPRoll.steps;
assert.deepEqual(steps('171.90', '172.05').map((x) => x.run ? x.run.join('') : x.c), ['1', '7', '12', '.', '90', '012345']);          // each wheel turns forward for a rise
assert.deepEqual(steps('172.05', '171.90').map((x) => x.run ? x.run.join('') : x.c), ['1', '7', '21', '.', '09', '543210']);          // and back for a fall
assert.deepEqual(steps('', '95.1').map((x) => x.run ? x.run.join('') : x.c), ['0123456789', '012345', '.', '01']);              // the first time from nought
assert.deepEqual(steps('KES 999.00', 'KES 1,000.00').map((x) => x.run ? x.run.join('') : x.c), ['K', 'E', 'S', ' ', '01', ',', '90', '90', '90', '.', '0', '0']); // lined up from the right
assert.deepEqual(steps('5', '5').map((x) => x.run ? 1 : x.c), ['5']); assert.equal(steps('1', '••••').some((x) => x.run), false);
for (const [a, b] of [['1.23', '45.67'], ['', '-3,204.11'], ['99', '1']]) assert.equal(steps(a, b).map((x) => x.c).join(''), b); // what it ends on is always the figure itself
console.log('roll: ok');
