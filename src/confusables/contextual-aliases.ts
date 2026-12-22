import { confusablesMap } from 'confusables';
import type { SourceSpan } from '../types.js';

interface ContextualAlias {
    readonly target: string;
    readonly provenance: string;
    readonly requiresLeet: boolean;
    readonly prefixOnly?: boolean;
}

export interface ContextualMatch extends SourceSpan {
    readonly glyphStart: number;
    readonly glyphEnd: number;
    readonly alias: ContextualAlias;
}

// Targets come from the existing licensed dependency. Only individually
// selected shapes are eligible, not the dependency's full mapping table.
const aliases = new Map<string, ContextualAlias>();
for (const source of '⅁⅄∀∩⊖⊝⊥⍵⍶♭꒝꒤') {
    const target = confusablesMap.get(source)?.toLowerCase();
    if (target && /^[a-z]$/u.test(target)) {
        aliases.set(source, {
            target,
            provenance: 'Reviewed direct contextual confusable',
            requiresLeet: false,
            prefixOnly: '∀∩⊖⊝⊥'.includes(source),
        });
    }
}
const leetTargets: Readonly<Record<string, string>> = {
    '2': 'z',
    '3': 'e',
    '4': 'a',
    '6': 'g',
};
for (const source of 'ƨʒзчбᒿ') {
    const digit = confusablesMap.get(source);
    const target = digit && leetTargets[digit];
    if (target) {
        aliases.set(source, {
            target,
            provenance:
                'Reviewed contextual shape through one bounded digit substitution',
            requiresLeet: true,
        });
    }
}

const sourcePattern = new RegExp(`[${[...aliases.keys()].join('')}]`, 'u');
const asciiLetter = /^[a-z]$/u;
const excludesBoundary = /[\p{L}\p{N}\p{M}\p{S}]/u;

/**
 * Index complete contiguous normalized tokens in one forward pass.
 * Require exactly one selected glyph and at least three literal ASCII
 * letters. Math operators are eligible only at the start, never infix.
 * Adjacent script letters, numbers and symbols invalidate the boundary.
 */
export function contextualMatches(
    text: string,
    leetspeak: boolean,
): Map<string, ContextualMatch[]> {
    const matches = new Map<string, ContextualMatch[]>();
    if (!sourcePattern.test(text)) return matches;
    let offset = 0;
    let start = 0;
    let body = '';
    let glyph: Omit<ContextualMatch, keyof SourceSpan> | undefined;
    let invalid = false;
    let prior = '';
    let left = '';
    const flush = (right: string) => {
        if (
            glyph &&
            !invalid &&
            body.length >= 4 &&
            !excludesBoundary.test(left) &&
            !excludesBoundary.test(right)
        ) {
            const match = { start, end: offset, ...glyph };
            const list = matches.get(body);
            if (list) list.push(match);
            else matches.set(body, [match]);
        }
        body = '';
        glyph = undefined;
        invalid = false;
    };
    for (const actual of text) {
        const alias = aliases.get(actual);
        if (asciiLetter.test(actual) || alias) {
            if (!body.length) {
                start = offset;
                left = prior;
            }
            if (alias) {
                if (
                    glyph ||
                    (alias.requiresLeet && !leetspeak) ||
                    (alias.prefixOnly && offset !== start)
                )
                    invalid = true;
                glyph = {
                    glyphStart: offset,
                    glyphEnd: offset + actual.length,
                    alias,
                };
                body += alias.target;
            } else {
                body += actual;
            }
        } else {
            flush(actual);
        }
        offset += actual.length;
        prior = actual;
    }
    flush('');
    return matches;
}
