import assert from 'node:assert/strict';
import { describe, it } from 'vitest';

import { decodeGlyphCrypt } from '../../src/decoders/glyphcrypt.js';

const PRESETS = [
    { method: 'glyphcrypt-math-sans', zero: 'aA0', one: '𝖺𝖠𝟢' },
    { method: 'glyphcrypt-fullwidth', zero: 'aA0', one: 'ａＡ０' },
] as const;

type Preset = (typeof PRESETS)[number];

// Synthetic neutral test frames, not an upstream encoder implementation.
function carrier(
    bytes: readonly number[],
    preset: Preset,
    prefix = '',
    separator = '',
) {
    const zero = Array.from(preset.zero);
    const one = Array.from(preset.one);
    const spans: Array<{ start: number; end: number }> = [];
    let input = prefix;
    const bits = bytes
        .map((byte) => byte.toString(2).padStart(8, '0'))
        .join('');
    for (const bit of bits) {
        const alphabet = bit === '0' ? zero : one;
        const glyph = alphabet[spans.length % alphabet.length];
        const start = input.length;
        input += glyph;
        spans.push({ start, end: input.length });
        input += separator;
    }
    return { input, spans };
}

function lengthHeader(length: number): number[] {
    const groups: number[] = [];
    do {
        const remainder = length % 128;
        length = Math.floor(length / 128);
        groups.push(remainder + (length > 0 ? 128 : 0));
    } while (length > 0);
    return groups;
}

for (const preset of PRESETS) {
    describe(`neutral format contract: ${preset.method}`, () => {
        it('reports exact payload byte spans across ignored and astral characters', () => {
            const { input, spans } = carrier(
                [3, 0xc3, 0xa9, 0x61, 0xff],
                preset,
                '😀 ',
                '·',
            );
            const results = decodeGlyphCrypt(input);
            assert.equal(results.length, 1);
            const result = results[0];
            assert.equal(result.method, preset.method);
            assert.equal(result.text, 'éa');
            assert.equal(result.confidence, 'high');
            assert.deepEqual(result.byteSourceSpans, [
                spans.slice(8, 16),
                spans.slice(16, 24),
                spans.slice(24, 32),
            ]);
            assert.deepEqual(result.sourceSpan, {
                start: spans[8].start,
                end: spans[31].end,
            });
        });

        it('accepts byte lengths at the one-byte and two-byte header boundaries', () => {
            for (const length of [1, 127, 128, 255, 256]) {
                const header = lengthHeader(length);
                const { input, spans } = carrier(
                    [...header, ...Array<number>(length).fill(0x61)],
                    preset,
                );
                const results = decodeGlyphCrypt(input);
                assert.equal(results.length, 1);
                assert.equal(results[0].method, preset.method);
                assert.equal(results[0].text, 'a'.repeat(length));
                assert.equal(results[0].byteSourceSpans.length, length);
                assert.deepEqual(results[0].sourceSpan, {
                    start: spans[header.length * 8].start,
                    end: spans[spans.length - 1].end,
                });
            }
        });

        it('rejects invalid headers, invalid UTF-8 and disallowed payloads', () => {
            const frames = [
                [0, 0x61],
                [0x80, 0x80, 0x80, 0x80, 0x01, 0x61],
                [2, 0x61],
                [2, 0xc3, 0x28],
                [3, 0xed, 0xa0, 0x80],
                [2, 0x61, 0x00],
                [2, 0x31, 0x32],
                [...lengthHeader(257), ...Array<number>(257).fill(0x61)],
            ];
            for (const bytes of frames) {
                assert.deepEqual(
                    decodeGlyphCrypt(carrier(bytes, preset).input),
                    [],
                    `unexpected result for frame length ${bytes.length}`,
                );
            }
        });

        it('preserves legacy non-minimal headers and incomplete trailing padding', () => {
            const { input, spans } = carrier([0x81, 0, 0x61], preset);
            const results = decodeGlyphCrypt(input + 'a');
            assert.equal(results.length, 1);
            assert.equal(results[0].text, 'a');
            assert.deepEqual(results[0].byteSourceSpans, [spans.slice(16)]);
        });

        it('strips exactly one leading UTF-8 BOM and retains byte ownership', () => {
            const { input, spans } = carrier(
                [7, 0xef, 0xbb, 0xbf, 0xef, 0xbb, 0xbf, 0x61],
                preset,
            );
            const results = decodeGlyphCrypt(input);
            assert.equal(results.length, 1);
            assert.equal(results[0].text, '\ufeffa');
            assert.equal(results[0].byteSourceSpans.length, 7);
            assert.deepEqual(results[0].byteSourceSpans[0], spans.slice(8, 16));
            assert.deepEqual(results[0].sourceSpan, {
                start: spans[8].start,
                end: spans[spans.length - 1].end,
            });
        });

        it('enforces the input limit in code points rather than UTF-16 units', () => {
            const { input } = carrier([1, 0x61], preset);
            const padded = input + '😀'.repeat(4096 - Array.from(input).length);
            assert.equal(Array.from(padded).length, 4096);
            const results = decodeGlyphCrypt(padded);
            assert.equal(results.length, 1);
            assert.equal(results[0].text, 'a');
            assert.deepEqual(decodeGlyphCrypt(padded + '.'), []);
        });
    });
}
