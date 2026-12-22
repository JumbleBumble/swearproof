import { describe, expect, it } from 'vitest';
import { Swearproof } from '../dist/index.js';

describe('keyword terminal repetition boundaries', () => {
    // Isolate separator and repetition behavior from confusable matching.
    const detection = { confusables: false };
    it.each([
        ['target', 'target target', '****** ******', [0, 7]],
        ['example', 'example example', '******* *******', [0, 8]],
        ['golf', 'hello golf friend', 'hello **** friend', [6]],
        ['leaf', 'hello leaf friend', 'hello **** friend', [6]],
        ['target', 'target, target', '******, ******', [0, 8]],
    ] as const)(
        'retains valid completed boundaries for %s in %s',
        (word, input, censored, starts) => {
            const detector = new Swearproof({
                blockedWords: [word],
                detection,
            });
            const matches = detector.analyze(input)?.matches ?? [];
            expect(matches.map((match) => match.sourceSpans[0].start)).toEqual(
                starts,
            );
            expect(
                matches.every((match) =>
                    match.methodIds.includes('unicode-keyword'),
                ),
            ).toBe(true);
            expect(detector.censor(input)).toBe(censored);
        },
    );
    it('does not create a match inside a longer unseparated word', () => {
        const detector = new Swearproof({
            blockedWords: ['golf', 'target'],
            detection,
        });
        expect(detector.hasMatch('golfing')).toBe(false);
        expect(detector.hasMatch('targets')).toBe(false);
        expect(detector.hasMatch('xtarget')).toBe(false);
    });
    it('preserves fully valid greedy repetition coverage', () => {
        const detector = new Swearproof({ blockedWords: ['cat'], detection });
        expect(detector.censor('cattt')).toBe('*****');
        expect(detector.censor('cat t')).toBe('*****');
    });
    it('does not consume the next word prefix in a suffix wildcard', () => {
        const detector = new Swearproof({
            blockedWords: ['*golf*'],
            detection,
        });
        expect(detector.censor('hello golf friend')).toBe('hello **** friend');
    });
    it('applies the same boundary fix to native allowlists', () => {
        const detector = new Swearproof({
            blockedWords: ['*golf*'],
            allowedWords: ['golf'],
            detection,
        });
        expect(detector.analyze('hello golf friend')).toBeNull();
    });
    it('retains correct structured rule occurrences without dependency evidence', () => {
        const detector = new Swearproof({
            rules: [
                { id: 'r', term: 'target', mode: 'keyword', boundary: 'word' },
            ],
            detection,
        });
        expect(
            detector
                .analyze('target target')
                ?.matches.map((m) => [m.ruleId, m.sourceSpans[0].start]),
        ).toEqual([
            ['r', 0],
            ['r', 7],
        ]);
    });
});
