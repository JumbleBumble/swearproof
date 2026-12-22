import {
    buildTransformedText,
    sourceCodePointUnits,
    type TransformedText,
} from '../normalization/source-tracking.js';

/**
 * Exact-glyph visual hypotheses from user-supplied moderation regressions.
 * These are not Unicode equivalences. Never case-fold this lookup or use
 * these hypotheses alone to make an actionable moderation decision.
 */
const OBSERVED_VISUAL_CANDIDATES = new Map<string, string>([
    ['η', 'n'],
    ['ق', 'g'],
    ['Δ', 'a'],
    ['เ', 'i'],
    ['ᑎ', 'n'],
    ['ﻮ', 'g'],
    ['几', 'n'],
    ['丨', 'i'],
    ['卂', 'a'],
    ['ռ', 'n'],
    ['ᓰ', 'i'],
]);

export function createObservedVisualRepresentation(
    input: string,
): TransformedText | undefined {
    if (![...input].some((glyph) => OBSERVED_VISUAL_CANDIDATES.has(glyph))) {
        return undefined;
    }

    const units = sourceCodePointUnits(input).map((unit) => {
        const target = OBSERVED_VISUAL_CANDIDATES.get(unit.value);
        if (target === undefined) {
            return unit;
        }
        return {
            ...unit,
            value: target,
            evidence: {
                kind: 'supplementary' as const,
                source: unit.value,
                target,
                confidence: 'ambiguous' as const,
                provenance: 'user-observed visual hypothesis',
                occurrence: String(unit.sourceSpans[0].start),
                sourceSpan: unit.sourceSpans[0],
            },
        };
    });

    return buildTransformedText(units, 'observed-visual');
}
