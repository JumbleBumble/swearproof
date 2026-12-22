import assert from 'node:assert/strict';
import { Swearproof } from 'swearproof';

const detector = new Swearproof({
    rules: [
        {
            id: 'reserved',
            term: 'admin',
            mode: 'literal',
            boundary: 'whole-input',
            category: 'username',
        },
        {
            id: 'promotion',
            term: 'free coins',
            mode: 'keyword',
            action: 'review',
        },
    ],
});
assert.equal(detector.hasMatch('ADMIN'), true);
assert.equal(detector.hasMatch('admin123'), false);
assert.equal(detector.hasMatch('free coins'), false);
assert.equal(detector.analyze('free coins')?.disposition, 'informational');
console.log(detector.analyze('ADMIN'));
