import { describe, expect, it } from 'vitest';
import { Swearproof } from '../dist/index.js';
import {
    enclosedDigit,
    regionalIndicator,
    reviewedAlias,
} from '../dist/confusables/reviewed-aliases.js';

// Isolate the native confusable and leetspeak policy from repetitions.
const detection = { repetitions: false };
describe('reviewed native aliases', () => {
    it.each([
        ['xray', '×ray'],
        ['sun', 'ƽun'],
        ['echo', '℮cho'],
        ['pear', '⍴ear'],
        ['arc', '⍺rc'],
        ['cat', '¢at'],
        ['fox', '₣ox'],
        ['xray', '❌ray'],
        ['boat', '🇧oat'],
        ['zebra', '⓶ebra'],
        ['echo', '❸cho'],
        ['garden', '➏arden'],
        ['note', 'n⓿te'],
        ['unit', '∪nit'],
        ['tea', '⊤ea'],
        ['unit', '⋃nit'],
        ['xray', '╳ray'],
        ['tea', '⟙ea'],
        ['tea', '🝨ea'],
        ['tea', '†ea'],
        ['opal', '○pal'],
        ['opal', '◯pal'],
        ['cat', '☾at'],
        ['opal', '❍pal'],
        ['xray', '⨰ray'],
    ])('matches and allowlists %s / %s natively', (word, text) => {
        const scanner = new Swearproof({ blockedWords: [word], detection });
        const result = scanner.analyze(text);
        expect(result?.disposition).toBe('actionable');
        expect(result?.matches[0].sourceSpans).toEqual([
            { start: 0, end: text.length },
        ]);
        expect(
            result?.matches.every((m) =>
                m.methodIds.includes('unicode-keyword'),
            ),
        ).toBe(true);
        expect(scanner.censor(text)).not.toBe(text);
        const allowed = new Swearproof({
            blockedWords: ['*' + word.slice(1) + '*'],
            allowedWords: [word],
            detection,
        });
        expect(allowed.hasMatch(text)).toBe(false);
    });
    it('requires both confusable and leetspeak policy for enclosed digit to letter', () => {
        for (const options of [{ confusables: false }, { leetspeak: false }]) {
            const scanner = new Swearproof({
                blockedWords: ['zebra'],
                detection: { ...detection, ...options },
            });
            expect(scanner.hasMatch('⓶ebra')).toBe(false);
        }
        const number = new Swearproof({
            blockedWords: ['2'],
            detection: { ...detection, leetspeak: false },
        });
        expect(number.hasMatch('⓶')).toBe(true);
    });
    it('does not map a contiguous country flag to a keyword via the ordinal rule', () => {
        const scanner = new Swearproof({
            blockedWords: ['us', 'u', 's'],
            detection,
        });
        expect(scanner.hasMatch('🇺🇸')).toBe(false);
    });
    it.each([
        ['arc', 'чrc'],
        ['cat', '(at'],
        ['leaf', '/eaf'],
        ['opal', '❤pal'],
        ['opal', '⊕pal'],
    ])('does not promote unsupported native alias %s / %s', (word, text) => {
        const scanner = new Swearproof({ blockedWords: [word], detection });
        expect(scanner.hasMatch(text)).toBe(false);
    });
    it.each([
        'Здравствуй мир',
        'červená a modrá',
        'kırmızı güzel',
        '日本語の文章',
        'مرحبا بالعالم',
        'ภาษาไทย',
        'ᐊᓂᔑᓈᐯ',
        '🇺🇸 🇨🇦',
        'a ❤ b',
        '2 ⊕ 3 = 5',
        '€ 12.50',
    ])('does not match unrelated multilingual or symbol text: %s', (text) => {
        const scanner = new Swearproof({
            blockedWords: [
                'echo',
                'garden',
                'arc',
                'opal',
                'boat',
                'pear',
                'xray',
            ],
            detection,
        });
        expect(scanner.hasMatch(text)).toBe(false);
    });
    it('retains source spans for structured rules and wildcard matching', () => {
        const scanner = new Swearproof({
            rules: [
                {
                    id: 'symbol',
                    term: 'boat',
                    mode: 'keyword',
                    boundary: 'contains',
                },
            ],
            detection,
        });
        const result = scanner.analyze('a 🇧oat trip');
        expect(result?.matches[0].ruleId).toBe('symbol');
        expect(result?.matches[0].sourceSpans).toEqual([{ start: 2, end: 7 }]);
        expect(scanner.censor('a 🇧oat trip')).toBe('a **** trip');
    });
    it.each([
        ['arc', 'чrc'],
        ['cat', '(at'],
        ['leaf', '/eaf'],
        ['opal', '❤pal'],
        ['opal', '⊕pal'],
        ['opal', '⦶pal'],
    ])(
        'avoids unsupported default alias but respects explicit allowances: %s / %s',
        (word, text) => {
            expect(
                new Swearproof({ blockedWords: [word] }).hasMatch(text),
            ).toBe(false);
            const suffix = '*' + word.slice(1) + '*';
            expect(
                new Swearproof({
                    blockedWords: [suffix],
                    allowedWords: [word],
                }).hasMatch(text),
            ).toBe(true);
            expect(
                new Swearproof({
                    blockedWords: [suffix],
                    allowedWords: [word, text],
                }).hasMatch(text),
            ).toBe(false);
        },
    );
    it('does not accidentally treat contiguous regional indicators as country-code keywords by default', () => {
        expect(
            new Swearproof({ blockedWords: ['us', 'u', 's'] }).hasMatch('🇺🇸'),
        ).toBe(false);
    });
    it('uses bounded Unicode ordinals, not arbitrary digit chaining', () => {
        expect(enclosedDigit('⓿')).toBe('0');
        expect(enclosedDigit('⓽')).toBe('9');
        expect(enclosedDigit('❾')).toBe('9');
        expect(enclosedDigit('❿')).toBeUndefined();
        expect(enclosedDigit('З')).toBeUndefined();
        expect(regionalIndicator('🇦')).toBe('a');
        expect(regionalIndicator('🇿')).toBe('z');
        expect(reviewedAlias('❤')).toBeUndefined();
        expect(reviewedAlias('⍺')?.target).toBe('a');
    });
});
