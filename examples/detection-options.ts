import assert from 'node:assert/strict';
import { Swearproof } from 'swearproof';

const normal = new Swearproof({ blockedWords: ['target'] });
const strict = new Swearproof({
    blockedWords: ['target'],
    detection: {
        separators: false,
        leetspeak: false,
        repetitions: false,
        confusables: false,
        orientation: false,
        bidirectional: false,
    },
});
assert.equal(normal.hasMatch('t.a.r.g.e.t'), true);
assert.equal(strict.hasMatch('t.a.r.g.e.t'), false);
assert.equal(strict.hasMatch('ｔａｒｇｅｔ'), true); // Baseline normalization remains active.
console.log(strict.analyzeDetailed('target').disabledTechniques);
