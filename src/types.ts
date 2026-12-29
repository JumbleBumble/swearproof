/** Heuristic interpretation strength, not a probability. */
export type ConfidenceLevel = 'high' | 'ambiguous' | 'low';
/** Whether a finding contributes to the default enforcement decision. */
export type DetectionDisposition = 'actionable' | 'informational';

/** Stable identifiers for the contributing detection paths. */
export type DetectionMethodId =
    | 'raw-literal'
    | 'unicode-keyword'
    | 'supplementary'
    | 'uts39'
    | 'orientation'
    | 'glyphcrypt'
    | 'bidi-visual'
    | 'masked';

/** Zero-based, end-exclusive UTF-16 coordinates in the indicated source. */
export interface SourceSpan {
    readonly start: number;
    readonly end: number;
}

/** Evidence from one detection path; details vary by method. */
export interface DetectionEvidence {
    readonly methodId: DetectionMethodId;
    readonly confidence: ConfidenceLevel;
    readonly disposition: DetectionDisposition;
    readonly sourceSpans?: readonly SourceSpan[];
    /** Defaults to the original input; combined offsets use the fragment join. */
    readonly coordinateSpace?: 'decoded' | 'combined';
    readonly details?: Readonly<Record<string, string | number | boolean>>;
}

/** Caller-owned text in scan order; IDs must be unique and nonempty. */
export interface TextFragment {
    readonly id: string;
    readonly text: string;
}

/** What to do with a match written only in digits and symbols, such as 455. */
export type NumericMatchPolicy = 'ignore' | 'review' | 'enforce';

export type EvasionSignalId =
    | 'mixedScript'
    | 'invisibleCharacters'
    | 'bidiControls'
    | 'joinersOrSoftHyphen'
    | 'styledLetters'
    | 'fullwidthLetters'
    | 'mixedStyles'
    | 'stackedMarks'
    | 'rotatedLetters'
    | 'spacedLetters'
    | 'symbolInWord'
    | 'extraRepeats'
    | 'multipleLookalikes'
    | 'foreignToContext'
    | 'matchesContext'
    | 'acrossWords';

export interface EvasionSignal {
    readonly id: EvasionSignalId;
    readonly weight: number;
}

/** Why an uncertain lookalike match was or was not escalated. No input text. */
export interface EvasionAssessment {
    readonly score: number;
    readonly signals: readonly EvasionSignal[];
}

export interface EvasionOptions {
    /** Defaults to true. */
    readonly enabled?: boolean;
    /** Integer 1–100; defaults to 3. */
    readonly threshold?: number;
    /** Integers -10–10 overriding single signals; 0 disables a signal. */
    readonly weights?: Partial<Record<EvasionSignalId, number>>;
}

export type ContextVerdict = 'directed' | 'unsure' | 'not-directed';

/** The pattern that decided a context verdict. */
export type ContextCue =
    | 'second-person'
    | 'third-person'
    | 'mention'
    | 'command'
    | 'after-address'
    | 'reported'
    | 'conditional'
    | 'negated'
    | 'question'
    | 'verb-use'
    | 'word-mention'
    | 'thing-description'
    | 'transformed'
    | 'custom'
    | 'no-cue';

/** No input text. */
export interface ContextAssessment {
    readonly verdict: ContextVerdict;
    readonly cue: ContextCue;
}

/** Only act on a rule's matches when they look aimed at a person. */
export interface ContextRule {
    readonly require: 'directed';
    /** For clearly non-directed matches; defaults to review. */
    readonly otherwise?: 'review' | 'ignore';
    /** Phrases containing {term} once, checked before the built-in cues. */
    readonly cues?: {
        readonly directed?: readonly string[];
        readonly notDirected?: readonly string[];
    };
}

/** One reported occurrence of a configured term/rule. */
export interface SwearproofMatch {
    /** Configured term, not necessarily the original input substring. */
    readonly word: string;
    readonly ruleId?: string;
    readonly category?: string;
    /** Contributing detection paths, without duplicates. */
    readonly methodIds: readonly DetectionMethodId[];
    readonly confidence: ConfidenceLevel;
    readonly disposition: DetectionDisposition;
    readonly sourceSpans: readonly SourceSpan[];
    readonly evidence: readonly DetectionEvidence[];
    /** Present when evasion scoring examined this match. */
    readonly evasion?: EvasionAssessment;
    /** Present for rules with a context requirement. */
    readonly context?: ContextAssessment;
    /** Decoded payload, when available; may contain sensitive text. */
    readonly decodedContent?: string;
    readonly fragmentIds?: readonly string[];
    /** Original fragment-local offsets; use these rather than combined evidence offsets for edits. */
    readonly fragmentSpans?: readonly {
        readonly fragmentId: string;
        readonly sourceSpans: readonly SourceSpan[];
    }[];
}

