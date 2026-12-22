import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
    Swearproof,
    SWEARPROOF_LIMITS,
    type DetectionOptions,
} from '../dist/index.js';

const methods = (d: Swearproof, text: string) =>
    d.analyze(text)?.matches.flatMap((m) => m.methodIds) ?? [];
const detector = (detection: DetectionOptions = {}) =>
    new Swearproof({ blockedWords: ['target'], detection });

describe('optional detection techniques', () => {
    it.each([
        ['leetspeak', 't4rget'],
        ['separators', 't.a.r.g.e.t'],
        ['repetitions', 'tttarget'],
    ] as const)(
        'can disable %s without disabling plain keyword matching',
        (technique, text) => {
            expect(detector().hasMatch(text)).toBe(true);
            expect(detector({ [technique]: false }).hasMatch(text)).toBe(false);
            expect(detector({ [technique]: false }).hasMatch('target')).toBe(
                true,
            );
        },
    );
    it('disables visual mapping but preserves baseline normalization', () => {
        expect(detector().analyze('tаrget')).not.toBeNull();
        expect(detector({ confusables: false }).analyze('tаrget')).toBeNull();
        expect(detector({ confusables: false }).hasMatch('ｔａｒｇｅｔ')).toBe(
            true,
        );
        expect(detector({ confusables: false }).hasMatch('t4rget')).toBe(true);
    });
    it('disables orientation and bidi paths independently', () => {
        expect(methods(detector(), 'ʇǝƃɹɐʇ')).toContain('orientation');
        expect(
            methods(detector({ orientation: false }), 'ʇǝƃɹɐʇ'),
        ).not.toContain('orientation');
        expect(
            methods(detector(), '\u202eteg rat\u202c'.replace(' ', '')),
        ).toContain('bidi-visual');
        expect(
            methods(detector({ bidirectional: false }), '\u202etegrat\u202c'),
        ).not.toContain('bidi-visual');
    });
    it('retains exact repeated characters and configured phrases', () => {
        const d = new Swearproof({
            blockedWords: ['book', 'hello world'],
            detection: { repetitions: false, separators: false },
        });
        expect(d.hasMatch('book')).toBe(true);
        expect(d.hasMatch('boook')).toBe(false);
        expect(d.hasMatch('hello world')).toBe(true);
        expect(d.hasMatch('helloworld')).toBe(false);
    });
    it('applies policy to structured rules and allowlists, not raw literals', () => {
        const d = new Swearproof({
            rules: [
                {
                    id: 'r',
                    mode: 'keyword',
                    term: 'target',
                    boundary: 'contains',
                    allowedWords: ['targeting'],
                },
            ],
            rawBlockedPatterns: ['t4rget'],
            detection: { leetspeak: false },
        });
        expect(d.analyze('t4rget')?.matches.map((m) => m.methodIds)).toEqual([
            ['raw-literal'],
        ]);
        expect(d.analyze('targeting')).toBeNull();
        expect(d.hasMatch('target')).toBe(true);
    });
    it('validates and snapshots options', () => {
        expect(
            Swearproof.validateOptions({
                detection: { orientation: 'no', other: true },
                privacy: { retainInput: 1 },
            }).map((i) => i.path),
        ).toEqual([
            'detection',
            'detection.orientation',
            'privacy.retainInput',
        ]);
        const config = { orientation: false };
        const d = detector(config);
        config.orientation = true;
        expect(methods(d, 'ʇǝƃɹɐʇ')).not.toContain('orientation');
    });
});

