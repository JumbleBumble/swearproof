import { describe, expect, it } from 'vitest';
import { Swearproof, type SwearproofOptions } from '../dist/index.js';

describe('structured rules', () => {
    it('supports literal boundaries and case sensitivity', () => {
        for (const [boundary, text, expected] of [
            ['whole-input', 'Admin', true],
            ['whole-input', 'xAdmin', false],
            ['word', 'an admin!', true],
            ['word', 'xadmin', false],
            ['prefix', 'administer', true],
            ['prefix', 'xadmin', false],
            ['suffix', 'superadmin', true],
            ['suffix', 'administer', false],
            ['contains', 'xadminx', true],
        ] as const) {
            const d = new Swearproof({
                rules: [{ id: 'r', term: 'admin', mode: 'literal', boundary }],
            });
            expect(d.hasMatch(text), boundary + ' ' + text).toBe(expected);
        }
        const d = new Swearproof({
            rules: [
                {
                    id: 'r',
                    term: 'Admin',
                    mode: 'literal',
                    caseSensitive: true,
                    boundary: 'contains',
                },
            ],
        });
        expect(d.hasMatch('admin')).toBe(false);
        expect(d.hasMatch('Admin')).toBe(true);
        expect(
            new Swearproof({
                rules: [
                    {
                        id: 'r',
                        term: 'a*b',
                        mode: 'literal',
                        boundary: 'contains',
                    },
                ],
            }).hasMatch('a*b'),
        ).toBe(true);
    });

    it('supports keyword transforms and keeps equal terms as distinct rules', () => {
        const d = new Swearproof({
            blockedWords: ['example'],
            rules: [
                { id: 'a', term: 'example', mode: 'keyword', category: 'one' },
                { id: 'b', term: 'example', mode: 'keyword', category: 'two' },
            ],
        });
        const matches = d.analyze('ｅｘａｍｐｌｅ')!.matches;
        expect(matches).toHaveLength(3);
        expect(
            matches
                .map((m) => m.ruleId)
                .filter(Boolean)
                .sort(),
        ).toEqual(['a', 'b']);
        expect(matches.find((m) => m.ruleId === 'a')?.category).toBe('one');
        expect(d.censor('example')).toBe('*******');
    });

    it('scopes exceptions to one rule and keeps global exceptions', () => {
        const d = new Swearproof({
            allowedWords: ['scatter'],
            rules: [
                {
                    id: 'a',
                    term: 'cat',
                    mode: 'keyword',
                    boundary: 'contains',
                    allowedWords: ['catapult'],
                },
                { id: 'b', term: 'cat', mode: 'keyword', boundary: 'contains' },
            ],
        });
        expect(d.analyze('catapult')?.matches.map((m) => m.ruleId)).toEqual([
            'b',
        ]);
        expect(d.analyze('scatter')).toBeNull();
        expect(d.analyze('cat')?.matches.map((m) => m.ruleId)).toEqual([
            'a',
            'b',
        ]);
    });

    it('downgrades without upgrading informational matches', () => {
        const d = new Swearproof({
            rules: [
                {
                    id: 'review',
                    term: 'target',
                    mode: 'keyword',
                    action: 'review',
                },
                { id: 'info', term: 'izimrik', mode: 'keyword' },
            ],
        });
        expect(d.hasMatch('target')).toBe(false);
        const r = d.analyze('target kırmızı')!;
        expect(r.disposition).toBe('informational');
        expect(r.matches.every((m) => m.disposition === 'informational')).toBe(
            true,
        );
        expect(
            r.matches.every((m) =>
                m.evidence.every((e) => e.disposition === 'informational'),
            ),
        ).toBe(true);
        expect(d.censor('target')).toBe('target');
    });

    it('rejects malformed rules and duplicate ids without exposing terms', () => {
        for (const rules of [
            [
                { id: 'a', term: 'cat', mode: 'keyword' },
                { id: 'a', term: 'dog', mode: 'literal' },
            ],
            [{ id: 'a', term: 'cat', mode: 'keyword', caseSensitive: true }],
            [{ id: 'a', term: 'cat', mode: 'literal', boundary: 'unknown' }],
            [{ id: 'a', term: 'cat', mode: 'literal', action: 'bad' }],
        ]) {
            expect(
                Swearproof.validateOptions({ rules }).length,
            ).toBeGreaterThan(0);
            expect(
                () => new Swearproof({ rules } as unknown as SwearproofOptions),
            ).toThrow();
        }
    });

    it('respects unicode boundaries and whole input', () => {
        const rule = {
            id: 'x',
            term: 'cat',
            mode: 'literal',
            boundary: 'word',
        } as const;
        const d = new Swearproof({ rules: [rule] });
        expect(d.hasMatch('猫cat')).toBe(false);
        expect(d.hasMatch('😀cat!')).toBe(true);
        expect(d.hasMatch('cat_name')).toBe(false);
        expect(d.hasMatch('cat\u0301')).toBe(false);
    });
});

