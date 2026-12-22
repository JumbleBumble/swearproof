import type { MappingEvidence } from '../normalization/source-tracking.js';
import type { ConfidenceLevel, DetectionDisposition } from '../types.js';

export interface ConfidenceInput {
    evidence: Array<MappingEvidence | undefined>;
    configuredWordLength: number;
    hasWordBoundary: boolean;
    usesWildcard: boolean;
}

export interface ConfidenceResult {
    confidence: ConfidenceLevel;
    disposition: DetectionDisposition;
    supplementarySourceCount: number;
    ambiguousSourceCount: number;
    uniqueMappingTypeCount: number;
    distinctSourceOccurrenceCount: number;
    repeatedSourceOccurrenceCount: number;
}

export function evaluateMappingConfidence(
    input: ConfidenceInput,
): ConfidenceResult {
    const mapped = new Map<string, MappingEvidence>();
    const occurrences = new Set<string>();
    for (const [index, evidence] of input.evidence.entries()) {
        if (evidence) {
            mapped.set(
                `${evidence.kind}:${evidence.source}:${evidence.target}`,
                evidence,
            );
            occurrences.add(
                evidence.occurrence ??
                    `${evidence.kind}:${evidence.source}:${evidence.target}:${index}`,
            );
        }
    }

    const values = [...mapped.values()];
    const supplementary = values.filter(
        (evidence) => evidence.kind === 'supplementary',
    );
    const supplementarySourceCount = new Set(
        supplementary.map((evidence) => evidence.source),
    ).size;
    const ambiguousSourceCount = supplementary.filter(
        (evidence) => evidence.confidence !== 'high',
    ).length;
    const occurrenceCounts = new Map<string, number>();
    for (const evidence of input.evidence) {
        if (evidence) {
            const type = `${evidence.kind}:${evidence.source}:${evidence.target}`;
            occurrenceCounts.set(type, (occurrenceCounts.get(type) ?? 0) + 1);
        }
    }
    const distinctSourceOccurrenceCount = occurrences.size;
    const repeatedSourceOccurrenceCount = [...occurrenceCounts.values()].reduce(
        (total, count) => total + Math.max(0, count - 1),
        0,
    );
    const uniqueMappingTypeCount = mapped.size;

    if (!supplementarySourceCount) {
        return {
            confidence: 'high',
            disposition: 'actionable',
            supplementarySourceCount,
            ambiguousSourceCount,
            uniqueMappingTypeCount,
            distinctSourceOccurrenceCount,
            repeatedSourceOccurrenceCount,
        };
    }

    const singleGlyphHasContext =
        supplementarySourceCount === 1 &&
        input.configuredWordLength >= 4 &&
        input.hasWordBoundary &&
        !input.usesWildcard;
    const highConfidenceSources = new Set(
        values
            .filter((evidence) => evidence.confidence === 'high')
            .map((evidence) => evidence.source),
    ).size;
    const strongContributions =
        ambiguousSourceCount === 0
            ? supplementarySourceCount >= 2 || singleGlyphHasContext
            : ambiguousSourceCount <= 3 &&
              highConfidenceSources >= 2 &&
              new Set(values.map((evidence) => evidence.source)).size >= 5 &&
              input.configuredWordLength >= 6 &&
              input.hasWordBoundary &&
              !input.usesWildcard;

    return {
        confidence: strongContributions ? 'high' : 'ambiguous',
        disposition: strongContributions ? 'actionable' : 'informational',
        supplementarySourceCount,
        ambiguousSourceCount,
        uniqueMappingTypeCount,
        distinctSourceOccurrenceCount,
        repeatedSourceOccurrenceCount,
    };
}
