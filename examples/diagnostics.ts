import assert from 'node:assert/strict';
import { Swearproof, SwearproofRangeError } from 'swearproof';

const detector = new Swearproof({
    rawBlockedPatterns: ['x'],
    budget: { maximumMatches: 1 },
});
const diagnostic = detector.analyzeDetailed('xx');
assert.equal(diagnostic.complete, false);
assert.equal(diagnostic.aborted, true);
assert.equal(diagnostic.result, null);
assert.ok(diagnostic.limitations.includes('match-budget'));
assert.throws(
    () => detector.hasMatch('xx'),
    (error) =>
        error instanceof SwearproofRangeError &&
        error.code === 'scan-match-limit',
);
console.log(diagnostic);
