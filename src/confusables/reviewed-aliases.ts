import { confusablesMap } from 'confusables';
import { toUts39Skeleton } from '../uts39.js';

interface ReviewedAlias {
    target: string;
    kind: 'uts39' | 'official-confusable' | 'compatibility';
    provenance: string;
}

// Only individually reviewed code points, not all symbols in either data set.
// Derive targets from the existing licensed sources, rather than reproducing
// the fallback matcher's character table. See docs/mapping-sources.md.
const standardSources = '×ƽ᙮℮⍴⍺⤫⤬⨯∪⊤⋃╳⟙🝨';
const directSources = '¢¥©฿₣₥₦₩₫€₭₱₲₳₵℗℞℟└⎳❌🞨🞩🞪🞫🞬†○◯☾❍⨰';
const reviewed = new Map<string, ReviewedAlias>();
for (const source of standardSources) {
    const target = toUts39Skeleton(source).toLowerCase();
    if (/^[a-z]$/u.test(target)) {
        reviewed.set(source, {
            target,
            kind: 'uts39',
            provenance: 'Unicode UTS #39 reviewed single-character skeleton',
        });
    }
}
for (const source of directSources) {
    const target = confusablesMap.get(source)?.toLowerCase();
    if (target && /^[a-z]$/u.test(target)) {
        reviewed.set(source, {
            target,
            kind: 'official-confusable',
            provenance: 'confusables dependency, reviewed direct symbol',
        });
    }
}

/** https://www.unicode.org/charts/PDF/U1F100.pdf */
export function regionalIndicator(character: string): string | undefined {
    const cp = character.codePointAt(0);
    return character.length === 2 &&
        cp !== undefined &&
        cp >= 0x1f1e6 &&
        cp <= 0x1f1ff
        ? String.fromCharCode(0x61 + cp - 0x1f1e6)
        : undefined;
}

/** Unicode named digit ordinals, including forms without NFKC decomposition.
 * https://www.unicode.org/charts/PDF/U2460.pdf
 * https://www.unicode.org/charts/PDF/U2700.pdf
 */
export function enclosedDigit(character: string): string | undefined {
    const cp = character.codePointAt(0);
    if (cp === undefined || character.length !== 1) return undefined;
    if (cp === 0x24ff) return '0';
    for (const start of [0x24f5, 0x2776, 0x2780, 0x278a]) {
        if (cp >= start && cp < start + (start === 0x24f5 ? 9 : 10)) {
            // Only single-digit names. The tenth dingbat is TEN, not zero.
            const digit = cp - start + 1;
            return digit <= 9 ? String(digit) : undefined;
        }
    }
    return undefined;
}

export function reviewedAlias(character: string): ReviewedAlias | undefined {
    return reviewed.get(character);
}
