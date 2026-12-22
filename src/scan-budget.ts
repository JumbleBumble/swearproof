import { SWEARPROOF_LIMITS } from './limits.js';
import { SwearproofRangeError } from './errors.js';
import type {
    ScanLimitation,
    ScanBudgetOptions,
    SourceSpan,
    DetectionEvidence,
} from './types.js';
import type { MappingEvidence } from './normalization/source-tracking.js';

export class ScanBudgetExceeded extends SwearproofRangeError {
    constructor(
        public readonly limitation: Extract<
            ScanLimitation,
            'match-budget' | 'evidence-budget' | 'candidate-budget'
        >,
    ) {
        super(
            limitation === 'match-budget'
                ? 'scan-match-limit'
                : limitation === 'evidence-budget'
                  ? 'scan-evidence-limit'
                  : 'scan-candidate-limit',
            'scan resource budget exhausted',
        );
    }
}

/** One shared counter per public scan, including intermediate results and both fragment joins. */
export class ScanBudget {
    private matches = 0;
    private evidence = 0;
    private candidates = 0;
    constructor(private readonly options: ScanBudgetOptions) {}

    public candidate(count: number): void {
        this.candidates += count;
        if (
            this.candidates >
            (this.options.maximumCandidates ?? SWEARPROOF_LIMITS.scanCandidates)
        )
            throw new ScanBudgetExceeded('candidate-budget');
    }

    public match(
        spans: readonly SourceSpan[],
        mapping: readonly MappingEvidence[],
        additional: readonly DetectionEvidence[],
    ): void {
        if (
            ++this.matches >
            (this.options.maximumMatches ?? SWEARPROOF_LIMITS.scanMatches)
        )
            throw new ScanBudgetExceeded('match-budget');
        // Count records and their span references, including nested/duplicated evidence.
        let weight = 1 + 2 * spans.length;
        for (const item of mapping)
            weight += 1 + (item.sourceSpan ? 1 : spans.length);
        for (const item of additional)
            weight += 1 + (item.sourceSpans?.length ?? 0);
        this.evidence += weight;
        if (
            this.evidence >
            (this.options.maximumEvidence ??
                SWEARPROOF_LIMITS.scanEvidenceUnits)
        )
            throw new ScanBudgetExceeded('evidence-budget');
    }
}
