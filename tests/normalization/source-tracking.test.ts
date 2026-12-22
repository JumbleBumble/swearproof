import { describe, expect, it } from 'vitest';

import {
    buildTransformedText,
    sourceCodePointUnits,
    sourceSpansForRange,
} from '../../src/normalization/source-tracking.js';

describe('source tracking', () => {
    it('uses UTF-16 source offsets for code points and transformed expansions', () => {
        const source = sourceCodePointUnits('a😀b');
        expect(source.map((unit) => unit.sourceSpans[0])).toEqual([
            { start: 0, end: 1 },
            { start: 1, end: 3 },
            { start: 3, end: 4 },
        ]);

        const transformed = buildTransformedText(
            [
                { value: 'a', sourceSpans: source[0].sourceSpans },
                { value: 'xy', sourceSpans: source[1].sourceSpans },
                { value: 'b', sourceSpans: source[2].sourceSpans },
            ],
            'test-expansion',
        );
        expect(transformed.value).toBe('axyb');
        expect(transformed.sourceSpansByCodeUnit).toHaveLength(
            transformed.value.length,
        );
        expect(
            sourceSpansForRange(transformed.sourceSpansByCodeUnit, 1, 3),
        ).toEqual([{ start: 1, end: 3 }]);
    });
});