/** Reported findings; null is returned when none are found. */
export interface SwearproofResult {
    readonly disposition: DetectionDisposition;
    /** Distinct configured terms represented by the findings. */
    readonly words: readonly string[];
    readonly matches: readonly SwearproofMatch[];
}

export interface SwearproofFragmentResult extends SwearproofResult {
    readonly fragments: readonly TextFragment[];
    /** Separator used to join fragments for combined evidence offsets. */
    readonly separator: string;
}

export type RuleBoundary =
    'whole-input' | 'word' | 'prefix' | 'suffix' | 'contains';
/** Structured keyword or literal rule with its own identity and exceptions. */
export interface SwearproofRule {
    /** Unique nonempty caller-supplied identifier. */
    readonly id: string;
    readonly term: string;
    readonly mode: 'keyword' | 'literal';
    /** Defaults to word. */
    readonly boundary?: RuleBoundary;
    /** Literal rules only; defaults to false. */
    readonly caseSensitive?: boolean;
    readonly category?: string;
    /** Defaults to enforce; review always reports informational findings. */
    readonly action?: 'enforce' | 'review';
    /** Additional exceptions scoped to this rule, using its matching mode. */
    readonly allowedWords?: readonly string[];
    /** Keyword rules only; overrides the detector's numericMatches. */
    readonly numericMatches?: NumericMatchPolicy;
    /** Keyword rules only; overrides the evasion threshold. */
    readonly threshold?: number;
    /** Keyword rules only; any uncertain lookalike match is actionable. */
    readonly strict?: boolean;
    /** Keyword rules only; also match the s, es and ed forms of the term. */
    readonly inflections?: boolean;
    readonly context?: ContextRule;
}

/** Optional keyword-detection techniques; all default to true. Baseline Unicode normalization remains active. */
export interface DetectionOptions {
    /** Explicit, supplementary, observed visual and UTS #39 matching. Default true. */
    readonly confusables?: boolean;
    /** Direct ASCII digit/symbol aliases. Default true. */
    readonly leetspeak?: boolean;
    /** Skip inserted separators. Default true. */
    readonly separators?: boolean;
    /** Allow extra repeated characters. Default true. */
    readonly repetitions?: boolean;
    /** Inspect rotated representations. Default true. */
    readonly orientation?: boolean;
    /** Inspect bidi visual-order representations (informational). Default true. */
    readonly bidirectional?: boolean;
}

/** Minimal, explicitly whitelisted metadata; IDs and categories are caller supplied. */
export interface SwearproofSummaryMatch {
    readonly ruleId?: string;
    readonly category?: string;
    /** Contributing detection paths, without duplicates. */
    readonly methodIds: readonly DetectionMethodId[];
    readonly confidence: ConfidenceLevel;
    readonly disposition: DetectionDisposition;
    readonly evasion?: EvasionAssessment;
    readonly context?: ContextAssessment;
    readonly sourceSpans: readonly SourceSpan[];
    readonly fragmentIds?: readonly string[];
    readonly fragmentSpans?: SwearproofMatch['fragmentSpans'];
}
export interface SwearproofSummary {
    readonly disposition: DetectionDisposition;
    readonly matches: readonly SwearproofSummaryMatch[];
}
export interface SwearproofFragmentSummary extends SwearproofSummary {
    readonly separator: string;
}
export interface FragmentOptions {
    /** Include cross-fragment review-only findings. Defaults to false. */
    readonly includeInformational?: boolean;
    /** Restrict the join strategy. Defaults to trying direct then space. */
    readonly join?: 'direct' | 'space' | 'auto';
}

