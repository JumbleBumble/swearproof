import assert from 'node:assert/strict';
import { Swearproof } from 'swearproof';

const prefix = new Swearproof({ blockedWords: ['cat*'] });
const suffix = new Swearproof({ blockedWords: ['*cat'] });
const contains = new Swearproof({ blockedWords: ['*cat*'] });

assert.equal(prefix.hasMatch('catapult'), true);
assert.equal(suffix.hasMatch('bobcat'), true);
assert.equal(contains.hasMatch('scatter'), true);
assert.equal(
    new Swearproof({ blockedWords: ['cat'] }).hasMatch('scatter'),
    false,
);
console.log('Wildcard examples passed.');
