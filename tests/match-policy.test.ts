import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { Swearproof, type SwearproofOptions } from '../src/index.js';

const detector = (options: SwearproofOptions = {}) =>
    new Swearproof({
        blockedWords: [
            'shit',
            'idiot',
            'example',
            'pot',
            '*ass*',
            'boob',
            'tit',
        ],
        ...options,
    });
const escape = (value: string) => value.replace(/[а-һ]/g, '?');

describe('numeric matches', () => {
    const numbers = [
        '455',
        'Invoice #455',
        '£455.00',
        '4:55',
        'order 8008 shipped',
        '717',
    ];

    it.each(numbers)('does not enforce or censor %s', (text) => {
        expect(detector().hasMatch(text)).toBe(false);
        expect(detector().censor(text)).toBe(text);
    });

    it('can ignore or enforce them', () => {
        expect(
            detector({ numericMatches: 'ignore' }).analyze('455'),
        ).toBeNull();
        expect(detector({ numericMatches: 'enforce' }).hasMatch('455')).toBe(
            true,
        );
    });

    it('still matches leetspeak with letters or symbols and numeric terms', () => {
        for (const text of ['a55', '4ss', '@$$', 'sh1t'])
            expect(detector().hasMatch(text)).toBe(true);
        expect(
            new Swearproof({ blockedWords: ['1488'] }).hasMatch('1488'),
        ).toBe(true);
        expect(
            new Swearproof({ rawBlockedPatterns: ['455'] }).hasMatch('455'),
        ).toBe(true);
    });

    it('can be overridden by a rule', () => {
        const strictNumbers = new Swearproof({
            rules: [
                {
                    id: 'n',
                    term: 'ass',
                    mode: 'keyword',
                    numericMatches: 'enforce',
                },
            ],
        });
        expect(strictNumbers.hasMatch('455')).toBe(true);
    });
});

describe('evasion scoring', () => {
    it.each([
        'shіt',
        'idіot',
        'еxample',
        'ехаmple',
        'you ѕһіт',
        'what a shіt show',
        's\u200Bh\u200Bіt',
    ])('escalates %s', (text) => {
        expect(detector().hasMatch(text)).toBe(true);
        expect(detector().censor(text)).not.toBe(text);
    });

    it.each([
        'ѕһіт',
        'У меня болит рот после еды',
        'рот',
        'Он открыл рот и сказал привет',
        'I said привет to them',
        'The number is 455 and 8008',
        'Ich möchte einen schönen Topf kaufen',
    ])('does not enforce innocent or unclear text: %s', (text) => {
        expect(detector().hasMatch(text)).toBe(false);
    });

    it('matches 0.1.0 decisions when both features are off', () => {
        const legacy = detector({
            numericMatches: 'enforce',
            evasion: { enabled: false },
        });
        expect(legacy.hasMatch('455')).toBe(true);
        expect(legacy.hasMatch('shіt')).toBe(false);
        expect(legacy.analyze('shіt')?.matches[0]?.evasion).toBeUndefined();
    });

    it('supports thresholds, weights and reports signals', () => {
        expect(detector({ evasion: { threshold: 4 } }).hasMatch('shіt')).toBe(
            false,
        );
        expect(
            detector({ evasion: { weights: { mixedScript: 0 } } }).hasMatch(
                'shіt',
            ),
        ).toBe(false);
        expect(detector().analyzeSummary('shіt')?.matches[0]?.evasion).toEqual({
            score: 3,
            signals: [{ id: 'mixedScript', weight: 3 }],
        });
    });

    it('honors strict, review and allowlist policies', () => {
        const rule = {
            id: 'r',
            term: 'shit',
            mode: 'keyword' as const,
        };
        expect(
            new Swearproof({ rules: [{ ...rule, strict: true }] }).hasMatch(
                'ѕһіт',
            ),
        ).toBe(true);
        expect(
            new Swearproof({
                rules: [{ ...rule, action: 'review', strict: true }],
            }).hasMatch('shіt'),
        ).toBe(false);
        expect(detector({ allowedWords: ['shit'] }).analyze('shіt')).toBeNull();
    });

    it('applies to fragments', () => {
        const result = detector().analyzeFragments([
            { id: 'a', text: 'sh' },
            { id: 'b', text: 'іt' },
        ]);
        expect(result?.disposition).toBe('actionable');
    });

    it('rejects invalid options', () => {
        for (const options of [
            { numericMatches: 'no' },
            { evasion: { threshold: 0 } },
            { evasion: { weights: { unknown: 1 } } },
            { evasion: { weights: { mixedScript: 11 } } },
            { rules: [{ id: 'a', term: 'a', mode: 'literal', strict: true }] },
        ])
            expect(Swearproof.validateOptions(options)).not.toHaveLength(0);
    });

    it('catches generated disguises of Latin terms', () => {
        const lookalikes: Record<string, string> = {
            a: 'а',
            e: 'е',
            i: 'і',
            o: 'о',
        };
        fc.assert(
            fc.property(
                fc.constantFrom('shit', 'idiot', 'example'),
                fc.nat(10),
                fc.constantFrom('', '\u200B', '\u200C', '\u2060'),
                (word, choice, filler) => {
                    const letters = [...word];
                    const swappable = letters.flatMap((letter, index) =>
                        lookalikes[letter] ? [index] : [],
                    );
                    const index = swappable[choice % swappable.length]!;
                    letters[index] = lookalikes[letters[index]!]!;
                    const text = letters.join(filler);
                    expect(detector().hasMatch(text), escape(text)).toBe(true);
                },
            ),
            { numRuns: 200 },
        );
    });
});