describe('structured-rule edge cases', () => {
    it('treats keyword asterisks as literal characters and accepts maximum-length terms', () => {
        const detector = new Swearproof({
            rules: [
                {
                    id: 'star',
                    term: '*cat',
                    mode: 'keyword',
                    boundary: 'contains',
                },
                {
                    id: 'long',
                    term: 'x'.repeat(256),
                    mode: 'keyword',
                    boundary: 'contains',
                },
            ],
        });
        expect(detector.hasMatch('cat')).toBe(false);
        expect(detector.analyze('a*catb')?.matches[0].ruleId).toBe('star');
        expect(
            detector
                .analyze('x'.repeat(256))
                ?.matches.some((m) => m.ruleId === 'long'),
        ).toBe(true);
    });
    it('finds overlapping literals and scopes literal exceptions with the same case policy', () => {
        const detector = new Swearproof({
            rules: [
                {
                    id: 'a',
                    term: 'ana',
                    mode: 'literal',
                    boundary: 'contains',
                    allowedWords: ['BANANA'],
                },
                { id: 'b', term: 'ana', mode: 'literal', boundary: 'contains' },
            ],
        });
        const matches = detector.analyze('banana')!.matches;
        expect(matches.map((m) => [m.ruleId, m.sourceSpans[0].start])).toEqual([
            ['b', 1],
            ['b', 3],
        ]);
        expect(detector.censor('banana')).toBe('b*****');
        expect(
            new Swearproof({
                rules: [
                    {
                        id: 'x',
                        term: 'ana',
                        mode: 'literal',
                        boundary: 'contains',
                        caseSensitive: true,
                        allowedWords: ['BANANA'],
                    },
                ],
            }).hasMatch('banana'),
        ).toBe(true);
    });
    it('checks transformed boundaries in logical order and requires whole original input for whole-input', () => {
        const d = new Swearproof({
            rules: [
                {
                    id: 'whole',
                    term: 'target',
                    mode: 'keyword',
                    boundary: 'whole-input',
                },
            ],
        });
        expect(d.hasMatch('ʇǝƃɹɐʇ')).toBe(true);
        expect(d.hasMatch('before ʇǝƃɹɐʇ after')).toBe(false);
    });
    it('keeps rule identity across fragments and review-only actions nonactionable', () => {
        const d = new Swearproof({
            rules: [
                { id: 'keyword', term: 'target', mode: 'keyword' },
                { id: 'literal', term: 'target', mode: 'literal' },
                {
                    id: 'review',
                    term: 'target',
                    mode: 'keyword',
                    action: 'review',
                },
            ],
        });
        const r = d.analyzeFragments([
            { id: 'first', text: 'tar' },
            { id: 'second', text: 'get' },
        ]);
        expect(r?.matches.map((m) => m.ruleId)).toEqual(['keyword', 'literal']);
        expect(r?.matches[0].fragmentSpans?.map((p) => p.fragmentId)).toEqual([
            'first',
            'second',
        ]);
    });
    it('checks aggregate exception limits and rejects non-string boundary values', () => {
        const global = Array.from({ length: 1024 }, (_, i) => 'safe' + i);
        const opts = {
            allowedWords: global,
            rules: [
                {
                    id: 'x',
                    term: 'cat',
                    mode: 'keyword',
                    allowedWords: ['safe'],
                },
            ],
        };
        expect(Swearproof.validateOptions(opts).map((i) => i.code)).toContain(
            'range',
        );
        expect(
            Swearproof.validateOptions({
                rules: [
                    {
                        id: 'x',
                        term: 'cat',
                        mode: 'literal',
                        boundary: ['word'],
                    },
                ],
            }).length,
        ).toBeGreaterThan(0);
    });
    it('takes a snapshot of rule metadata and preserves declaration order for equal ranges', () => {
        const rules = [
            { id: 'b', term: 'cat', mode: 'literal', category: 'original' },
            { id: 'a', term: 'cat', mode: 'literal' },
        ] as const;
        const d = new Swearproof({ rules });
        Object.assign(rules[0], { id: 'changed', category: 'changed' });
        expect(
            d.analyze('cat')?.matches.map((m) => [m.ruleId, m.category]),
        ).toEqual([
            ['b', 'original'],
            ['a', undefined],
        ]);
    });
});

describe('structured policies with existing detection methods', () => {
    it.each([
        ['word', 'cat', 'xcat'],
        ['prefix', 'catapult', 'bobcat'],
        ['suffix', 'bobcat', 'catapult'],
        ['contains', 'concatenate', 'dog'],
        ['whole-input', 'ｃａｔ', 'a cat'],
    ] as const)('enforces keyword boundary %s', (boundary, yes, no) => {
        const d = new Swearproof({
            rules: [{ id: 'r', term: 'cat', mode: 'keyword', boundary }],
        });
        expect(d.hasMatch(yes)).toBe(true);
        expect(d.hasMatch(no)).toBe(false);
    });
    it('does not let keyword exceptions override literal matches or legacy raw patterns', () => {
        const d = new Swearproof({
            blockedWords: ['cat'],
            rawBlockedPatterns: ['cat'],
            allowedWords: ['cat'],
            rules: [
                { id: 'keyword', term: 'cat', mode: 'keyword' },
                { id: 'literal', term: 'cat', mode: 'literal' },
            ],
        });
        const matches = d.analyze('cat')!.matches;
        expect(matches.map((m) => m.ruleId)).toEqual([undefined, 'literal']);
        expect(matches[0].methodIds).toEqual(['raw-literal']);
    });
});

it('applies keyword boundaries consistently with ignored marks and formatting', () => {
    const d = new Swearproof({
        rules: [
            { id: 'r', term: 'café', mode: 'keyword', boundary: 'whole-input' },
        ],
    });
    expect(d.hasMatch('cafe\u0301')).toBe(true);
    expect(d.hasMatch('\u200bcafé\u200b')).toBe(true);
    expect(d.hasMatch('a café')).toBe(false);
    const word = new Swearproof({
        rules: [{ id: 'r', term: 'café', mode: 'keyword' }],
    });
    expect(word.hasMatch('a cafe\u0301!')).toBe(true);
    expect(word.hasMatch('cafe\u0301s')).toBe(false);
});
