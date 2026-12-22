import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { Swearproof } from '../dist/index.js';

function keywordSpans(detector: Swearproof, sample: string) {
    return (
        detector
            .analyze(sample)
            ?.matches.filter((match) =>
                match.methodIds.includes('unicode-keyword'),
            )
            .map((match) => match.sourceSpans) ?? []
    );
}

describe('keyword alignment and source offsets', () => {
    it.each([
        ['milk', 'milk'],
        ['milk', 'miiilk'],
        ['il', 'i1il'],
        ['mill', 'm-i-l-l'],
        ['i1', 'i1'],
        ['i!', 'i!'],
        ['list', 'l!st'],
        ['şil', 'şil'],
        ['izimiğildatiK', 'izimiğildatiK'],
        ['𠀀中', '𠀀中'],
        ['𐐀𐐂', '𐐨𐐪'],
        ['a😀b', 'a😀b'],
    ])('matches %s against %s through the keyword method', (word, sample) => {
        const detector = new Swearproof({ blockedWords: [word] });
        expect(keywordSpans(detector, '😀 ' + sample)).toEqual([
            [{ start: 3, end: 3 + sample.length }],
        ]);
    });

    it.each([
        ['mill', 'mil'],
        ['milk', 'milks'],
        ['milk', 'smilk'],
        ['i1', 'i'],
        ['l!', 'l'],
        ['𠀀中', '𠀁中'],
        ['𠀀中', '𠀁𠀀中'],
        ['𠀀中', '𠀀中𠀁'],
        ['a😀b', 'a😃b'],
    ])(
        'rejects incomplete or out-of-boundary %s against %s',
        (word, sample) => {
            expect(
                keywordSpans(new Swearproof({ blockedWords: [word] }), sample),
            ).toEqual([]);
        },
    );

    it('keeps a later occurrence when the earlier alias sequence is allowed', () => {
        const detector = new Swearproof({
            blockedWords: ['milk*'],
            allowedWords: ['milkshake'],
        });
        expect(keywordSpans(detector, 'milkshake milk')).toEqual([
            [{ start: 10, end: 14 }],
        ]);
    });

    it('keeps only the allowed astral occurrence suppressed', () => {
        const detector = new Swearproof({
            blockedWords: ['*𠀀中*'],
            allowedWords: ['𠀀中文'],
        });
        expect(keywordSpans(detector, '𠀀中文 𠀀中')).toEqual([
            [{ start: 5, end: 8 }],
        ]);
    });

    it('matches normalized literal words across overlapping and astral characters', () => {
        fc.assert(
            fc.property(
                fc.array(fc.constantFrom(...'ai1l!b6g@ts$z7+𠀀𠀁𐐀şğα界'), {
                    minLength: 3,
                    maxLength: 12,
                }),
                (characters) => {
                    const word = characters.join('');
                    const detector = new Swearproof({ blockedWords: [word] });
                    expect(keywordSpans(detector, word)).toContainEqual([
                        { start: 0, end: word.length },
                    ]);
                },
            ),
            { seed: 0x710, numRuns: 100 },
        );
    });

    it('includes repeated letters in wildcard source offsets', () => {
        const detector = new Swearproof({ blockedWords: ['*milk*'] });
        expect(keywordSpans(detector, 'xmiiilkkky')).toEqual([
            [{ start: 1, end: 9 }],
        ]);
    });

    it('preserves a successful greedy match when an earlier split is possible', () => {
        const detector = new Swearproof({ blockedWords: ['*il*'] });
        expect(keywordSpans(detector, 'i1iɩ')).toContainEqual([
            { start: 0, end: 4 },
        ]);
    });

    it('separates a candidate from an actionable orientation match', () => {
        const detector = new Swearproof({ blockedWords: ['izimiğildatiK'] });
        const sample = 'Kitaplığımızı';
        const result = detector.analyze(sample);
        expect(
            result?.matches.find((match) =>
                match.methodIds.includes('orientation'),
            ),
        ).toMatchObject({
            disposition: 'informational',
            sourceSpans: [{ start: 0, end: sample.length }],
        });
        expect(detector.hasMatch(sample)).toBe(false);
    });
});
