import assert from 'node:assert/strict';
import { Swearproof } from 'swearproof';

const detector = new Swearproof({ blockedWords: ['target'] });
const text = '😀 tаrget'; // The second letter of the term is Cyrillic.
const result = detector.analyze(text);
assert.ok(result);
const match = result.matches[0];
assert.equal(match.word, 'target');
assert.deepEqual(match.sourceSpans, [{ start: 3, end: 9 }]);
console.log({
    confidence: match.confidence,
    disposition: match.disposition,
    evidence: match.evidence,
});
