import assert from 'node:assert/strict';
import { Swearproof } from 'swearproof';

const detector = new Swearproof({
    rules: [{ id: 'rule-1', term: 'target', mode: 'keyword' }],
    privacy: { retainInput: false },
});
const summary = detector.analyzeSummary('target');
assert.ok(summary);
assert.equal(summary.matches[0].ruleId, 'rule-1');
assert.equal('word' in summary.matches[0], false);
assert.equal('evidence' in summary.matches[0], false);
console.log(summary);
detector.clearCache();
