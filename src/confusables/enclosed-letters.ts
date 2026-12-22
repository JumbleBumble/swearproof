/**
 * The two contiguous 26-letter ranges in Enclosed Alphanumeric Supplement
 * have letter names in alphabetic order, but no NFKC letter decomposition.
 * https://www.unicode.org/charts/PDF/U1F100.pdf
 *
 * Derive the ASCII letter by ordinal, not from a third-party mapping table.
 */
export function enclosedLetter(character: string): string | undefined {
    const codePoint = character.codePointAt(0);
    if (codePoint === undefined || [...character].length !== 1) {
        return undefined;
    }
    for (const start of [0x1f150, 0x1f170]) {
        if (codePoint >= start && codePoint < start + 26) {
            return String.fromCharCode(0x61 + codePoint - start);
        }
    }
    return undefined;
}
