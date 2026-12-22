import { describe, expect, it } from 'vitest';

import { Swearproof } from '../../dist/index.js';

describe('ASCII leetspeak policy', () => {
    it.each([
        ['caper', 'c4per'],
        ['caper', 'c@per'],
        ['cabin', 'ca8in'],
        ['petal', 'p3tal'],
        ['garden', '6arden'],
        ['garden', '9arden'],
        ['fish', 'f1sh'],
        ['fish', 'f!sh'],
        ['fish', 'f|sh'],
        ['calm', 'ca1m'],
        ['calm', 'ca!m'],
        ['calm', 'ca|m'],
        ['stone', 'st0ne'],
        ['stone', '5tone'],
        ['stone', '$tone'],
        ['stone', 's7one'],
        ['stone', 's+one'],
    ])('recognizes %s with the configured ASCII variant %s', (word, text) => {
        const detector = new Swearproof({ blockedWords: [word] });
        expect(detector.hasMatch(text)).toBe(true);
    });

    it('does not contaminate one ASCII alias with another normalized source', () => {
        const detector = new Swearproof({ blockedWords: ['f'] });
        expect(detector.hasMatch('s')).toBe(false);
    });
});
