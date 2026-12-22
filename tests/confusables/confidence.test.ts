import type { MappingEvidence } from '../../src/normalization/source-tracking.js';
import { describe, expect, it } from 'vitest';

import { evaluateMappingConfidence } from '../../src/confusables/confidence.js';

function mapping(
    source: string,
    target: string,
    confidence: MappingEvidence['confidence'] = 'high',
    kind: MappingEvidence['kind'] = 'supplementary',
): MappingEvidence {
    return { kind, source, target, confidence };
}

describe('Swearproof mapping confidence', () => {
    it('allows one high-confidence supplementary glyph in an exact, contextual match', () => {
        expect(
            evaluateMappingConfidence({
                evidence: [mapping('ᛋ', 's')],
                configuredWordLength: 4,
                hasWordBoundary: true,
                usesWildcard: false,
            }),
        ).toMatchObject({ confidence: 'high', disposition: 'actionable' });
    });

    it('keeps a lone ambiguous mapping informational', () => {
        expect(
            evaluateMappingConfidence({
                evidence: [mapping('ノ', 'i', 'ambiguous')],
                configuredWordLength: 6,
                hasWordBoundary: true,
                usesWildcard: false,
            }),
        ).toMatchObject({
            confidence: 'ambiguous',
            disposition: 'informational',
        });
    });

    it('requires sufficient independent evidence when ambiguous mappings contribute', () => {
        const evidence = [
            mapping('ノ', 'i', 'ambiguous'),
            mapping('П', 'n', 'high', 'official-confusable'),
            mapping('ᘜ', 'g', 'high', 'official-confusable'),
            mapping('乇', 'e', 'high', 'official-confusable'),
            mapping('ᖇ', 'r', 'high', 'official-confusable'),
        ];
        expect(
            evaluateMappingConfidence({
                evidence,
                configuredWordLength: 6,
                hasWordBoundary: true,
                usesWildcard: false,
            }),
        ).toMatchObject({ confidence: 'high', disposition: 'actionable' });
        expect(
            evaluateMappingConfidence({
                evidence: evidence.slice(0, 3),
                configuredWordLength: 6,
                hasWordBoundary: true,
                usesWildcard: false,
            }),
        ).toMatchObject({
            confidence: 'ambiguous',
            disposition: 'informational',
        });
    });

    it('does not let wildcard matches qualify for single-glyph enforcement', () => {
        expect(
            evaluateMappingConfidence({
                evidence: [mapping('ᛋ', 's')],
                configuredWordLength: 4,
                hasWordBoundary: false,
                usesWildcard: true,
            }),
        ).toMatchObject({
            confidence: 'ambiguous',
            disposition: 'informational',
        });
    });
});
