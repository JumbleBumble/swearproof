import { assert, describe, expect, it } from 'vitest';

import { createBidirectionalRepresentation } from '../../src/transformations/bidirectional.js';

describe('bidirectional representation', () => {
    it('leaves ordinary RTL text on the logical-order path', () => {
        for (const text of [
            'مرحبا بالعالم',
            'שלום עולם',
            'English עברית العربية',
        ]) {
            expect(createBidirectionalRepresentation(text)).toEqual({
                hasControls: false,
                balanced: true,
                skipped: false,
            });
        }
    });

    it('tracks visual-order source spans and reports unbalanced controls', () => {
        const balanced = createBidirectionalRepresentation('a\u202ebc\u202c');
        expect(balanced.hasControls).toBe(true);
        expect(balanced.balanced).toBe(true);
        assert.isDefined(balanced.transformed);
        expect(balanced.transformed.sourceSpansByCodeUnit).toHaveLength(
            balanced.transformed.value.length,
        );

        const malformed = createBidirectionalRepresentation('\u202eab');
        expect(malformed.balanced).toBe(false);
    });

    it('skips non-BMP text rather than returning unreliable UTF-16 mappings', () => {
        expect(createBidirectionalRepresentation('😀\u202eab')).toMatchObject({
            hasControls: true,
            skipped: true,
        });
    });
});
