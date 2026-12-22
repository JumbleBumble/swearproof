import assert from 'node:assert/strict';
import { Swearproof } from 'swearproof';

const detector = new Swearproof({ blockedWords: ['target'] });
const parts = [
    { id: 'first', text: 'tar' },
    { id: 'second', text: 'get' },
];
const result = detector.analyzeFragments(parts, { join: 'direct' });
assert.equal(result?.disposition, 'actionable');
assert.deepEqual(result?.matches[0].fragmentSpans, [
    { fragmentId: 'first', sourceSpans: [{ start: 0, end: 3 }] },
    { fragmentId: 'second', sourceSpans: [{ start: 0, end: 3 }] },
]);
console.log(result?.matches[0].fragmentSpans);
