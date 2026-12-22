import { describe, expect, it } from 'vitest';

import { Swearproof } from '../../dist/index.js';
import {
    buildRotationMap,
    rotationProvenance,
    rotationSupport,
} from '../../src/transformations/orientation-map.js';
import { createOrientationRepresentations } from '../../src/transformations/orientation.js';

describe('orientation compatibility and evidence policy', () => {
    it('retains every existing relationship and its order', () => {
        const sources = 'bqdpnuosxzHIOSXZɐǝℲɥᴉʞɯɹʇʌʍʎ∀ᗺɔƆԀƎɟƃɓıɾן';
        const targets = 'qbpdunosxzHIOSXZ' + 'aefhikmrtvwy' + 'abccdefggijl';
        expect([...buildRotationMap()]).toEqual(
            [...sources].map((source, index) => [source, targets[index]]),
        );
    });

    it('classifies all 40 sources without enabling additional mappings', () => {
        const counts = new Map<string, number>();
        for (const source of buildRotationMap().keys()) {
            const support = rotationSupport(source);
            expect(support).toBeDefined();
            counts.set(support!, (counts.get(support!) ?? 0) + 1);
        }
        expect(Object.fromEntries(counts)).toEqual({
            'independently-selected': 27,
            'capital-shape-normalization': 3,
            'legacy-weak': 3,
            'reviewer-geometric': 4,
            'reviewer-moderate': 3,
        });
        expect(rotationSupport('ᵷ')).toBeUndefined();
        expect(buildRotationMap().has('ᵷ')).toBe(false);
        expect(rotationProvenance('B')).toContain('lowercase fallback');
        expect(rotationProvenance('ɓ')).toBe(
            'user-observed alternate rotated glyph',
        );
        expect(rotationProvenance('ı')).toBe(
            'user-observed alternate rotated glyph',
        );
    });

    it.each([
        ['ɐʇǝᗺ', 'beta', 'ᗺ'],
        ['ǝʇɐԀ', 'date', 'Ԁ'],
        ['ǝʞoɾ', 'joke', 'ɾ'],
    ])('retains weak legacy coverage for %s', (sample, target, glyph) => {
        const candidates = createOrientationRepresentations(sample);
        expect(candidates).toHaveLength(1);
        expect(candidates[0].transformed.value).toBe(target);
        expect(
            candidates[0].transformed.units.find(
                (unit) => unit.evidence?.source === glyph,
            )?.evidence?.provenance,
        ).toBe(
            'weak inherited compatibility approximation retained by project policy',
        );
        const match = new Swearproof({ blockedWords: [target] })
            .analyze(sample)
            ?.matches.find((item) => item.methodIds.includes('orientation'));
        expect(match?.disposition).toBe('actionable');
        expect(match?.sourceSpans).toEqual([{ start: 0, end: sample.length }]);
    });

    it.each([
        ['ʇɐoᗺ', 'boat'],
        ['ǝʌoԀ', 'dove'],
        ['ǝʞoɾ', 'joke'],
    ])(
        'uses the third mapped glyph to reach the candidate threshold in %s',
        (token, word) => {
            const [candidate] = createOrientationRepresentations(token);
            expect(candidate.evidenceCount).toBe(3);
            expect(candidate.transformed.value).toBe(word);
            expect(
                createOrientationRepresentations(token.slice(0, -1) + word[0]),
            ).toEqual([]);
            const result = new Swearproof({ blockedWords: [word] }).analyze(
                token,
            );
            expect(result?.matches).toContainEqual(
                expect.objectContaining({
                    methodIds: expect.arrayContaining(['orientation']),
                    disposition: 'actionable',
                }),
            );
        },
    );

    it.each([
        ['ɐʇǝᗺ', 'bet*', 'beta'],
        ['ǝʇɐԀ', '*ate', 'date'],
        ['ǝʞoɾ', '*oke', 'joke'],
    ])(
        'respects an exact allowlist entry for the wildcard %s',
        (token, pattern, word) => {
            const blockedWords = [pattern];
            expect(
                new Swearproof({ blockedWords }).analyze(token)?.disposition,
            ).toBe('informational');
            expect(
                new Swearproof({ blockedWords, allowedWords: [word] }).analyze(
                    token,
                ),
            ).toBeFalsy();
        },
    );

    it('keeps the known Turkish collision informational', () => {
        const sample = 'kırmızı';
        const target = 'izimrik';
        const detector = new Swearproof({ blockedWords: [target] });
        const result = detector.analyze(sample);
        const match = result?.matches.find((item) =>
            item.methodIds.includes('orientation'),
        );
        expect(result?.disposition).toBe('informational');
        expect(match?.disposition).toBe('informational');
        expect(match?.sourceSpans).toEqual([{ start: 0, end: sample.length }]);
        expect(detector.hasMatch(sample)).toBe(false);
        expect(
            match?.evidence.every(
                (entry) => entry.disposition === 'informational',
            ),
        ).toBe(true);
        expect(
            new Swearproof({
                blockedWords: [target],
                allowedWords: [target],
            }).analyze(sample),
        ).toBeNull();
    });
});
