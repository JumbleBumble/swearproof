import assert from 'node:assert/strict';
import { Swearproof } from 'swearproof';

const detector = new Swearproof({
    blockedWords: ['*cat*'],
    allowedWords: ['scatter'],
});

assert.equal(detector.hasMatch('scatter'), false);
assert.equal(detector.hasMatch('scatter cat'), true);
console.log(detector.analyze('scatter cat'));
