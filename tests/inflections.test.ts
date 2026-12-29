import { describe, expect, it } from 'vitest';
import { Swearproof } from '../src/index.js';
import type { SwearproofOptions } from '../src/index.js';

const blockedWords = ['fuck', 'shit', 'ass', 'bitch', 'butt', 'douche', 'ho'];

function censor(text: string, options: SwearproofOptions = {}) {
    return new Swearproof({
        blockedWords,
        inflections: true,
        ...options,
    }).censor(text);
}

describe('inflections', () => {
    it.each([
        'fucks',
        'fucked',
        'asses',
        'assed',
        'bitches',
        'butts',
        'douches',
        'douched',
        'hoes',
        'FUCKED',
        'fuuucks',
        'f.u.c.k.e.d',
        'f u c k s',
        'sh1ts',
        'fuck$',
        'ｆｕｃｋｓ',
        'fu\u200Bcked',
    ])('matches all of %s', (text) => {
        expect(censor(text)).toBe('*'.repeat([...text].length));
    });

    it.each([
        'buttes',
        'fucking',
        'fucker',
        'assess',
        'assessed',
        'shitty',
        'passes',
    ])('leaves %s alone', (text) => {
        expect(censor(text)).toBe(text);
    });

    it.each([
        ['shit 5 times', '**** 5 times'],
        ['ask that ass Ed', 'ask that *** Ed'],
        ['fuck s', '**** s'],
    ])('does not join a separate word in %s', (text, expected) => {
        expect(censor(text)).toBe(expected);
    });

    it('reports the configured word once', () => {
        const detector = new Swearproof({ blockedWords, inflections: true });
        expect(detector.analyze("fuck's")?.matches).toHaveLength(1);
        expect(detector.analyze('asses')?.words).toEqual(['ass']);
    });

    it('is off by default', () => {
        const detector = new Swearproof({ blockedWords });
        expect(detector.hasMatch('fucks')).toBe(false);
    });

    it('keeps allowlist entries exact', () => {
        const options = { allowedWords: ['butts'] };
        expect(censor('butts', options)).toBe('butts');
        expect(censor('butted', options)).toBe('******');
    });

    it('combines with a prefix wildcard', () => {
        const options = { blockedWords: ['*hole'] };
        expect(censor('assholes', options)).toBe('ass*****');
    });

    it('applies across fragments', () => {
        const detector = new Swearproof({ blockedWords, inflections: true });
        const result = detector.analyzeFragments([
            { id: 'a', text: 'bit' },
            { id: 'b', text: 'ches' },
        ]);
        expect(result?.words).toEqual(['bitch']);
    });

    it('rejects a non-boolean value', () => {
        expect(
            Swearproof.validateOptions({ inflections: 'yes' }),
        ).toMatchObject([{ path: 'inflections' }]);
    });
});
