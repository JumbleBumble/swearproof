import { SWEARPROOF_LIMITS } from '../limits.js';
import type { ConfidenceLevel, SourceSpan, ScanLimitation } from '../types.js';
import { buildRotationMap, rotationProvenance } from './orientation-map.js';

import {
    buildTransformedText,
    type MappingEvidence,
    sourceCodePointUnits,
    type TrackedUnit,
    type TransformedText,
} from '../normalization/source-tracking.js';

export interface OrientationRepresentation {
    transformed: TransformedText;
    confidence: ConfidenceLevel;
    evidenceCount: number;
    sourceSpan: SourceSpan;
}

const ROTATION_MAP = buildRotationMap();

const ORIENTATION_EVIDENCE = new Set(
    [...ROTATION_MAP.keys()].filter(
        (character) => (character.codePointAt(0) ?? 0) > 0x7f,
    ),
);
const MAX_CANDIDATE_CODE_POINTS = SWEARPROOF_LIMITS.orientationTokenCodePoints;
const MIN_ORIENTATION_EVIDENCE = 3;
const MIN_DISTINCT_ORIENTATION_ANCHORS = 2;

// Named turned forms are a stronger structural signal than ordinary
// visual approximations, but also occur naturally in phonetic notation.
const ORIENTATION_ANCHORS = new Set('ɐǝℲɥᴉʞɯɹʇʌʍʎ');

export function createOrientationRepresentations(
    input: string,
    report?: (reason: ScanLimitation) => void,
): OrientationRepresentation[] {
    let hasOrientationEvidence = false;
    for (const character of input) {
        if (ORIENTATION_EVIDENCE.has(character)) {
            hasOrientationEvidence = true;
            break;
        }
    }
    if (!hasOrientationEvidence) {
        return [];
    }

    const sourceUnits = sourceCodePointUnits(input);
    const representations: OrientationRepresentation[] = [];
    let offset = 0;

    while (
        offset < sourceUnits.length &&
        representations.length < SWEARPROOF_LIMITS.orientationCandidates
    ) {
        while (
            offset < sourceUnits.length &&
            /\s/u.test(sourceUnits[offset].value)
        ) {
            offset++;
        }
        if (offset >= sourceUnits.length) {
            break;
        }

        const start = offset;
        while (
            offset < sourceUnits.length &&
            !/\s/u.test(sourceUnits[offset].value)
        ) {
            offset++;
        }
        const end = offset;
        if (end - start > MAX_CANDIDATE_CODE_POINTS) {
            if (
                report &&
                sourceUnits
                    .slice(start, end)
                    .filter((unit) => ORIENTATION_EVIDENCE.has(unit.value))
                    .length >= MIN_ORIENTATION_EVIDENCE
            )
                report('orientation-token-limit');
            continue;
        }

        const candidate = sourceUnits.slice(start, end);
        const evidenceCount = candidate.filter((unit) =>
            ORIENTATION_EVIDENCE.has(unit.value),
        ).length;
        if (evidenceCount < MIN_ORIENTATION_EVIDENCE) {
            continue;
        }

        const transformedUnits: TrackedUnit[] = [];
        for (const unit of [...candidate].reverse()) {
            const mapped =
                ROTATION_MAP.get(unit.value) ??
                ROTATION_MAP.get(unit.value.toLowerCase());
            if (!mapped) {
                transformedUnits.push(unit);
                continue;
            }
            const mapping: MappingEvidence | undefined =
                mapped === unit.value
                    ? undefined
                    : {
                          kind: 'orientation',
                          source: unit.value,
                          target: mapped,
                          confidence: ORIENTATION_EVIDENCE.has(unit.value)
                              ? 'high'
                              : 'ambiguous',
                          provenance: rotationProvenance(unit.value),
                          occurrence: String(unit.sourceSpans[0].start),
                          sourceSpan: unit.sourceSpans[0],
                      };
            transformedUnits.push({
                value: mapped,
                sourceSpans: unit.sourceSpans,
                evidence: mapping,
            });
        }

        const spans = candidate.flatMap((unit) => unit.sourceSpans);
        const transformed = buildTransformedText(
            transformedUnits,
            'upside-down',
        );
        representations.push({
            transformed,
            confidence:
                evidenceCount >= MIN_ORIENTATION_EVIDENCE
                    ? 'high'
                    : 'ambiguous',
            evidenceCount,
            sourceSpan: {
                start: Math.min(...spans.map((span) => span.start)),
                end: Math.max(...spans.map((span) => span.end)),
            },
        });
    }

    if (
        report &&
        offset < sourceUnits.length &&
        sourceUnits
            .slice(offset)
            .some((unit) => ORIENTATION_EVIDENCE.has(unit.value))
    )
        report('orientation-candidate-limit');
    return representations;
}

/** Summarize only changed units covered by the nested match's source spans. */
export function summarizeOrientationMatchEvidence(
    transformed: TransformedText,
    matchedSourceSpans: readonly SourceSpan[],
): {
    mappingEvidence: MappingEvidence[];
    nonAsciiCount: number;
    distinctAnchorCount: number;
    sufficient: boolean;
} {
    const mappingEvidence: MappingEvidence[] = [];
    const anchors = new Set<string>();
    let nonAsciiCount = 0;

    for (const unit of transformed.units) {
        const evidence = unit.evidence;
        const span = evidence?.sourceSpan;
        if (
            evidence?.kind !== 'orientation' ||
            !span ||
            !matchedSourceSpans.some(
                (matched) =>
                    matched.start <= span.start && matched.end >= span.end,
            )
        ) {
            continue;
        }

        mappingEvidence.push(evidence);
        // ASCII rotations and lowercase fallbacks are reported but do not
        // satisfy the exact non-ASCII evidence threshold.
        if (!ORIENTATION_EVIDENCE.has(evidence.source)) {
            continue;
        }
        nonAsciiCount++;
        if (ORIENTATION_ANCHORS.has(evidence.source)) {
            anchors.add(evidence.source);
        }
    }

    return {
        mappingEvidence,
        nonAsciiCount,
        distinctAnchorCount: anchors.size,
        sufficient:
            nonAsciiCount >= MIN_ORIENTATION_EVIDENCE &&
            anchors.size >= MIN_DISTINCT_ORIENTATION_ANCHORS,
    };
}
