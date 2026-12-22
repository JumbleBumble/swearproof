import assert from 'node:assert/strict';
import { censorResult, getMatchRanges, Swearproof } from 'swearproof';

const detector = new Swearproof({ blockedWords: ['example'] });
const text = 'Hello ｅｘａｍｐｌｅ!';
const result = detector.analyze(text);

assert.equal(detector.censor(text), 'Hello *******!');
assert.equal(
    censorResult(text, result, { replacement: '[hidden]' }),
    'Hello [hidden]!',
);
assert.deepEqual(
    getMatchRanges(text, result).map(({ start, end }) => ({ start, end })),
    [{ start: 6, end: 13 }],
);
console.log(censorResult(text, result, { replacement: '[hidden]' }));