/** Upper bounds for cumulative scan work (including preliminary and nested matches). */
export interface ScanBudgetOptions {
    /** Generated matches before deduplication; defaults to SWEARPROOF_LIMITS.scanMatches. */
    readonly maximumMatches?: number;
    /** Evidence records and span references; defaults to scanEvidenceUnits. */
    readonly maximumEvidence?: number;
    /** Collected matching ranges; defaults to scanCandidates. */
    readonly maximumCandidates?: number;
}
/** Constructor options. Empty configuration reports no matches. */
export interface SwearproofOptions {
    /** Defaults to review. */
    readonly numericMatches?: NumericMatchPolicy;
    /** Review-only matching of *, # and @ used as hidden letters. Disabled by default. */
    readonly masking?: boolean;
    /** Also match the s, es and ed forms of blockedWords. Disabled by default. */
    readonly inflections?: boolean;
    /** Escalation of uncertain lookalike matches. Enabled by default. */
    readonly evasion?: EvasionOptions;
    readonly budget?: ScanBudgetOptions;
    readonly detection?: DetectionOptions;
    /** When false, never retain input-derived entries in instance caches. */
    readonly privacy?: { readonly retainInput?: boolean };
    /** Structured rules; defaults to an empty list. */
    readonly rules?: readonly SwearproofRule[];
    /** Keyword terms with edge wildcards; defaults to an empty list. */
    readonly blockedWords?: readonly string[];
    /** Case-insensitive literal substrings, not regular expressions. Default empty. */
    readonly rawBlockedPatterns?: readonly string[];
    /** Exceptions covering keyword matches. Default empty. */
    readonly allowedWords?: readonly string[];
    /** Opt-in style-bit payload scanning. Disabled by default. */
    readonly steganography?: {
        readonly enabled?: boolean;
        /** Defaults to log (informational only; does not log text). */
        readonly action?: 'log' | 'enforce';
    };
    /** Instance-local input-derived cache settings. Enabled by default. */
    readonly cache?: {
        readonly enabled?: boolean;
        /** Integer 1–1024; defaults to 128, with per-cache effective caps. */
        readonly maximumEntries?: number;
    };
}

/** One configuration validation problem, with stable category and property path. */
export interface ConfigurationIssue {
    readonly path: string;
    readonly code: 'type' | 'range' | 'unknown-key' | 'empty-pattern';
    readonly message: string;
}

/** Select which reported matches to include in original-text edit ranges. */
export interface RangeOptions {
    /** Include review-only findings; defaults to false. */
    readonly includeInformational?: boolean;
    /** Include encoded-only source carrier ranges; defaults to true. */
    readonly includeEncoded?: boolean;
}
export interface CensorOptions extends RangeOptions {
    /** Literal replacement per merged range. Omit to mask each grapheme with '*'. */
    readonly replacement?: string;
}
export interface MatchRange extends SourceSpan {
    /** Indices into the supplied analysis result's matches. */
    readonly matchIndices: readonly number[];
}

/** A bounded scan may omit candidates; diagnostics never contain input text. */
export type ScanLimitation =
    | 'orientation-token-limit'
    | 'orientation-candidate-limit'
    | 'bidirectional-length-limit'
    | 'bidirectional-supplementary'
    | 'decoder-input-limit'
    | 'decoder-payload-limit'
    | 'normalized-keyword-length-limit'
    | 'keyword-repetition-limit'
    | 'match-budget'
    | 'evidence-budget'
    | 'candidate-budget';

export interface DetailedScanResult {
    readonly result: SwearproofResult | null;
    /** A resource budget aborted the scan; no partial result is returned. */
    readonly aborted: boolean;
    /** True if none of the reported resource or capability limitations were encountered. */
    readonly complete: boolean;
    readonly limitations: readonly ScanLimitation[];
    /** Intentional technique exclusions, not incomplete scans. */
    readonly disabledTechniques: readonly (
        keyof DetectionOptions | 'steganography'
    )[];
}

export interface DetailedFragmentScanResult extends Omit<
    DetailedScanResult,
    'result'
> {
    readonly result: SwearproofFragmentResult | null;
    readonly attemptedJoins: readonly {
        readonly separator: '' | ' ';
        readonly limitations: readonly ScanLimitation[];
    }[];
    /** Paths intentionally not supported across fragments. */
    readonly excludedPaths: readonly (
        'legacy-raw' | 'observed-visual' | 'bidi-visual' | 'glyphcrypt'
    )[];
}
