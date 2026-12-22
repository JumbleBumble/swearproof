import { describe, expect, it } from 'vitest';
import { Swearproof } from '../dist/index.js';
import { contextualMatches } from '../dist/confusables/contextual-aliases.js';

describe('context-limited native aliases', () => {
    it.each([
        ['echo', 'зcho'],
        ['garden', 'бarden'],
        ['unit', '꒤nit'],
        ['opal', '⊖pal'],
        ['opal', '⊝pal'],
        ['boat', '♭oat'],
        ['zebra', 'ƨebra'],
        ['zebra', 'ᒿebra'],
        ['echo', 'ʒcho'],
        ['alpha', 'чlpha'],
        ['golf', '⅁olf'],
        ['yarn', '⅄arn'],
        ['note', '∩ote'],
        ['wind', '⍵ind'],
        ['alpha', '∀lpha'],
        ['alpha', '⍶lpha'],
        ['target', '⊥arget'],
        ['cabin', '꒝abin'],
    ])(
        'recognizes %s with one reviewed substitution %s and respects allowances',
        (word, text) => {
            const detector = new Swearproof({ blockedWords: [word] });
            const result = detector.analyze('(' + text + ')');
            expect(result?.disposition).toBe('actionable');
            expect(
                result?.matches.some((m) =>
                    m.sourceSpans.some(
                        (s) => s.start === 1 && s.end === text.length + 1,
                    ),
                ),
            ).toBe(true);
            expect(
                result?.matches.some((m) =>
                    m.evidence.some((e) =>
                        String(e.details?.provenance).includes('contextual'),
                    ),
                ),
            ).toBe(true);
            expect(
                new Swearproof({
                    blockedWords: ['*' + word.slice(1) + '*'],
                    allowedWords: [word],
                }).hasMatch(text),
            ).toBe(false);
        },
    );
    it.each([
        'з cho',
        'зchб',
        'зcho2',
        'αзcho',
        'зcho⊕',
        'зchο',
        'xзcho',
        'зchoing',
        'Зачем читать',
        'большой город',
    ])('does not add a match to %s without the exact mixed token', (text) => {
        expect(
            new Swearproof({
                blockedWords: ['echo'],
                detection: { orientation: false, bidirectional: false },
            }).hasMatch(text),
        ).toBe(false);
    });
    it('does not introduce short or wildcard equivalences', () => {
        for (const [word, text] of [
            ['arc', 'чrc'],
            ['*echo*', 'зcho'],
            ['echo*', 'зcho'],
            ['*echo', 'зcho'],
        ]) {
            expect(
                new Swearproof({ blockedWords: [word] }).hasMatch(text),
            ).toBe(false);
        }
    });
    it('requires confusables and, for digit-shaped letters, leetspeak', () => {
        for (const detection of [
            { confusables: false },
            { leetspeak: false },
        ]) {
            expect(
                new Swearproof({ blockedWords: ['echo'], detection }).hasMatch(
                    'зcho',
                ),
            ).toBe(false);
        }
        expect(
            new Swearproof({
                blockedWords: ['boat'],
                detection: { leetspeak: false },
            }).hasMatch('♭oat'),
        ).toBe(true);
    });
    it('retains exact context for structured and fragmented keywords', () => {
        const detector = new Swearproof({
            rules: [
                { id: 'r', term: 'echo', mode: 'keyword', boundary: 'word' },
            ],
        });
        expect(detector.analyze('зcho')?.matches[0].ruleId).toBe('r');
        expect(
            detector.analyzeFragments([
                { id: 'a', text: 'зc' },
                { id: 'b', text: 'ho' },
            ])?.disposition,
        ).toBe('actionable');
        expect(
            new Swearproof({
                rules: [
                    {
                        id: 'r',
                        term: 'echo',
                        mode: 'keyword',
                        boundary: 'contains',
                    },
                ],
            }).hasMatch('зcho'),
        ).toBe(false);
    });
    it('only suppresses the covering contextual allowance, not other occurrences', () => {
        const detector = new Swearproof({
            blockedWords: ['*cho*'],
            allowedWords: ['echo'],
        });
        expect(detector.censor('зcho cho')).toBe('зcho ***');
        expect(detector.censor('cho зcho cho')).toBe('*** зcho ***');
    });
    it('uses the shared scan candidate limit for contextual findings and allowances', () => {
        for (const allowedWords of [[], ['echo']]) {
            expect(
                new Swearproof({
                    blockedWords: ['echo'],
                    allowedWords,
                    budget: { maximumCandidates: 1 },
                }).analyzeDetailed('зcho зcho'),
            ).toMatchObject({
                aborted: true,
                limitations: ['candidate-budget'],
            });
        }
    });
    it.each([
        'a⊖b',
        'a ⊖ b',
        'x∩y',
        'a∩bc+',
        'a∩bc',
        'a⊖bc',
        'x⊥abc',
        'x ∀ y',
        '❤pal',
        'ᒿᒿebra',
        '꒤꒝abin',
        '/eaf',
        '(at',
    ])(
        'leaves mathematical, emotional, punctuation or repeated aliases unpromoted: %s',
        (text) => {
            expect(contextualMatches(text, true).size).toBe(0);
        },
    );
});
