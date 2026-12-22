import { SWEARPROOF_LIMITS } from '../limits.js';
import type { ScanLimitation } from '../types.js';
import bidiFactory from 'bidi-js';
import type { Bidi } from 'bidi-js';

import {
    buildTransformedText,
    type MappingEvidence,
    sourceCodePointUnits,
    type TrackedUnit,
    type TransformedText,
} from '../normalization/source-tracking.js';

const bidi = (bidiFactory as unknown as () => Bidi)();
const MAX_BIDI_CODE_UNITS = SWEARPROOF_LIMITS.bidirectionalCodeUnits;
const BIDI_CONTROLS = new Set([
    '\u061c',
    '\u200e',
    '\u200f',
    '\u202a',
    '\u202b',
    '\u202c',
    '\u202d',
    '\u202e',
    '\u2066',
    '\u2067',
    '\u2068',
    '\u2069',
]);

export interface BidirectionalRepresentation {
    transformed?: TransformedText;
    hasControls: boolean;
    balanced: boolean;
    skipped: boolean;
}

export function createBidirectionalRepresentation(
    input: string,
    report?: (reason: ScanLimitation) => void,
): BidirectionalRepresentation {
    let hasControls = false;
    for (const character of input) {
        if (BIDI_CONTROLS.has(character)) {
            hasControls = true;
            break;
        }
    }
    if (!hasControls) {
        return { hasControls, balanced: true, skipped: false };
    }
    const units = sourceCodePointUnits(input);
    if (
        input.length > MAX_BIDI_CODE_UNITS ||
        [...input].some((character) => character.length > 1)
    ) {
        if (input.length > MAX_BIDI_CODE_UNITS)
            report?.('bidirectional-length-limit');
        if ([...input].some((character) => character.length > 1))
            report?.('bidirectional-supplementary');
        return { hasControls, balanced: isBalanced(input), skipped: true };
    }

    const balanced = isBalanced(input);
    const levels = bidi.getEmbeddingLevels(input);
    const indices = bidi.getReorderedIndices(input, levels);
    const mirrored = bidi.getMirroredCharactersMap(input, levels.levels);
    const transformedUnits: TrackedUnit[] = indices.map((sourceIndex) => {
        const source = units[sourceIndex];
        const value = mirrored.get(sourceIndex) ?? source.value;
        const evidence: MappingEvidence | undefined =
            value === source.value
                ? undefined
                : {
                      kind: 'bidi',
                      source: source.value,
                      target: value,
                      confidence: 'ambiguous',
                      provenance:
                          'Unicode Bidirectional Algorithm visual mirroring',
                  };
        return { value, sourceSpans: source.sourceSpans, evidence };
    });

    return {
        transformed: buildTransformedText(
            transformedUnits,
            'bidi-visual-order',
        ),
        hasControls,
        balanced,
        skipped: false,
    };
}

function isBalanced(input: string): boolean {
    const stack: Array<'embedding' | 'isolate'> = [];
    for (const character of input) {
        if (['\u202a', '\u202b', '\u202d', '\u202e'].includes(character)) {
            stack.push('embedding');
        } else if (character === '\u202c') {
            if (stack.pop() !== 'embedding') {
                return false;
            }
        } else if (['\u2066', '\u2067', '\u2068'].includes(character)) {
            stack.push('isolate');
        } else if (character === '\u2069') {
            const isolateIndex = stack.lastIndexOf('isolate');
            if (isolateIndex < 0) {
                return false;
            }
            stack.splice(isolateIndex);
        }
    }
    return stack.length === 0;
}
