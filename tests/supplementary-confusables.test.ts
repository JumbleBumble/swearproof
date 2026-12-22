import { describe, expect, it } from 'vitest';

import { Swearproof } from '../dist/index.js';
import { SUPPLEMENTARY_VISUAL_CONFUSABLES } from '../src/supplementary-confusables.js';

describe('supplementary visual mappings', () => {
    it('validates unique Unicode glyphs and exercises every mapping end to end', () => {
        const targets = Object.keys(SUPPLEMENTARY_VISUAL_CONFUSABLES);
        const service = new Swearproof({
            blockedWords: targets.map((target) => target.repeat(4)),
        });
        const interpretations = new Map<string, string[]>();

        for (const [target, glyphs] of Object.entries(
            SUPPLEMENTARY_VISUAL_CONFUSABLES,
        )) {
            expect(target).toMatch(/^[a-z]$/u);
            expect(new Set(glyphs).size).toBe(glyphs.length);

            for (const glyph of glyphs) {
                expect([...glyph]).toHaveLength(1);
                expect(glyph.codePointAt(0)).toBeGreaterThan(0x7f);
                const mappedTargets = interpretations.get(glyph) ?? [];
                mappedTargets.push(target);
                interpretations.set(glyph, mappedTargets);

                const detection = service.analyze(
                    `${glyph}${target.repeat(3)}`,
                );
                expect(detection?.words).toContain(target.repeat(4));
            }
        }

        expect(
            [...interpretations.entries()]
                .filter(([, mappedTargets]) => mappedTargets.length > 1)
                .map(([glyph]) => glyph),
        ).toEqual(['Ր']);
    });
});
