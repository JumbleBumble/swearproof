import { describe, expect, it } from 'vitest';
import {
    SWEARPROOF_LIMITS,
    Swearproof,
    type SwearproofOptions,
} from '../dist/index.js';
import { readFileSync } from 'node:fs';

describe('public API consistency', () => {
    it('validates unknown JSON configuration and shares constructor checks', () => {
        for (const input of [
            [],
            null,
            { blockedWord: ['cat'] },
            { blockedWords: ['*'] },
            { blockedWords: ['**'] },
            { allowedWords: ['\u200b'] },
            { rawBlockedPatterns: [''] },
            { blockedWords: [123] },
            { cache: false },
            { steganography: { enabled: 'true' } },
            { cache: { maximumEntries: 0 } },
            { blockedWords: new Array(1) },
        ]) {
            expect(Swearproof.validateOptions(input).length).toBeGreaterThan(0);
            expect(() => new Swearproof(input as SwearproofOptions)).toThrow();
        }
        expect(
            Swearproof.validateOptions({
                blockedWords: [],
                cache: { enabled: false },
            }),
        ).toEqual([]);
        expect(
            Swearproof.validateOptions({ rawBlockedPatterns: [' '] }),
        ).toEqual([]);
        expect(Object.isFrozen(SWEARPROOF_LIMITS)).toBe(true);
        expect(() =>
            new Swearproof().analyze(
                'x'.repeat(SWEARPROOF_LIMITS.inputCodeUnits + 1),
            ),
        ).toThrow(RangeError);
    });

    it('orders occurrences across methods and orders words by first hit', () => {
        const d = new Swearproof({ blockedWords: ['target', 'alpha'] });
        const result = d.analyze('alpha target target');
        expect(result?.words).toEqual(['alpha', 'target']);
        expect(result?.matches.map((m) => m.sourceSpans[0].start)).toEqual([
            0, 6, 13,
        ]);
    });

    it.each(['*cat*', 'cat*'])(
        'uses wildcard exception %s across matchers',
        (allowed) => {
            const d = new Swearproof({
                blockedWords: ['*cat*'],
                allowedWords: [allowed],
            });
            expect(d.analyze('catapult cat')).toBeNull();
            if (allowed === 'cat*') expect(d.hasMatch('bobcat')).toBe(true);
        },
    );

    it('does not suppress separate or partially covered hits', () => {
        const d = new Swearproof({
            blockedWords: ['*cat*'],
            allowedWords: ['scatter'],
        });
        expect(
            d
                .analyze('scatter cat scatter')
                ?.matches.map((m) => m.sourceSpans[0].start),
        ).toEqual([8]);
        expect(
            new Swearproof({
                blockedWords: ['*cat*'],
                allowedWords: ['*ca*'],
            }).hasMatch('cat'),
        ).toBe(true);
    });

    it('keeps raw literals independent of keyword exceptions', () => {
        expect(
            new Swearproof({
                rawBlockedPatterns: ['cat'],
                allowedWords: ['*cat*'],
            }).hasMatch('xCATz'),
        ).toBe(true);
    });

    it('labels decoded evidence and does not promote informational detections', () => {
        const f = JSON.parse(
            readFileSync('tests/fixtures/glyphcrypt-neutral.json', 'utf8'),
        );
        const r = new Swearproof({
            blockedWords: ['ok'],
            steganography: { enabled: true },
        }).analyze(f.presets.fullwidth);
        const m = r?.matches.find((m) => m.methodIds.includes('glyphcrypt'));
        expect(m?.disposition).toBe('informational');
        expect(m?.evidence.some((e) => e.coordinateSpace === 'decoded')).toBe(
            true,
        );
        expect(
            m?.evidence.every((e) => e.disposition === 'informational'),
        ).toBe(true);
    });

    it('maps nested bidi evidence into original offsets', () => {
        const r = new Swearproof({ blockedWords: ['target'] }).analyze(
            'abc \u202Etegrat\u202C',
        );
        const m = r?.matches.find((m) => m.methodIds.includes('bidi-visual'));
        expect(m?.evidence.length).toBeGreaterThan(1);
        for (const e of m!.evidence) {
            expect(e.disposition).toBe('informational');
            expect(e.sourceSpans).toEqual([{ start: 5, end: 11 }]);
        }
    });

    it('labels fragment evidence and snapshots the input', () => {
        const fragments = [
            { id: 'a', text: 'ca' },
            { id: 'b', text: 't' },
        ];
        const r = new Swearproof({ blockedWords: ['cat'] }).analyzeFragments(
            fragments,
        );
        expect(r?.matches[0].fragmentSpans).toEqual([
            { fragmentId: 'a', sourceSpans: [{ start: 0, end: 2 }] },
            { fragmentId: 'b', sourceSpans: [{ start: 0, end: 1 }] },
        ]);
        expect(
            r?.matches[0].evidence.every(
                (e) => e.coordinateSpace === 'combined',
            ),
        ).toBe(true);
        fragments[0].text = 'x';
        expect(r?.fragments[0].text).toBe('ca');
    });
});
