import { SWEARPROOF_LIMITS } from '../limits.js';
import type { SourceSpan, ScanLimitation } from '../types.js';
import { carrierBit, type GlyphCryptMethod } from './glyphcrypt-alphabet.js';

export interface GlyphCryptDecode {
    method: GlyphCryptMethod;
    text: string;
    byteSourceSpans: SourceSpan[][];
    sourceSpan: SourceSpan;
    confidence: 'high';
}

interface Carrier extends SourceSpan {
    bit: 0 | 1;
}

/**
 * TypeScript integration of the replacement style-bit decoder.
 * See docs/mapping-sources.md for source notes.
 */
export function decodeGlyphCrypt(
    input: string,
    report?: (reason: ScanLimitation) => void,
): GlyphCryptDecode[] {
    if (typeof input !== 'string') {
        throw new TypeError('input must be a string');
    }

    const carriersByPreset: Array<{
        method: GlyphCryptMethod;
        carriers: Carrier[];
    }> = [
        { method: 'glyphcrypt-math-sans', carriers: [] },
        { method: 'glyphcrypt-fullwidth', carriers: [] },
    ];
    let codePointCount = 0;
    for (let offset = 0; offset < input.length;) {
        const scalar = input.codePointAt(offset);
        if (scalar === undefined) break;
        codePointCount++;
        if (codePointCount > SWEARPROOF_LIMITS.decoderInputCodePoints) {
            report?.('decoder-input-limit');
            return [];
        }
        const length = scalar > 0xffff ? 2 : 1;
        for (const { method, carriers } of carriersByPreset) {
            const bit = carrierBit(scalar, method);
            if (bit !== undefined) {
                carriers.push({ bit, start: offset, end: offset + length });
            }
        }
        offset += length;
    }

    const results: GlyphCryptDecode[] = [];

    for (const { method, carriers } of carriersByPreset) {
        if (!carriers.some((carrier) => carrier.bit === 1)) continue;

        let headerLength = 0;
        let payloadLength = 0;
        let headerCarrierCount = 0;
        let headerComplete = false;

        for (let headerByteIndex = 0; headerByteIndex < 4; headerByteIndex++) {
            const carrierStart = headerByteIndex * 8;
            if (carrierStart + 8 > carriers.length) break;
            const byte = readCarrierByte(carriers, carrierStart);
            payloadLength |= (byte & 0x7f) << (7 * headerLength);
            headerLength++;
            headerCarrierCount = headerLength * 8;
            if ((byte & 0x80) === 0) {
                headerComplete = true;
                break;
            }
        }

        if (!headerComplete || headerLength === 0 || headerLength > 4) continue;

        if (payloadLength > SWEARPROOF_LIMITS.decoderPayloadBytes) {
            report?.('decoder-payload-limit');
            continue;
        }
        if (payloadLength === 0) continue;
        const payloadCarrierCount = payloadLength * 8;
        if (carriers.length - headerCarrierCount < payloadCarrierCount)
            continue;

        const payload: number[] = [];
        const payloadCarrierIntervals: SourceSpan[][] = [];
        for (let byteIndex = 0; byteIndex < payloadLength; byteIndex++) {
            const byteStart = headerCarrierCount + byteIndex * 8;
            payload.push(readCarrierByte(carriers, byteStart));
            payloadCarrierIntervals.push(
                carriers.slice(byteStart, byteStart + 8).map((carrier) => ({
                    start: carrier.start,
                    end: carrier.end,
                })),
            );
        }

        const text = decodeUtf8Strict(payload);
        if (text === null) continue;
        if ([...text].some((character) => isControlOrSurrogate(character))) {
            continue;
        }
        if (!/\p{L}/u.test(text)) continue;

        const payloadStart = carriers[headerCarrierCount].start;
        const payloadLast =
            carriers[headerCarrierCount + payloadCarrierCount - 1];
        results.push({
            method,
            text,
            sourceSpan: { start: payloadStart, end: payloadLast.end },
            byteSourceSpans: payloadCarrierIntervals,
            confidence: 'high',
        });
    }

    return results;
}

function readCarrierByte(carriers: Carrier[], start: number): number {
    let value = 0;
    for (let index = 0; index < 8; index++) {
        value = (value << 1) | carriers[start + index].bit;
    }
    return value;
}

function decodeUtf8Strict(bytes: number[]): string | null {
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(
            Uint8Array.from(bytes),
        );
    } catch {
        return null;
    }
}

function isControlOrSurrogate(character: string): boolean {
    const value = character.codePointAt(0) ?? 0;
    return (
        value <= 0x1f ||
        (value >= 0x7f && value <= 0x9f) ||
        (value >= 0xd800 && value <= 0xdfff)
    );
}
