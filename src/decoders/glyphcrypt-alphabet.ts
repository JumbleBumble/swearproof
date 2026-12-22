/**
 * Direct Unicode carrier membership, not a character-to-index table.
 * https://www.unicode.org/charts/PDF/U1D400.pdf
 * https://www.unicode.org/charts/PDF/UFF00.pdf
 */
export type GlyphCryptMethod = 'glyphcrypt-math-sans' | 'glyphcrypt-fullwidth';

function inRange(value: number, start: number, count: number): boolean {
    return value >= start && value < start + count;
}

export function isStyledCarrier(
    codePoint: number,
    method: GlyphCryptMethod,
): boolean {
    if (method === 'glyphcrypt-math-sans') {
        return (
            inRange(codePoint, 0x1d5a0, 52) || inRange(codePoint, 0x1d7e2, 10)
        );
    }
    return (
        inRange(codePoint, 0xff10, 10) ||
        inRange(codePoint, 0xff21, 26) ||
        inRange(codePoint, 0xff41, 26)
    );
}

export function carrierBit(
    codePoint: number,
    method: GlyphCryptMethod,
): 0 | 1 | undefined {
    if (
        inRange(codePoint, 0x30, 10) ||
        inRange(codePoint, 0x41, 26) ||
        inRange(codePoint, 0x61, 26)
    ) {
        return 0;
    }
    return isStyledCarrier(codePoint, method) ? 1 : undefined;
}
