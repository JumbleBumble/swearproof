import { describe, expect, it } from 'vitest';
import { getMatchRanges, censorResult, Swearproof } from '../dist/index.js';
import { readFileSync } from 'node:fs';

describe('original text ranges and censoring', () => {
    const filter = new Swearproof({
        blockedWords: ['*cat*'],
        allowedWords: ['scatter'],
    });

    it('preserves clean text, exceptions and wildcard neighbors', () => {
        expect(filter.censor('scatter catapult cat')).toBe(
            'scatter ***apult ***',
        );
        expect(filter.censor('hello')).toBe('hello');
        expect(filter.censor('cat cat', { replacement: '$&' })).toBe('$& $&');
        expect(filter.censor('cat', { replacement: '' })).toBe('');
    });

    it('plans once from a result and merges overlaps without joining adjacent hits', () => {
        const d = new Swearproof({ blockedWords: ['*ana*'] });
        const text = 'banana';
        const result = d.analyze(text);
        expect(getMatchRanges(text, result)).toEqual([
            { start: 1, end: 6, matchIndices: [0, 1] },
        ]);
        expect(censorResult(text, result, { replacement: '[hidden]' })).toBe(
            'b[hidden]',
        );
        expect(filter.censor('catcat', { replacement: 'X' })).toBe('XX');
    });

    it('expands only edits to grapheme boundaries and bridges ignored formatting', () => {
        expect(filter.censor('😀cat\u0301!')).toBe('😀***!');
        expect(filter.censor('c\u200ba\u200bt', { replacement: 'X' })).toBe(
            'X',
        );
        const d = new Swearproof({ blockedWords: ['café'] });
        expect(d.censor('cafe\u0301')).toBe('****');
        const emoji = new Swearproof({ rawBlockedPatterns: ['👩'] });
        expect(emoji.censor('👩‍💻')).toBe('*');
    });

    it('does not edit unrelated visible gaps between disjoint spans', () => {
        const result = filter.analyze('cat')!;
        const match = {
            ...result.matches[0],
            sourceSpans: [
                { start: 0, end: 1 },
                { start: 3, end: 4 },
            ],
        };
        expect(
            censorResult(
                'cXXt',
                { ...result, matches: [match] },
                { replacement: '!' },
            ),
        ).toBe('!XX!');
    });

    it('defaults to actionable detections and optionally includes informational ones', () => {
        const d = new Swearproof({ blockedWords: ['target', 'izimrik'] });
        expect(d.censor('kırmızı ʇǝƃɹɐʇ')).toBe('kırmızı ******');
        expect(d.censor('kırmızı', { includeInformational: true })).toBe(
            '*******',
        );
    });

    it('edits source carriers, never decoded offsets', () => {
        const f = JSON.parse(
            readFileSync('tests/fixtures/glyphcrypt-neutral.json', 'utf8'),
        );
        const text = f.presets.fullwidth;
        const d = new Swearproof({
            blockedWords: ['ok'],
            steganography: { enabled: true, action: 'enforce' },
        });
        const [range] = d.getRanges(text);
        expect(d.censor(text, { replacement: 'X' })).toBe(
            text.slice(0, range.start) + 'X' + text.slice(range.end),
        );
        expect(d.censor(text, { includeEncoded: false })).toBe(text);
        expect(
            new Swearproof({
                blockedWords: ['ok'],
                steganography: { enabled: true },
            }).censor(text),
        ).toBe(text);
    });

    it('rejects fragment results and invalid ranges or options', () => {
        const d = new Swearproof({ blockedWords: ['cat'] });
        expect(() =>
            getMatchRanges(
                'cat',
                d.analyzeFragments([
                    { id: 'a', text: 'ca' },
                    { id: 'b', text: 't' },
                ]),
            ),
        ).toThrow(TypeError);
        const r = d.analyze('cat')!;
        expect(() => getMatchRanges('ca', r)).toThrow(RangeError);
        expect(() =>
            d.censor('cat', { replacement: 123 as unknown as string }),
        ).toThrow(TypeError);
    });
});
