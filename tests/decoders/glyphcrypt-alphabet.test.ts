import { describe, expect, it } from 'vitest';

import { carrierBit } from '../../src/decoders/glyphcrypt-alphabet.js';

describe('Unicode carrier membership', () => {
    it.each([
        ['glyphcrypt-math-sans', 0x1d5a0, 52],
        ['glyphcrypt-math-sans', 0x1d7e2, 10],
        ['glyphcrypt-fullwidth', 0xff10, 10],
        ['glyphcrypt-fullwidth', 0xff21, 26],
        ['glyphcrypt-fullwidth', 0xff41, 26],
    ] as const)(
        'accepts exactly the selected range: %s %i',
        (method, start, count) => {
            for (let offset = 0; offset < count; offset++) {
                expect(carrierBit(start + offset, method)).toBe(1);
            }
            expect(carrierBit(start - 1, method)).toBeUndefined();
            expect(carrierBit(start + count, method)).toBeUndefined();
        },
    );

    it('distinguishes ASCII, other styles and punctuation', () => {
        for (const method of [
            'glyphcrypt-math-sans',
            'glyphcrypt-fullwidth',
        ] as const) {
            for (const glyph of 'aAzZ09') {
                expect(carrierBit(glyph.codePointAt(0)!, method)).toBe(0);
            }
            for (const glyph of '𝘼𝒶𝟗！😀 ') {
                expect(
                    carrierBit(glyph.codePointAt(0)!, method),
                ).toBeUndefined();
            }
        }
    });
});
