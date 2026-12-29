import type { SourceSpan } from '../types.js';

export interface MaskedMatch extends SourceSpan {
    readonly term: string;
}

const TOKEN = /[\p{L}\p{M}\p{N}_*#@]+/gu;
const MASKED = /^\p{L}[\p{L}*#@]*[*#@][\p{L}*#@]*\p{L}$/u;
const MINIMUM_LENGTH = 4;

/** Words whose hidden letters are written as *, # or @. */
export function findMaskedWords(
    text: string,
    terms: readonly string[],
): MaskedMatch[] {
    const byLength = new Map<number, [string, string[]][]>();
    for (const term of terms) {
        const letters = [...term.toLowerCase()];
        const group = byLength.get(letters.length);
        if (group) group.push([term, letters]);
        else byLength.set(letters.length, [[term, letters]]);
    }
    const longest = 2 * Math.max(0, ...byLength.keys());
    const matches: MaskedMatch[] = [];
    for (const { 0: token, index } of text.matchAll(TOKEN)) {
        if (
            token.length < MINIMUM_LENGTH ||
            token.length > longest ||
            !MASKED.test(token)
        )
            continue;
        const characters = [...token.toLowerCase()];
        for (const [term, letters] of byLength.get(characters.length) ?? []) {
            if (
                characters.every(
                    (character, position) =>
                        '*#@'.includes(character) ||
                        character === letters[position],
                )
            )
                matches.push({ term, start: index, end: index + token.length });
        }
    }
    return matches;
}
