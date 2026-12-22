import type { ConfidenceLevel, SourceSpan } from '../types.js';

export interface MappingEvidence {
    kind:
        | 'compatibility'
        | 'official-confusable'
        | 'uts39'
        | 'supplementary'
        | 'orientation'
        | 'bidi';
    source: string;
    target: string;
    confidence: ConfidenceLevel;
    provenance?: string;
    occurrence?: string;
    sourceSpan?: SourceSpan;
}

export interface TrackedUnit {
    value: string;
    sourceSpans: SourceSpan[];
    evidence?: MappingEvidence;
}

export interface TransformedText {
    value: string;
    transformation: string;
    units: TrackedUnit[];
    sourceSpansByCodeUnit: SourceSpan[][];
    evidenceByCodeUnit: Array<MappingEvidence | undefined>;
}

export function sourceCodePointUnits(value: string): TrackedUnit[] {
    const units: TrackedUnit[] = [];
    let offset = 0;
    for (const character of value) {
        const span = { start: offset, end: offset + character.length };
        units.push({ value: character, sourceSpans: [span] });
        offset += character.length;
    }
    return units;
}

export function buildTransformedText(
    units: TrackedUnit[],
    transformation: string,
): TransformedText {
    const sourceSpansByCodeUnit: SourceSpan[][] = [];
    const evidenceByCodeUnit: Array<MappingEvidence | undefined> = [];
    let value = '';

    for (const unit of units) {
        value += unit.value;
        for (let index = 0; index < unit.value.length; index++) {
            sourceSpansByCodeUnit.push(unit.sourceSpans);
            evidenceByCodeUnit.push(unit.evidence);
        }
    }

    return {
        value,
        transformation,
        units,
        sourceSpansByCodeUnit,
        evidenceByCodeUnit,
    };
}

export function sourceSpansForRange(
    sourceSpansByCodeUnit: SourceSpan[][],
    start: number,
    end: number,
): SourceSpan[] {
    const spans = new Map<string, SourceSpan>();
    for (const span of sourceSpansByCodeUnit.slice(start, end)) {
        for (const source of span ?? []) {
            spans.set(`${source.start}:${source.end}`, source);
        }
    }
    return [...spans.values()].sort((left, right) => left.start - right.start);
}
