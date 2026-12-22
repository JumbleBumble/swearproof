import { describe, expect, it } from 'vitest';

import { Swearproof } from '../../dist/index.js';
import {
    createOrientationRepresentations,
    summarizeOrientationMatchEvidence,
} from '../../src/transformations/orientation.js';

describe('match-local orientation enforcement', () => {
    it.each([
        ['ɐʇǝpnq', 1, 6, 5, 2, 2],
        ['ʇǝɐppnq', 3, 7, 4, 0, 0],
        ['kırmızı', 0, 7, 3, 3, 0],
        ['ɔɹɔɹ', 0, 4, 4, 4, 1],
        ['ɹɹɹɹ', 0, 4, 4, 4, 1],
        ['ʇǝƁɹɐʇ', 0, 6, 6, 5, 4],
        ['ɹǝɓɓıu', 0, 6, 6, 5, 2],
        ['ןןןן', 0, 4, 4, 4, 0],
        ['ԀԀԀԀ', 0, 4, 4, 4, 0],
        ['ɐʇǝᗺ', 0, 4, 4, 4, 3],
        ['ǝʇɐԀ', 0, 4, 4, 4, 3],
        ['ǝʞoɾ', 0, 4, 3, 3, 2],
        ['😀 ʇǝƃɹɐʇ', 3, 9, 6, 6, 4],
    ] as const)(
        'counts actual matched sources for %s',
        (sample, start, end, total, nonAscii, anchors) => {
            const candidates = createOrientationRepresentations(sample);
            expect(candidates).toHaveLength(1);
            const summary = summarizeOrientationMatchEvidence(
                candidates[0].transformed,
                [{ start, end }],
            );
            expect(summary.mappingEvidence).toHaveLength(total);
            expect(summary.nonAsciiCount).toBe(nonAscii);
            expect(summary.distinctAnchorCount).toBe(anchors);
            expect(summary.sufficient).toBe(nonAscii >= 3 && anchors >= 2);
        },
    );

    it.each([
        ['ɐʇǝpnq', 'budet*', 1, 6, 2, 2],
        ['ʇǝɐppnq', 'budd*', 3, 7, 0, 0],
        ['ɔɹɔɹ', 'rcrc', 0, 4, 4, 1],
        ['ɹɹɹɹ', 'rrrr', 0, 4, 4, 1],
        ['ןןןן', 'llll', 0, 4, 4, 0],
        ['ԀԀԀԀ', 'dddd', 0, 4, 4, 0],
    ] as const)(
        'retains insufficient-evidence matches as informational for %s',
        (sample, word, start, end, nonAscii, anchors) => {
            const match = new Swearproof({ blockedWords: [word] })
                .analyze(sample)
                ?.matches.find((item) =>
                    item.methodIds.includes('orientation'),
                );
            expect(match?.disposition).toBe('informational');
            expect(match?.sourceSpans).toEqual([{ start, end }]);
            const summary = match?.evidence.find(
                (entry) =>
                    entry.methodId === 'orientation' &&
                    entry.details?.transformation === 'upside-down',
            );
            expect(
                summary?.details?.contributingNonAsciiOrientationGlyphs,
            ).toBe(nonAscii);
            expect(summary?.details?.distinctOrientationAnchors).toBe(anchors);
            expect(
                match?.evidence.every(
                    (entry) => entry.disposition === 'informational',
                ),
            ).toBe(true);
        },
    );

    it.each([
        ['ʇǝƃɹɐʇ', 'target', 0, 6],
        ['ʇǝɓɹɐʇ', 'target', 0, 6],
        ['xʇǝƃɹɐʇ', 'target*', 1, 7],
        ['ʇǝƃɹɐʇx', '*target', 0, 6],
        ['xʇǝƃɹɐʇy', '*target*', 1, 7],
        ['😀 ʇǝƃɹɐʇ', 'target', 3, 9],
    ] as const)(
        'preserves supported orientation detection for %s',
        (sample, word, start, end) => {
            const detector = new Swearproof({ blockedWords: [word] });
            const match = detector
                .analyze(sample)
                ?.matches.find((item) =>
                    item.methodIds.includes('orientation'),
                );
            expect(match?.disposition).toBe('actionable');
            expect(match?.sourceSpans).toEqual([{ start, end }]);
            expect(detector.hasMatch(sample)).toBe(true);
            for (const entry of match?.evidence ?? []) {
                for (const span of entry.sourceSpans ?? []) {
                    expect(span.start).toBeGreaterThanOrEqual(start);
                    expect(span.end).toBeLessThanOrEqual(end);
                }
            }
        },
    );

    it('does not elevate the Turkish collision across fragments', () => {
        const detector = new Swearproof({ blockedWords: ['izimrik'] });
        expect(
            detector.analyzeFragments([
                { id: 'one', text: 'kır' },
                { id: 'two', text: 'mızı' },
            ]),
        ).toBeNull();
    });

    it('preserves actionable cross-fragment rotation and its ownership', () => {
        const detector = new Swearproof({ blockedWords: ['target'] });
        const result = detector.analyzeFragments([
            { id: 'one', text: 'ʇǝƃ' },
            { id: 'two', text: 'ɹɐʇ' },
        ]);
        const match = result?.matches.find((item) =>
            item.methodIds.includes('orientation'),
        );
        expect(match?.disposition).toBe('actionable');
        expect(match?.fragmentSpans).toEqual([
            { fragmentId: 'one', sourceSpans: [{ start: 0, end: 3 }] },
            { fragmentId: 'two', sourceSpans: [{ start: 0, end: 3 }] },
        ]);
    });
});
