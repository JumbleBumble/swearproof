import { describe, expect, it } from 'vitest';
import { Swearproof, type SwearproofRule } from '../src/index.js';

const rule: SwearproofRule = {
    id: 'slur',
    term: 'retard',
    mode: 'keyword',
    inflections: true,
    context: { require: 'directed' },
};
const detector = new Swearproof({ rules: [rule] });
const verdict = (text: string, using = detector) =>
    using.analyze(text)?.matches[0]?.context?.verdict ?? null;

describe('directed context rules', () => {
    it.each([
        ['you retard', 'directed'],
        ['your a retard', 'directed'],
        ["you're such a retard", 'directed'],
        ['you are a total fucking retard', 'directed'],
        ['shut up retard', 'directed'],
        ['retard, stop', 'directed'],
        ['@sam retard', 'directed'],
        ['retard, you broke it', 'directed'],
        ["he's a retard", 'directed'],
        ["you're retarded", 'directed'],
        ["i'm such a retard", null],
        ['am i retarded', null],
        ['retard the growth', 'not-directed'],
        ['the word retard is offensive', 'not-directed'],
        ["that's retarded", 'not-directed'],
        ['retard', 'unsure'],
        ['what a retard', 'unsure'],
        ["you're not a retard", 'unsure'],
        ['are you a retard?', 'unsure'],
        ['if you fail you retard', 'unsure'],
        ['she said you retard', 'unsure'],
        ["you're the biggest retard", 'directed'],
        ['you dumbass retard', 'directed'],
        ['yall are retarded', 'directed'],
        ['what a retard you are', 'directed'],
        ['fuck you, retard', 'directed'],
        ['kys retard', 'directed'],
        ['good job retard', 'directed'],
        ['uninstall retard', 'unsure'],
        ['good job retard proofing it', 'unsure'],
        ['compression ratio retard', 'unsure'],
        ['go away with that retard talk', 'unsure'],
        ['ok the retard button lowers timing', 'unsure'],
        ['you retard the clutch', 'unsure'],
        ['your retarded idea', 'not-directed'],
        ['how retarded are you', 'unsure'],
    ])('%s -> %s', (text, expected) => {
        expect(verdict(text)).toBe(expected);
        expect(detector.hasMatch(text)).toBe(expected === 'directed');
    });

    it.each([
        ['fuck', 'are you fucked?', 'unsure'],
        ['fuck', 'what are you, fucked', 'unsure'],
        ['fuck', 'what are you fucked', 'unsure'],
        ['fuck', 'can you not be a fuck', 'directed'],
        ['fuck', 'stop being a fuck', 'directed'],
        ['fuck', 'fuck you', 'directed'],
        ['fuck', 'you fucked up', 'unsure'],
        ['fuck', 'ok fuck', 'unsure'],
        ['shit', 'this shit is broken', 'unsure'],
        ['shit', 'i gave you shit', 'unsure'],
        ['shit', 'get your shit', 'unsure'],
        ['shit', 'where do you get good shit', 'unsure'],
        ['bitch', 'get good, bitch', 'directed'],
        ['bitch', 'dont be a bitch', 'directed'],
        ['bitch', 'she said dont be a bitch', 'unsure'],
    ])('works for %s: %s', (term, text, expected) => {
        const using = new Swearproof({
            rules: [{ ...rule, id: term, term }],
        });
        expect(verdict(text, using)).toBe(expected);
    });

    it('can ignore clearly non-directed matches', () => {
        const ignoring = new Swearproof({
            rules: [
                {
                    ...rule,
                    context: { require: 'directed', otherwise: 'ignore' },
                },
            ],
        });
        expect(ignoring.analyze("that's retarded")).toBeNull();
        expect(verdict('what a retard', ignoring)).toBe('unsure');
    });

    it('checks custom cues first', () => {
        const custom = new Swearproof({
            rules: [
                {
                    ...rule,
                    context: {
                        require: 'directed',
                        cues: {
                            directed: ['eres un {term}'],
                            notDirected: ['fire {term}'],
                        },
                    },
                },
            ],
        });
        expect(verdict('eres un retard', custom)).toBe('directed');
        expect(verdict('you fire retard', custom)).toBe('not-directed');
    });

    it('reads cues from other fragments', () => {
        const result = detector.analyzeFragments([
            { id: 'a', text: 'you are such a' },
            { id: 'b', text: 'retard' },
        ]);
        expect(result?.disposition).toBe('actionable');
        expect(result?.matches[0].fragmentIds).toEqual(['b']);
    });

    it('rejects invalid settings', () => {
        for (const context of [
            { require: 'always' },
            { require: 'directed', otherwise: 'drop' },
            { require: 'directed', cues: { directed: ['{term}'] } },
        ])
            expect(
                Swearproof.validateOptions({
                    rules: [{ ...rule, context }],
                }),
            ).not.toEqual([]);
    });
});
