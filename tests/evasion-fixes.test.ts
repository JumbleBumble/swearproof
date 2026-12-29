import { describe, expect, it } from 'vitest';
import { Swearproof } from '../src/index.js';

const blockedWords = ['fuck', 'shit', 'ass', 'asshole'];

describe('orientation candidates', () => {
    it.each([16, 40, 1_000])(
        'checks a word after %i rotated words',
        (count) => {
            const detector = new Swearproof({ blockedWords: ['shit'] });
            const text = `${'ʇǝƃɹɐʇ '.repeat(count)}ʇıɥs`;
            const detail = detector.analyzeDetailed(text);

            expect(detail.complete).toBe(true);
            expect(detector.hasMatch(text)).toBe(true);
        },
    );
});

describe('letter and digit codes', () => {
    const detector = new Swearproof({ blockedWords });

    it.each(['the A55 road', 'room A455', 'row A55.'])(
        'reports %s for review only',
        (text) => {
            expect(detector.analyze(text)).not.toBeNull();
            expect(detector.hasMatch(text)).toBe(false);
        },
    );

    it.each(['a55', 'A55HOLE', 'SH1T'])('still enforces %s', (text) => {
        expect(detector.hasMatch(text)).toBe(true);
    });
});

describe('masked words', () => {
    const detector = new Swearproof({ blockedWords, masking: true });
    const masked = ['f@ck', 'f*ck', 'f**k', 'sh#t', 'oh F**K.'];

    it.each(masked)('reports %s for review only', (text) => {
        expect(detector.analyze(text)?.matches[0]).toMatchObject({
            methodIds: ['masked'],
            disposition: 'informational',
        });
        expect(detector.hasMatch(text)).toBe(false);
        expect(detector.censor(text)).toBe(text);
    });

    it('is off by default', () => {
        const plain = new Swearproof({ blockedWords });
        for (const text of masked) expect(plain.analyze(text)).toBeNull();
    });

    it.each(['f***', '**ck', 'a*s', 'x f*ckle', 'f*ck9', 'a*b + c*d', 'C#'])(
        'ignores %s',
        (text) => {
            expect(detector.analyze(text)).toBeNull();
        },
    );

    it('respects the allowlist', () => {
        const allowing = new Swearproof({
            blockedWords,
            allowedWords: ['sh#t'],
            masking: true,
        });
        expect(allowing.analyze('sh#t')).toBeNull();
    });

    it('rejects a non boolean option', () => {
        expect(Swearproof.validateOptions({ masking: 'yes' })).not.toHaveLength(
            0,
        );
    });
});

describe('ascii letter aliases', () => {
    it('still reads l as i', () => {
        const detector = new Swearproof({ blockedWords: ['shit'] });

        expect(detector.analyze('shlt')).not.toBeNull();
    });
});

describe('masked term lengths', () => {
    it('counts astral letters once', () => {
        const detector = new Swearproof({
            blockedWords: ['𝔞𝔟𝔠𝔡'],
            masking: true,
        });

        expect(detector.analyze('𝔞**𝔡')?.matches[0]?.methodIds).toEqual([
            'masked',
        ]);
    });
});
