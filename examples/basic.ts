import assert from 'node:assert/strict';
import { Swearproof } from 'swearproof';

const detector = new Swearproof({ blockedWords: ['example'] });

assert.equal(detector.hasMatch('hello'), false);
assert.equal(detector.hasMatch('example'), true);
assert.equal(detector.hasMatch('ｅｘａｍｐｌｅ'), true);
console.log(detector.hasMatch('ｅｘａｍｐｌｅ'));
