import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Swearproof } from '../dist/index.js';
import { createOrientationRepresentations } from '../src/transformations/orientation.js';
import { enclosedLetter } from '../src/confusables/enclosed-letters.js';
import { createObservedVisualRepresentation } from '../src/confusables/observed-visual.js';
import { decodeGlyphCrypt } from '../src/decoders/glyphcrypt.js';

describe('neutral source and transformation regressions', () => {
    it('preserves original offsets for rotated words and alternate glyphs', () => {
        for (const token of ['ʇǝƃɹɐʇ', 'ʇǝɓɹɐʇ']) {
            const [candidate] = createOrientationRepresentations('😀 ' + token);
            expect(candidate.transformed.value).toBe('target');
            expect(candidate.sourceSpan).toEqual({ start: 3, end: 9 });
            expect(candidate.transformed.sourceSpansByCodeUnit).toEqual(
                Array.from({ length: 6 }, (_, i) => [
                    { start: 8 - i, end: 9 - i },
                ]),
            );
            expect(
                new Swearproof({ blockedWords: ['target'] }).hasMatch(token),
            ).toBe(true);
        }
    });
    it('derives all negative enclosed letters and honors exceptions', () => {
        for (const start of [0x1f150, 0x1f170]) {
            for (let i = 0; i < 26; i++)
                expect(enclosedLetter(String.fromCodePoint(start + i))).toBe(
                    String.fromCharCode(97 + i),
                );
        }
        const d = new Swearproof({
            blockedWords: ['*target*'],
            allowedWords: ['targeting'],
        });
        expect(d.hasMatch('🅣🅐🅡🅖🅔🅣')).toBe(true);
        expect(d.analyze('🅣🅐🅡🅖🅔🅣🅘🅝🅖')).toBeNull();
    });
    it('tracks exact visual hypotheses without treating them as Unicode equivalences', () => {
        expect(createObservedVisualRepresentation('δΗو')).toBeUndefined();
        const candidate = createObservedVisualRepresentation('😀Δ');
        expect(candidate?.value).toBe('😀a');
        expect(candidate?.units[1].evidence?.sourceSpan).toEqual({
            start: 2,
            end: 3,
        });
        const d = new Swearproof({ blockedWords: ['nate'] });
        const result = d.analyze('ηΔte');
        expect(
            result?.matches.some((m) =>
                m.evidence.some(
                    (e) => e.details?.transformation === 'observed-visual',
                ),
            ),
        ).toBe(true);
        expect(
            result?.matches.find((m) =>
                m.evidence.some(
                    (e) => e.details?.transformation === 'observed-visual',
                ),
            )?.disposition,
        ).toBe('informational');
    });
    it('decodes the neutral reference fixtures for both presets and rejects truncation', () => {
        const fixture = JSON.parse(
            readFileSync('tests/fixtures/glyphcrypt-neutral.json', 'utf8'),
        ) as {
            payload: string;
            presets: { mathSans: string; fullwidth: string };
        };
        for (const [name, text] of Object.entries(fixture.presets)) {
            const [result] = decodeGlyphCrypt(text);
            expect(result.text).toBe(fixture.payload);
            expect(result.method).toBe(
                name === 'mathSans'
                    ? 'glyphcrypt-math-sans'
                    : 'glyphcrypt-fullwidth',
            );
            expect(result.byteSourceSpans).toHaveLength(2);
            expect(decodeGlyphCrypt(text.slice(0, -1))).toEqual([]);
        }
    });
});
