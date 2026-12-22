import { describe, expect, it } from 'vitest';
import fc from 'fast-check';

import { Swearproof } from '../dist/index.js';

describe('Swearproof', () => {
    it('matches configured words and keeps empty configuration inactive', () => {
        expect(new Swearproof().analyze('ordinary profanity')).toBeNull();
        expect(
            new Swearproof({ blockedWords: ['example'] }).hasMatch(
                'an example',
            ),
        ).toBe(true);
        expect(
            new Swearproof({ blockedWords: ['example'] }).hasMatch('examples'),
        ).toBe(false);
    });

    it('supports substring wildcards, literal patterns, and allowlists', () => {
        const detector = new Swearproof({
            blockedWords: ['*needle*'],
            rawBlockedPatterns: ['[raw]'],
            allowedWords: ['needlessly'],
        });

        expect(detector.analyze('needle')).not.toBeNull();
        expect(detector.analyze('needlessly')).toBeNull();
        expect(
            detector.analyze('literal [raw] value')?.matches[0]?.methodIds,
        ).toEqual(['raw-literal']);
    });

    it('preserves distinct occurrences and UTF-16 source offsets', () => {
        const detector = new Swearproof({ blockedWords: ['example'] });
        const result = detector.analyze('😀 example and example');

        expect(result?.matches).toHaveLength(2);
        expect(result?.matches.map((match) => match.sourceSpans)).toEqual([
            [{ start: 3, end: 10 }],
            [{ start: 15, end: 22 }],
        ]);
    });

    it('allows supported wildcard orientation matches but keeps short results informational', () => {
        const actionable = new Swearproof({
            blockedWords: ['*target*'],
        }).analyze('ʇǝƃɹɐʇ');
        expect(actionable?.disposition).toBe('actionable');
        expect(actionable?.matches[0]?.methodIds).toEqual(['orientation']);

        const informational = new Swearproof({
            blockedWords: ['*eye*'],
        }).analyze('ǝʎǝ');
        expect(
            informational?.matches.find((match) =>
                match.methodIds.includes('orientation'),
            )?.disposition,
        ).toBe('informational');
    });

    it('supports exact prefix suffix and substring wildcard orientation boundaries', () => {
        const exact = new Swearproof({ blockedWords: ['target'] }).analyze(
            'prefix ʇǝƃɹɐʇ suffix',
        );
        expect(
            exact?.matches.some((match) =>
                match.methodIds.includes('orientation'),
            ),
        ).toBe(true);

        const prefix = new Swearproof({ blockedWords: ['*target'] }).analyze(
            'unrelated ʇǝƃɹɐʇ',
        );
        expect(
            prefix?.matches.some((match) =>
                match.methodIds.includes('orientation'),
            ),
        ).toBe(true);

        const suffix = new Swearproof({ blockedWords: ['target*'] }).analyze(
            'prefix ʇǝƃɹɐʇ',
        );
        expect(
            suffix?.matches.some((match) =>
                match.methodIds.includes('orientation'),
            ),
        ).toBe(true);

        const substring = new Swearproof({
            blockedWords: ['*target*'],
        }).analyze('xʇǝƃɹɐʇy');
        expect(
            substring?.matches.some((match) =>
                match.methodIds.includes('orientation'),
            ),
        ).toBe(true);
    });

    it('finds cross-fragment matches and reports per-fragment ownership', () => {
        const result = new Swearproof({
            blockedWords: ['target'],
        }).analyzeFragments([
            { id: 'one', text: 'tar' },
            { id: 'two', text: 'get' },
        ]);

        expect(result?.matches[0]?.fragmentIds).toEqual(['one', 'two']);
        expect(result?.matches[0]?.fragmentSpans).toEqual([
            { fragmentId: 'one', sourceSpans: [{ start: 0, end: 3 }] },
            { fragmentId: 'two', sourceSpans: [{ start: 0, end: 3 }] },
        ]);
    });

    it('finds cross-fragment orientation matches without elevating informational results', () => {
        const result = new Swearproof({
            blockedWords: ['*target*'],
        }).analyzeFragments([
            { id: 'one', text: 'ʇǝƃ' },
            { id: 'two', text: 'ɹɐʇ' },
        ]);

        expect(result?.disposition).toBe('actionable');
        expect(result?.matches[0]?.methodIds).toEqual(['orientation']);
        expect(result?.matches[0]?.fragmentIds).toEqual(['one', 'two']);
    });

    it('keeps underlying evidence when transformed matches are informational', () => {
        const result = new Swearproof({
            blockedWords: ['target'],
            steganography: { enabled: true, action: 'log' },
        }).analyze('prefix \u202etarget\u202c suffix');

        const transformed = result?.matches.filter((match) =>
            match.methodIds.some(
                (methodId) =>
                    methodId === 'bidi-visual' || methodId === 'glyphcrypt',
            ),
        );
        for (const match of transformed ?? []) {
            expect(match.disposition).toBe('informational');
            expect(match.evidence.length).toBeGreaterThan(0);
        }
    });

    it('rejects invalid and excessive input instead of silently truncating', () => {
        expect(
            () => new Swearproof({ blockedWords: ['x'.repeat(257)] }),
        ).toThrow(RangeError);
        expect(() =>
            new Swearproof({ blockedWords: ['x'] }).analyze('x'.repeat(16_385)),
        ).toThrow(RangeError);
        expect(() =>
            new Swearproof().analyzeFragments([
                { id: 'same', text: 'a' },
                { id: 'same', text: 'b' },
            ]),
        ).toThrow(RangeError);
    });

    it('isolates detector configuration and bounded cache state', () => {
        const first = new Swearproof({
            blockedWords: ['target'],
            allowedWords: ['targeting'],
        });
        const second = new Swearproof({ blockedWords: ['*target*'] });

        expect(first.analyze('targeting')).toBeNull();
        expect(second.analyze('targeting')?.disposition).toBe('actionable');

        for (let index = 0; index < 80; index++) {
            first.analyze(`target${index}`);
        }
        const cache = (
            first as unknown as {
                trackedTextCache: Map<string, unknown>;
            }
        ).trackedTextCache;
        expect(cache.size).toBeLessThanOrEqual(64);
    });

    it('bounds adversarial repeated-character matching deterministically', () => {
        const detector = new Swearproof({
            blockedWords: ['a'.repeat(48)],
        });
        const adversarial = 'a'.repeat(47) + '-'.repeat(960) + 'b';
        const started = process.hrtime.bigint();
        expect(detector.analyze(adversarial)).toBeNull();
        const elapsedMilliseconds =
            Number(process.hrtime.bigint() - started) / 1_000_000;
        expect(elapsedMilliseconds).toBeLessThan(250);
    });

    it('does not activate ASCII skeleton enforcement beside unrelated Unicode', () => {
        const detector = new Swearproof({ blockedWords: ['example'] });
        expect(detector.analyze('example')).not.toBeNull();
        expect(detector.analyze('example 日')).not.toBeNull();
        expect(detector.analyze('example 😀')).not.toBeNull();
        expect(detector.analyze('example café')).not.toBeNull();
    });

    it('produces equivalent cold and warm cache results across representations', () => {
        const detector = new Swearproof({
            blockedWords: ['*target*'],
        });
        const first = detector.analyze('😀 target');
        const second = detector.analyze('target');
        const third = detector.analyze('😀 target');
        expect(second?.disposition).toBe('actionable');
        expect(third).toEqual(first);
        expect(first?.matches[0]?.sourceSpans).toEqual([{ start: 3, end: 9 }]);
        detector.clearCache();
        expect(detector.analyze('😀 target')).toEqual(first);
    });

    it('disables caching without changing detection results', () => {
        const detector = new Swearproof({
            blockedWords: ['*target*'],
            cache: { enabled: false, maximumEntries: 16 },
        });
        expect(detector.analyze('target')).toEqual(detector.analyze('target'));
    });

    it('preserves source ownership for equivalent normalized representations', () => {
        const detector = new Swearproof({ blockedWords: ['example'] });
        const fullwidth = detector.analyze('ｅｘａｍｐｌｅ');
        const ordinary = detector.analyze('example');
        const fullwidthWarm = detector.analyze('ｅｘａｍｐｌｅ');
        expect(fullwidth?.matches).toEqual(fullwidthWarm?.matches);
        expect(ordinary?.matches[0]?.sourceSpans).toEqual([
            { start: 0, end: 7 },
        ]);
        expect(fullwidth?.matches[0]?.sourceSpans).toEqual([
            { start: 0, end: 7 },
        ]);
    });

    it('restores extra repetitions and separated repetitions', () => {
        const target = new Swearproof({ blockedWords: ['target'] });
        expect(target.hasMatch('tttarget')).toBe(true);
        expect(target.hasMatch('taaarget')).toBe(true);
        expect(target.hasMatch('t-a-a-a-r-g-e-t')).toBe(true);
        expect(target.hasMatch('taet')).toBe(false);

        const doubleLetter = new Swearproof({ blockedWords: ['book'] });
        expect(doubleLetter.hasMatch('bok')).toBe(false);
        expect(doubleLetter.hasMatch('book')).toBe(true);
        expect(doubleLetter.hasMatch('boook')).toBe(true);
    });

    it('preserves alias and literal punctuation semantics', () => {
        expect(
            new Swearproof({ blockedWords: ['target'] }).hasMatch('t@rget'),
        ).toBe(true);
        expect(
            new Swearproof({ blockedWords: ['pass'] }).hasMatch('p@ss'),
        ).toBe(true);
        expect(
            new Swearproof({ blockedWords: ['list'] }).hasMatch('l!st'),
        ).toBe(true);
        expect(
            new Swearproof({ blockedWords: ['text'] }).hasMatch('te$t'),
        ).toBe(false);
        expect(
            new Swearproof({ blockedWords: ['target'] }).hasMatch('+arget'),
        ).toBe(true);
        expect(
            new Swearproof({ blockedWords: ['te$t'] }).hasMatch('te$t'),
        ).toBe(true);
    });

    it('uses astral code points and keeps UTF-16 source spans valid', () => {
        const detector = new Swearproof({ blockedWords: ['target'] });
        for (const text of ['😀target', 'target😀', '😀ta😀rget']) {
            const result = detector.analyze(text);
            if (result) {
                for (const match of result.matches) {
                    for (const span of match.sourceSpans) {
                        expect(span.start).toBeGreaterThanOrEqual(0);
                        expect(span.end).toBeLessThanOrEqual(text.length);
                        expect(span.start).toBeLessThan(span.end);
                        expect(
                            span.start > 0 &&
                                /[\uDC00-\uDFFF]/u.test(text[span.start]),
                        ).toBe(false);
                    }
                }
            }
        }
        expect(detector.analyze('target')?.matches[0]?.sourceSpans).toEqual([
            { start: 0, end: 6 },
        ]);
    });

    it('rejects excessive configuration lists and cache weights remain bounded', () => {
        expect(
            () =>
                new Swearproof({
                    blockedWords: Array.from({ length: 1_025 }, () => 'x'),
                }),
        ).toThrow(RangeError);
        expect(
            () =>
                new Swearproof({
                    blockedWords: ['x'.repeat(256).repeat(65)],
                }),
        ).toThrow(RangeError);
    });

    it('has deterministic cache-equivalent UTF-16-safe property results', () => {
        fc.assert(
            fc.property(
                fc.string({ minLength: 0, maxLength: 80 }),
                (suffix) => {
                    const text = `😀 target ${suffix}`;
                    const enabled = new Swearproof({
                        blockedWords: ['target'],
                    });
                    const disabled = new Swearproof({
                        blockedWords: ['target'],
                        cache: { enabled: false },
                    });
                    const first = enabled.analyze(text);
                    const warm = enabled.analyze(text);
                    const uncached = disabled.analyze(text);
                    expect(warm).toEqual(first);
                    expect(uncached).toEqual(first);
                    for (const match of first?.matches ?? []) {
                        for (const span of match.sourceSpans) {
                            expect(span.start).toBeGreaterThanOrEqual(0);
                            expect(span.end).toBeLessThanOrEqual(text.length);
                            expect(span.start).toBeLessThan(span.end);
                        }
                    }
                },
            ),
            { numRuns: 40, seed: 7_4_4_0 },
        );
    });
});