describe('minimal results and fragment policies', () => {
    it('omits terms, decoded content and mapping evidence recursively', () => {
        const fixture = JSON.parse(
            readFileSync('tests/fixtures/glyphcrypt-neutral.json', 'utf8'),
        ) as { payload: string; presets: { mathSans: string } };
        const d = new Swearproof({
            rules: [{ id: 'rule-1', term: fixture.payload, mode: 'keyword' }],
            steganography: { enabled: true },
            privacy: { retainInput: false },
        });
        expect(
            d
                .analyze(fixture.presets.mathSans)
                ?.matches.some((m) => m.decodedContent === fixture.payload),
        ).toBe(true);
        const result = d.analyzeSummary(fixture.presets.mathSans);
        expect(result?.matches[0]?.ruleId).toBe('rule-1');
        const serialized = JSON.stringify(result);
        for (const forbidden of [
            fixture.payload,
            fixture.presets.mathSans,
            'decodedContent',
            'details',
            'evidence',
            '"word"',
            '"words"',
        ])
            expect(serialized).not.toContain(forbidden);
        expect(d.analyzeSummary('unmatched')).toBeNull();
        const caches = d as unknown as Record<string, Map<unknown, unknown>>;
        for (const key of [
            'trackedTextCache',
            'utsSkeletonCache',
            'keywordMatchesCache',
            'evidenceCache',
        ])
            expect(caches[key].size).toBe(0);
    });
    it('supports explicit join selection and review-only fragment summaries without echoing input', () => {
        const d = new Swearproof({
            rules: [
                {
                    id: 'review',
                    term: 'target',
                    mode: 'keyword',
                    action: 'review',
                },
            ],
            detection: { separators: false },
        });
        const fragments = [
            { id: 'a', text: 'tar' },
            { id: 'b', text: 'get' },
        ];
        expect(d.analyzeFragments(fragments)).toBeNull();
        expect(
            d.analyzeFragments(fragments, {
                join: 'space',
                includeInformational: true,
            }),
        ).toBeNull();
        const result = d.analyzeFragmentsSummary(fragments, {
            join: 'direct',
            includeInformational: true,
        });
        expect(result).toMatchObject({
            disposition: 'informational',
            separator: '',
            matches: [
                {
                    ruleId: 'review',
                    fragmentIds: ['a', 'b'],
                    fragmentSpans: [
                        {
                            fragmentId: 'a',
                            sourceSpans: [{ start: 0, end: 3 }],
                        },
                        {
                            fragmentId: 'b',
                            sourceSpans: [{ start: 0, end: 3 }],
                        },
                    ],
                },
            ],
        });
        expect(JSON.stringify(result)).not.toMatch(
            /target|tar"|get"|fragments"|text"/,
        );
    });
});

describe('detailed scan limitations', () => {
    it('preserves the ordinary result even after a cached scan', () => {
        const d = detector();
        for (const input of [
            'target',
            'nothing',
            'ʇǝƃɹɐʇ',
            '😀\u202etegrat\u202c',
        ]) {
            const ordinary = d.analyze(input);
            expect(d.analyzeDetailed(input).result).toEqual(ordinary);
        }
        expect(d.analyzeDetailed('nothing')).toMatchObject({
            result: null,
            complete: true,
            limitations: [],
            disabledTechniques: ['steganography'],
        });
    });
    it('reports supported transformation limits and distinguishes disabled techniques', () => {
        const d = detector();
        expect(d.analyzeDetailed('😀\u202ex')).toMatchObject({
            complete: false,
            limitations: ['bidirectional-supplementary'],
        });
        expect(
            d.analyzeDetailed(
                '\u202e' + 'x'.repeat(SWEARPROOF_LIMITS.bidirectionalCodeUnits),
            ).limitations,
        ).toContain('bidirectional-length-limit');
        expect(
            d.analyzeDetailed(
                'ɐ'.repeat(SWEARPROOF_LIMITS.orientationTokenCodePoints + 1),
            ).limitations,
        ).toContain('orientation-token-limit');
        expect(
            d.analyzeDetailed(
                'ʇǝƃɹɐʇ '.repeat(SWEARPROOF_LIMITS.orientationCandidates + 1),
            ).limitations,
        ).toContain('orientation-candidate-limit');
        expect(
            detector({ bidirectional: false }).analyzeDetailed('😀\u202ex'),
        ).toMatchObject({
            complete: true,
            disabledTechniques: ['bidirectional', 'steganography'],
        });
        expect(
            new Swearproof({
                steganography: { enabled: true },
            }).analyzeDetailed(
                'a'.repeat(SWEARPROOF_LIMITS.decoderInputCodePoints + 1),
            ).limitations,
        ).toContain('decoder-input-limit');
    });
    it('reports expanded and repeated keyword input bounds; does not truncate input', () => {
        const d = detector();
        expect(
            d.analyzeDetailed('t'.repeat(300) + 'arget').limitations,
        ).toContain('keyword-repetition-limit');
        expect(d.analyzeDetailed('ﬃ'.repeat(6000)).limitations).toContain(
            'normalized-keyword-length-limit',
        );
        expect(() =>
            d.analyzeDetailed('a'.repeat(SWEARPROOF_LIMITS.inputCodeUnits + 1)),
        ).toThrow(RangeError);
    });
});
