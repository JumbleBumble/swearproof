import type {
    DetectionOptions,
    ScanLimitation,
    DetailedScanResult,
    DetailedFragmentScanResult,
    ScanBudgetOptions,
    FragmentOptions,
    SwearproofSummary,
    SwearproofFragmentSummary,
    SwearproofRule,
    RuleBoundary,
    CensorOptions,
    MatchRange,
    RangeOptions,
    ConfigurationIssue,
    ConfidenceLevel,
    DetectionDisposition,
    DetectionEvidence,
    DetectionMethodId,
    SourceSpan,
    SwearproofFragmentResult,
    SwearproofMatch,
    SwearproofOptions,
    SwearproofResult,
    TextFragment,
} from './types.js';
import { applyContext } from './policy/context.js';
import { applyMatchPolicy, type MatchPolicy } from './policy/apply.js';
import {
    DEFAULT_EVASION_THRESHOLD,
    DEFAULT_EVASION_WEIGHTS,
} from './policy/signals.js';
import { ScanBudget, ScanBudgetExceeded } from './scan-budget.js';
import { SwearproofTypeError, SwearproofRangeError } from './errors.js';
import { getMatchRanges, censorResult } from './ranges.js';
import { SWEARPROOF_LIMITS } from './limits.js';
import { confusablesMap } from 'confusables';
import { evaluateMappingConfidence } from './confusables/confidence.js';
import {
    contextualMatches,
    type ContextualMatch,
} from './confusables/contextual-aliases.js';
import { enclosedLetter } from './confusables/enclosed-letters.js';
import {
    enclosedDigit,
    regionalIndicator,
    reviewedAlias,
} from './confusables/reviewed-aliases.js';
import { EXPLICIT_CONFUSABLES } from './confusables/explicit.js';
import { createObservedVisualRepresentation } from './confusables/observed-visual.js';
import { decodeGlyphCrypt } from './decoders/glyphcrypt.js';
import {
    type MappingEvidence,
    sourceSpansForRange,
    type TransformedText,
} from './normalization/source-tracking.js';
import { SUPPLEMENTARY_VISUAL_CONFUSABLES } from './supplementary-confusables.js';
import { StartIndex, type StartRules } from './matching/start-index.js';
import { ScanMemo } from './scan-memo.js';
import { createBidirectionalRepresentation } from './transformations/bidirectional.js';
import {
    createOrientationRepresentations,
    summarizeOrientationMatchEvidence,
} from './transformations/orientation.js';
import { findMaskedWords } from './matching/masked.js';
import { hasUts39Mapping, toUts39SkeletonWithOwners } from './uts39.js';

const MAX_INPUT_CODE_UNITS = SWEARPROOF_LIMITS.inputCodeUnits;
const MAX_FRAGMENT_COUNT = SWEARPROOF_LIMITS.fragmentCount;
const MAX_FRAGMENT_CODE_UNITS = SWEARPROOF_LIMITS.fragmentCodeUnits;
const MAX_FRAGMENT_TOTAL_CODE_UNITS = SWEARPROOF_LIMITS.fragmentTotalCodeUnits;
const MAX_CONFIG_ENTRY_COUNT = SWEARPROOF_LIMITS.entriesPerList;
const MAX_CONFIG_TOTAL_CODE_UNITS = SWEARPROOF_LIMITS.listCodeUnits;
const MAX_MATCH_REPETITIONS = SWEARPROOF_LIMITS.keywordExtraRepetitions;
const MAX_CACHE_WEIGHT_ESTIMATE = 8 * 1024 * 1024;
const MARKS = /\p{M}+/gu;
const NON_ASCII = /\P{ASCII}/u;
const DEFAULT_IGNORABLES = /[\p{Default_Ignorable_Code_Point}\p{Cf}]/gu;
const SPACED_LETTERS = /^\S(?:\s+\S)+$/u;
const BIDI_ONLY_CONFIDENCE: ConfidenceLevel = 'ambiguous';

interface CompiledWord {
    readonly word: string;
    readonly patterns: readonly (KeywordPattern | RegExp)[];
    readonly raw: boolean;
}

interface KeywordUnit {
    readonly character: string;
    readonly minimum: number;
}

interface KeywordPattern {
    readonly units: readonly KeywordUnit[];
    readonly prefixWildcard: boolean;
    readonly suffixWildcard: boolean;
    readonly contextualBody?: string;
    readonly inflected?: readonly KeywordPattern[];
    readonly exactEnd?: boolean;
}

interface TrackedText {
    readonly value: string;
    readonly sourceSpansByCodeUnit: readonly (readonly SourceSpan[])[];
    readonly sourceIdsByCodeUnit: readonly string[];
}

interface InternalOptions {
    readonly budget: ScanBudget;
    readonly memo: ScanMemo;
    readonly report?: (reason: ScanLimitation) => void;
    readonly transforms: boolean;
    readonly raw: boolean;
    readonly contextual?: boolean;
}

interface FragmentRange {
    readonly id: string;
    readonly start: number;
    readonly end: number;
}

const supplementaryEvidence = buildSupplementaryEvidence();
const characterAliases = buildCharacterAliases();
const leetAliases = new Map<string, string>(
    Object.entries({
        a: '4@',
        b: '8',
        e: '3',
        g: '69',
        i: '1!|',
        l: '1!|',
        o: '0',
        s: '5$',
        t: '7+',
        z: '2',
    }),
);
const defaultDetection = Object.freeze({
    confusables: true,
    leetspeak: true,
    separators: true,
    repetitions: true,
    orientation: true,
    bidirectional: true,
});
type DetectionPolicy = { -readonly [K in keyof DetectionOptions]-?: boolean };

/** Configurable, synchronous text detector. Reuse one instance for a given policy. */
export class Swearproof {
    private readonly budgetOptions: ScanBudgetOptions;
    private readonly detection: DetectionPolicy;
    private words: readonly CompiledWord[];
    private structuredKeyword?: ReturnType<typeof parseWildcard>;
    private structuredBoundary?: RuleBoundary;
    private readonly structuredRules: readonly {
        rule: SwearproofRule;
        detector?: Swearproof;
        pattern?: RegExp;
        exceptions?: readonly RegExp[];
    }[];
    private readonly allowedWords: readonly KeywordPattern[];
    private readonly maskableWords: readonly string[];
    private readonly steganographyEnabled: boolean;
    private readonly steganographyAction: 'log' | 'enforce';
    private readonly cacheEnabled: boolean;
    private readonly cacheMaximumEntries: number;
    private readonly trackedTextCache = new Map<string, TrackedText>();
    private readonly utsSkeletonCache = new Map<
        string,
        { value: string; ownersByCodeUnit: string[][] }
    >();
    /** Per searched text: the patterns that matched, with their ranges. */
    private readonly keywordMatchesCache = new Map<
        string,
        ReadonlyMap<KeywordPattern, readonly SourceSpan[]>
    >();
    private readonly cacheWeights = new Map<object, Map<unknown, number>>();
    private retainedCacheWeight = 0;

    private readonly matchPolicy: MatchPolicy;

    /** Compile a validated policy. Throws typed errors for invalid configuration. */
    public constructor(options: SwearproofOptions = {}) {
        const [issue] = Swearproof.validateOptions(options);
        if (issue) {
            const ErrorType =
                issue.code === 'range'
                    ? SwearproofRangeError
                    : SwearproofTypeError;
            throw new ErrorType(
                'invalid-configuration',
                `${issue.path}: ${issue.message}`,
                issue.path,
            );
        }
        this.budgetOptions = { ...options.budget };
        this.matchPolicy = {
            numericMatches: options.numericMatches ?? 'review',
            scoring: options.evasion?.enabled !== false,
            threshold: options.evasion?.threshold ?? DEFAULT_EVASION_THRESHOLD,
            strict: false,
            review: false,
            weights: {
                ...DEFAULT_EVASION_WEIGHTS,
                ...options.evasion?.weights,
            },
        };
        this.detection = { ...defaultDetection };
        for (const key of Object.keys(
            defaultDetection,
        ) as (keyof DetectionOptions)[]) {
            this.detection[key] = options.detection?.[key] ?? true;
        }
        const blockedWords = validateStringList(
            options.blockedWords,
            'blockedWords',
        ).filter((word) => parseWildcard(word).body.trim().length > 0);
        const rawPatterns = validateStringList(
            options.rawBlockedPatterns,
            'rawBlockedPatterns',
        );
        const allowedWords = validateStringList(
            options.allowedWords,
            'allowedWords',
        );
        this.words = [
            ...blockedWords
                .filter((word) => parseWildcard(word).body.trim().length > 0)
                .map((word) => ({
                    word,
                    patterns: compileWord(
                        word,
                        undefined,
                        this.detection.separators,
                        options.inflections,
                    ),
                    raw: false,
                })),
            ...rawPatterns.map((word) => ({
                word,
                patterns: [new RegExp(escapeRegex(word), 'giu')],
                raw: true,
            })),
        ];
        this.allowedWords = allowedWords.flatMap((word) =>
            compileWord(word, undefined, this.detection.separators),
        );
        this.maskableWords = options.masking
            ? blockedWords.filter((word) => /^\p{L}+$/u.test(word))
            : [];
        this.steganographyEnabled = options.steganography?.enabled === true;
        const action = options.steganography?.action;
        if (action !== undefined && action !== 'log' && action !== 'enforce') {
            throw new RangeError(
                'steganography.action must be "log" or "enforce"',
            );
        }
        this.steganographyAction = action ?? 'log';
        this.cacheEnabled =
            options.cache?.enabled !== false &&
            options.privacy?.retainInput !== false;
        const cacheMaximumEntries = options.cache?.maximumEntries ?? 128;
        if (
            !Number.isInteger(cacheMaximumEntries) ||
            cacheMaximumEntries < 1 ||
            cacheMaximumEntries > SWEARPROOF_LIMITS.cacheEntries
        ) {
            throw new RangeError(
                'cache.maximumEntries must be an integer between 1 and 1024',
            );
        }
        this.cacheMaximumEntries = cacheMaximumEntries;
        this.structuredRules = (options.rules ?? []).map((rule) => {
            const snapshot = {
                ...rule,
                allowedWords: [...(rule.allowedWords ?? [])],
                context: rule.context && {
                    ...rule.context,
                    cues: {
                        directed: [...(rule.context.cues?.directed ?? [])],
                        notDirected: [
                            ...(rule.context.cues?.notDirected ?? []),
                        ],
                    },
                },
            };
            if (rule.mode === 'literal') {
                const flags = rule.caseSensitive ? 'gu' : 'giu';
                return {
                    rule: snapshot,
                    pattern: new RegExp(escapeRegex(rule.term), flags),
                    exceptions: snapshot.allowedWords.map(
                        (term) => new RegExp(escapeRegex(term), flags),
                    ),
                };
            }
            const boundary = rule.boundary ?? 'word';
            const spec = {
                body: rule.term,
                prefixWildcard:
                    boundary === 'suffix' || boundary === 'contains',
                suffixWildcard:
                    boundary === 'prefix' || boundary === 'contains',
            };
            const detector = new Swearproof({
                allowedWords: [...allowedWords, ...snapshot.allowedWords],
                steganography: options.steganography,
                detection: this.detection,
                cache: { enabled: false },
            });
            detector.structuredKeyword = spec;
            detector.structuredBoundary = boundary;
            detector.words = [
                {
                    word: rule.term,
                    patterns: compileWord(
                        rule.term,
                        spec,
                        this.detection.separators,
                        rule.inflections,
                    ),
                    raw: false,
                },
            ];
            return { rule: snapshot, detector };
        });
    }

    /** Validate configuration without compiling or scanning. */
    public static validateOptions(
        value: unknown,
    ): readonly ConfigurationIssue[] {
        return validateOptions(value);
    }

    /** Report configured-term occurrences, or null. Throws if a scan budget aborts. */
    public analyze(text: string): SwearproofResult | null {
        return this.scan(text, new ScanBudget(this.budgetOptions));
    }

    /** Report findings and observed limitations; budget aborts return no partial result. Invalid input still throws. */
    public analyzeDetailed(text: string): DetailedScanResult {
        const limitations = new Set<ScanLimitation>();
        let result: SwearproofResult | null = null;
        let aborted = false;
        try {
            result = this.scan(
                text,
                new ScanBudget(this.budgetOptions),
                (reason) => limitations.add(reason),
            );
        } catch (error) {
            if (!(error instanceof ScanBudgetExceeded)) throw error;
            limitations.add(error.limitation);
            aborted = true;
        }
        return {
            result,
            aborted,
            complete: limitations.size === 0,
            limitations: [...limitations],
            disabledTechniques: this.disabledTechniques(),
        };
    }

    private disabledTechniques(): (keyof DetectionOptions | 'steganography')[] {
        const disabled = (
            Object.keys(defaultDetection) as (keyof DetectionOptions)[]
        ).filter((key) => !this.detection[key]) as (
            keyof DetectionOptions | 'steganography'
        )[];
        if (!this.steganographyEnabled) disabled.push('steganography');
        return disabled;
    }

    private scan(
        text: string,
        budget: ScanBudget,
        report?: (reason: ScanLimitation) => void,
    ): SwearproofResult | null {
        const found = this.collect(text, budget, new ScanMemo(), report);
        if (!found) return null;
        const matches = this.applyPolicy(text, found.matches);
        return matches.length ? buildResult(matches) : null;
    }

    /** Matching only, before numeric handling and evasion scoring. */
    private collect(
        text: string,
        budget: ScanBudget,
        memo: ScanMemo,
        report?: (reason: ScanLimitation) => void,
    ): SwearproofResult | null {
        validateText(text, MAX_INPUT_CODE_UNITS, 'text');
        const legacy = this.analyzeInternal(text, {
            transforms: true,
            raw: true,
            budget,
            memo,
            report,
        });
        if (!this.structuredRules.length) return legacy;
        const structured = this.analyzeStructured(
            text,
            budget,
            memo,
            false,
            report,
        );
        const matches = this.sortMatches(
            deduplicateMatches([...(legacy?.matches ?? []), ...structured]),
        );
        return matches.length ? buildResult(matches) : null;
    }

    private applyPolicy(
        text: string,
        matches: readonly SwearproofMatch[],
    ): SwearproofMatch[] {
        const rules = new Map(
            this.structuredRules.map(({ rule }) => [rule.id, rule]),
        );
        const scored = applyMatchPolicy(text, matches, (match) => {
            const rule =
                match.ruleId === undefined
                    ? undefined
                    : rules.get(match.ruleId);
            if (!rule) return this.matchPolicy;
            return {
                ...this.matchPolicy,
                numericMatches:
                    rule.numericMatches ?? this.matchPolicy.numericMatches,
                threshold: rule.threshold ?? this.matchPolicy.threshold,
                strict: rule.strict === true,
                review: rule.action === 'review',
            };
        });
        /* Context runs last so evasion scoring cannot raise its verdict. */
        return deduplicateMatches(
            scored.flatMap((match) => {
                const context =
                    match.ruleId === undefined
                        ? undefined
                        : rules.get(match.ruleId)?.context;
                if (!context) return [match];
                return applyContext(text, match, context) ?? [];
            }),
        );
    }

    /* A cue from another fragment counts as spanning fragments. */
    private directedByOtherFragment(
        match: SwearproofMatch,
        fragments: readonly TextFragment[],
        spans: ReturnType<typeof mapMatchToFragments>,
    ): boolean {
        if (match.context?.verdict !== 'directed' || spans.length !== 1)
            return false;
        const context = this.structuredRules.find(
            ({ rule }) => rule.id === match.ruleId,
        )!.rule.context!;
        const { fragmentId, sourceSpans } = spans[0];
        const alone = applyContext(
            fragments.find(({ id }) => id === fragmentId)!.text,
            { ...match, sourceSpans },
            context,
        );
        return alone?.context?.verdict !== 'directed';
    }

    /** Return metadata without configured terms, glyph evidence or decoded payloads. */
    public analyzeSummary(text: string): SwearproofSummary | null {
        const result = this.analyze(text);
        return result && summarizeResult(result);
    }

    /** Scan ordered fragments and return minimal metadata without input text or evidence. */
    public analyzeFragmentsSummary(
        fragments: readonly TextFragment[],
        options?: FragmentOptions,
    ): SwearproofFragmentSummary | null {
        const result = this.analyzeFragments(fragments, options);
        return (
            result && {
                ...summarizeResult(result),
                separator: result.separator,
            }
        );
    }

    /** True only for an actionable finding. Budget exhaustion throws, not false. */
    public hasMatch(text: string): boolean {
        return this.analyze(text)?.disposition === 'actionable';
    }

    /** Return original text with selected match ranges replaced. */
    public censor(text: string, options?: CensorOptions): string {
        return censorResult(text, this.analyze(text), options);
    }

    /** Sorted nonoverlapping ranges for highlighting or editing original text. */
    public getRanges(text: string, options?: RangeOptions): MatchRange[] {
        return getMatchRanges(text, this.analyze(text), options);
    }

    private analyzeStructured(
        text: string,
        budget: ScanBudget,
        memo: ScanMemo,
        fragments = false,
        report?: (reason: ScanLimitation) => void,
    ): SwearproofMatch[] {
        const results: SwearproofMatch[] = [];
        for (const { rule, detector, pattern, exceptions } of this
            .structuredRules) {
            let matches: readonly SwearproofMatch[];
            if (detector) {
                matches = fragments
                    ? [
                          ...(detector.analyzeInternal(text, {
                              transforms: false,
                              raw: false,
                              report,
                              budget,
                              memo,
                          })?.matches ?? []),
                          ...detector.analyzeOrientation(
                              text,
                              budget,
                              memo,
                              report,
                          ),
                      ]
                    : (detector.collect(text, budget, memo, report)?.matches ??
                      []);
            } else {
                const allowed = literalAllowanceEnds(
                    text,
                    exceptions ?? [],
                    budget,
                );
                const hits = findOverlappingLiteralMatches(text, pattern!);
                budget.candidate(hits.length);
                matches = hits
                    .filter(
                        (hit) =>
                            !allowed ||
                            allowed[hit.index] < hit.index + hit[0].length,
                    )
                    .map((hit) =>
                        createMatch(
                            budget,
                            rule.term,
                            'raw-literal',
                            'high',
                            'actionable',
                            [
                                {
                                    start: hit.index,
                                    end: hit.index + hit[0].length,
                                },
                            ],
                            text,
                        ),
                    );
            }
            for (const match of matches) {
                const spans = match.sourceSpans;
                const start = spans[0]?.start ?? 0;
                const end = spans.at(-1)?.end ?? 0;
                if (
                    (!detector || rule.boundary === 'whole-input') &&
                    !matchesBoundary(
                        text,
                        start,
                        end,
                        rule.boundary ?? 'word',
                        !!detector,
                    )
                )
                    continue;
                const disposition =
                    rule.action === 'review'
                        ? 'informational'
                        : match.disposition;
                results.push({
                    ...match,
                    word: rule.term,
                    ruleId: rule.id,
                    ...(rule.category !== undefined
                        ? { category: rule.category }
                        : {}),
                    disposition,
                    evidence: match.evidence.map((e) => ({
                        ...e,
                        disposition:
                            disposition === 'informational'
                                ? 'informational'
                                : e.disposition,
                    })),
                });
            }
        }
        return results;
    }

    /** Remove retained input-derived entries from instance caches. */
    public clearCache(): void {
        this.trackedTextCache.clear();
        this.utsSkeletonCache.clear();
        this.keywordMatchesCache.clear();
        this.cacheWeights.clear();
        this.retainedCacheWeight = 0;
    }

    private setBoundedCache<TKey, TValue>(
        cache: Map<TKey, TValue>,
        key: TKey,
        value: TValue,
        maximumSize: number,
    ): void {
        if (cache.has(key)) {
            return;
        }
        const weight = estimateCacheValueWeight(key, value);
        if (weight > MAX_CACHE_WEIGHT_ESTIMATE) {
            return;
        }

        cache.set(key, value);
        let weights = this.cacheWeights.get(cache);
        if (!weights) {
            weights = new Map<unknown, number>();
            this.cacheWeights.set(cache, weights);
        }
        weights.set(key, weight);
        this.retainedCacheWeight += weight;

        while (
            cache.size > maximumSize ||
            this.retainedCacheWeight > MAX_CACHE_WEIGHT_ESTIMATE
        ) {
            const oldest = cache.keys().next().value as TKey | undefined;
            if (oldest === undefined) break;
            const oldestWeight = weights.get(oldest) ?? 0;
            cache.delete(oldest);
            weights.delete(oldest);
            this.retainedCacheWeight = Math.max(
                0,
                this.retainedCacheWeight - oldestWeight,
            );
        }
    }

    /** Report supported findings spanning at least two caller-owned text fragments. */
    public analyzeFragments(
        fragments: readonly TextFragment[],
        options: FragmentOptions = {},
    ): SwearproofFragmentResult | null {
        return this.scanFragments(
            fragments,
            options,
            new ScanBudget(this.budgetOptions),
        );
    }

    /** Fragment findings with per-join diagnostics and explicit budget-abort status. */
    public analyzeFragmentsDetailed(
        fragments: readonly TextFragment[],
        options: FragmentOptions = {},
    ): DetailedFragmentScanResult {
        const limitations = new Set<ScanLimitation>();
        const attemptedJoins: {
            separator: '' | ' ';
            limitations: ScanLimitation[];
        }[] = [];
        let result: SwearproofFragmentResult | null = null;
        let aborted = false;
        const beginJoin = (separator: '' | ' ') => {
            attemptedJoins.push({ separator, limitations: [] });
            return (reason: ScanLimitation) => {
                limitations.add(reason);
                const current = attemptedJoins.at(-1)!;
                if (!current.limitations.includes(reason))
                    current.limitations.push(reason);
            };
        };
        try {
            result = this.scanFragments(
                fragments,
                options,
                new ScanBudget(this.budgetOptions),
                beginJoin,
            );
        } catch (error) {
            if (!(error instanceof ScanBudgetExceeded)) throw error;
            limitations.add(error.limitation);
            const current = attemptedJoins.at(-1);
            if (current && !current.limitations.includes(error.limitation))
                current.limitations.push(error.limitation);
            aborted = true;
        }
        return {
            result,
            aborted,
            complete: limitations.size === 0,
            limitations: [...limitations],
            disabledTechniques: this.disabledTechniques(),
            attemptedJoins,
            excludedPaths: [
                'legacy-raw',
                'observed-visual',
                'bidi-visual',
                'glyphcrypt',
            ],
        };
    }

    private scanFragments(
        fragments: readonly TextFragment[],
        options: FragmentOptions,
        budget: ScanBudget,
        beginJoin?: (separator: '' | ' ') => (reason: ScanLimitation) => void,
    ): SwearproofFragmentResult | null {
        if (
            !options ||
            typeof options !== 'object' ||
            Array.isArray(options) ||
            Object.keys(options).some(
                (key) => !['join', 'includeInformational'].includes(key),
            ) ||
            (options.join !== undefined &&
                !['direct', 'space', 'auto'].includes(options.join)) ||
            (options.includeInformational !== undefined &&
                typeof options.includeInformational !== 'boolean')
        ) {
            throw new SwearproofTypeError(
                'invalid-fragment-options',
                'invalid fragment options',
                'options',
            );
        }
        if (
            !Array.isArray(fragments) ||
            fragments.length < 2 ||
            fragments.length > MAX_FRAGMENT_COUNT
        ) {
            throw new SwearproofRangeError(
                'fragment-count',
                `fragments must contain between 2 and ${MAX_FRAGMENT_COUNT} items`,
            );
        }
        const ids = new Set<string>();
        let totalLength = 0;
        for (const fragment of fragments) {
            if (
                !fragment ||
                typeof fragment.id !== 'string' ||
                fragment.id.length === 0 ||
                typeof fragment.text !== 'string'
            ) {
                throw new SwearproofTypeError(
                    'invalid-input',
                    'each fragment must have a non-empty id and string text',
                );
            }
            if (ids.has(fragment.id)) {
                throw new SwearproofRangeError(
                    'duplicate-fragment-id',
                    'fragment ids must be unique',
                );
            }
            ids.add(fragment.id);
            validateText(
                fragment.text,
                MAX_FRAGMENT_CODE_UNITS,
                'fragment text',
            );
            totalLength += fragment.text.length;
        }
        if (totalLength > MAX_FRAGMENT_TOTAL_CODE_UNITS) {
            throw new SwearproofRangeError(
                'fragment-total-limit',
                `combined fragment text must not exceed ${MAX_FRAGMENT_TOTAL_CODE_UNITS} UTF-16 code units`,
            );
        }

        const memo = new ScanMemo();
        for (const separator of options.join === 'direct'
            ? ['']
            : options.join === 'space'
              ? [' ']
              : ['', ' ']) {
            const report = beginJoin?.(separator as '' | ' ');
            const ranges: FragmentRange[] = [];
            let combined = '';
            for (const [index, fragment] of fragments.entries()) {
                if (index > 0) {
                    combined += separator;
                }
                const start = combined.length;
                combined += fragment.text;
                ranges.push({ id: fragment.id, start, end: combined.length });
            }
            const result = this.analyzeInternal(combined, {
                transforms: false,
                raw: false,
                report,
                budget,
                memo,
            });
            const candidateMatches = [
                ...(result?.matches ?? []),
                ...this.analyzeOrientation(combined, budget, memo, report),
                ...this.analyzeStructured(combined, budget, memo, true, report),
            ];
            const matches = this.sortMatches(
                this.applyPolicy(
                    combined,
                    deduplicateMatches(candidateMatches),
                ),
            ).flatMap((match) => {
                const fragmentMatches = mapMatchToFragments(match, ranges);
                const contributingIds = [
                    ...new Set(fragmentMatches.map((item) => item.fragmentId)),
                ];
                if (
                    (contributingIds.length < 2 &&
                        !this.directedByOtherFragment(
                            match,
                            fragments,
                            fragmentMatches,
                        )) ||
                    (match.disposition !== 'actionable' &&
                        !options.includeInformational)
                ) {
                    return [];
                }
                return [
                    {
                        ...match,
                        sourceSpans: fragmentMatches.flatMap(
                            (item) => item.sourceSpans,
                        ),
                        evidence: match.evidence.map((entry) => ({
                            ...entry,
                            coordinateSpace: 'combined' as const,
                        })),
                        fragmentIds: contributingIds,
                        fragmentSpans: fragmentMatches,
                    },
                ];
            });
            if (matches.length) {
                return buildResult(
                    matches,
                    fragments.map(({ id, text }) => ({ id, text })),
                    separator,
                );
            }
        }
        return null;
    }

    private getTrackedText(text: string): TrackedText {
        if (this.cacheEnabled) {
            const cached = this.trackedTextCache.get(text);
            if (cached) {
                return cloneTrackedText(cached);
            }
        }
        const tracked = normalizeTracked(text);
        if (this.cacheEnabled) {
            this.setBoundedCache(
                this.trackedTextCache,
                text,
                tracked,
                Math.min(64, this.cacheMaximumEntries),
            );
        }
        return tracked;
    }

    private getUts39Skeleton(
        text: string,
        owners: readonly string[],
    ): { value: string; ownersByCodeUnit: string[][] } {
        const key = `${text}\0${owners.join(',')}`;
        if (this.cacheEnabled) {
            const cached = this.utsSkeletonCache.get(key);
            if (cached) {
                return {
                    value: cached.value,
                    ownersByCodeUnit: cached.ownersByCodeUnit.map((owners) => [
                        ...owners,
                    ]),
                };
            }
        }
        const skeleton = toUts39SkeletonWithOwners(text, [...owners]);
        if (this.cacheEnabled) {
            this.setBoundedCache(
                this.utsSkeletonCache,
                key,
                skeleton,
                Math.min(64, this.cacheMaximumEntries),
            );
        }
        return skeleton;
    }

    /**
     * Matcher for the block list over one text. A scan without diagnostics
     * reuses, and then retains, the results for that text as a single entry.
     */
    private keywordMatcher(
        text: string,
        budget: ScanBudget,
        memo: ScanMemo,
        report?: (reason: ScanLimitation) => void,
    ) {
        const retain = this.cacheEnabled && !report;
        const known = retain ? this.keywordMatchesCache.get(text) : undefined;
        const found = new Map<KeywordPattern, readonly SourceSpan[]>();
        return {
            find: (pattern: KeywordPattern): readonly SourceSpan[] => {
                const matches = known
                    ? (known.get(pattern) ?? [])
                    : findKeywordMatches(
                          text,
                          pattern,
                          this.detection,
                          memo,
                          report,
                      );
                if (matches.length) found.set(pattern, matches);
                budget.candidate(matches.length);
                return matches;
            },
            /** Call only after every pattern has been searched. */
            store: () => {
                if (retain && !known)
                    this.setBoundedCache(
                        this.keywordMatchesCache,
                        text,
                        found,
                        Math.min(128, this.cacheMaximumEntries),
                    );
            },
        };
    }

    private analyzeInternal(
        text: string,
        options: InternalOptions,
    ): SwearproofResult | null {
        if (!text) {
            return null;
        }
        const matches: SwearproofMatch[] = [];
        if (options.raw) {
            for (const word of this.words) {
                if (!word.raw) {
                    continue;
                }
                for (const pattern of word.patterns) {
                    if (!(pattern instanceof RegExp)) {
                        continue;
                    }
                    for (const match of findMatches(text, pattern)) {
                        options.budget.candidate(1);
                        matches.push(
                            createMatch(
                                options.budget,
                                word.word,
                                'raw-literal',
                                'high',
                                'actionable',
                                [
                                    {
                                        start: match.index,
                                        end: match.index + match[0].length,
                                    },
                                ],
                                text,
                            ),
                        );
                    }
                }
            }
        }

        const { memo } = options;
        const tracked = memo.get('tracked', text, () =>
            this.getTrackedText(text),
        );
        const contextual =
            this.detection.confusables &&
            options.contextual !== false &&
            tracked.value.length <= MAX_INPUT_CODE_UNITS
                ? memo.get('contextual', tracked.value, () =>
                      contextualMatches(
                          tracked.value,
                          this.detection.leetspeak,
                      ),
                  )
                : new Map<string, ContextualMatch[]>();
        const contextualAllowed: ContextualMatch[] = [];
        for (const pattern of this.allowedWords) {
            if (!pattern.contextualBody) continue;
            const ranges = contextual.get(pattern.contextualBody) ?? [];
            options.budget.candidate(ranges.length);
            contextualAllowed.push(...ranges);
        }
        const allowedRanges = coverageIndex([
            ...findKeywordRanges(
                tracked.value,
                this.allowedWords,
                this.detection,
                options.budget,
                memo,
                options.report,
            ),
            ...contextualAllowed,
        ]);
        const contextualSourceAllowed = coverageIndex(
            contextualAllowed.flatMap((range) => {
                const spans = spansForRange(tracked, range.start, range.end);
                return spans.length === 1 ? spans : [];
            }),
        );
        const keywords = this.keywordMatcher(
            tracked.value,
            options.budget,
            memo,
            options.report,
        );
        for (const word of this.words) {
            if (word.raw) {
                continue;
            }
            for (const pattern of word.patterns) {
                if (pattern instanceof RegExp) {
                    continue;
                }
                const native = keywords.find(pattern);
                const contextualCandidates = pattern.contextualBody
                    ? (contextual.get(pattern.contextualBody) ?? [])
                    : [];
                const nativeKeys = contextualCandidates.length
                    ? new Set(native.map(({ start, end }) => `${start}:${end}`))
                    : undefined;
                const extra = contextualCandidates.filter(
                    ({ start, end }) => !nativeKeys?.has(`${start}:${end}`),
                );
                options.budget.candidate(extra.length);
                const candidates: readonly (SourceSpan &
                    Partial<ContextualMatch>)[] = extra.length
                    ? [...native, ...extra]
                    : native;
                for (const match of candidates) {
                    const start = match.start;
                    const end = match.end;
                    if (rangeCovered(allowedRanges, start, end)) {
                        continue;
                    }
                    const sourceSpans = spansForRange(tracked, start, end);
                    const evidence = evidenceForSpans(
                        text,
                        sourceSpans,
                        word.word,
                        this.structuredKeyword,
                    );
                    const contextualEvidence =
                        match.alias !== undefined &&
                        match.glyphStart !== undefined &&
                        match.glyphEnd !== undefined
                            ? spansForRange(
                                  tracked,
                                  match.glyphStart,
                                  match.glyphEnd,
                              ).map((span): MappingEvidence => ({
                                  kind: 'official-confusable',
                                  source: text.slice(span.start, span.end),
                                  target: match.alias!.target,
                                  confidence: 'high',
                                  provenance: match.alias!.provenance,
                                  occurrence: String(span.start),
                                  sourceSpan: span,
                              }))
                            : [];
                    const allEvidence = contextualEvidence.length
                        ? [
                              ...evidence.filter(
                                  (item) =>
                                      !contextualEvidence.some(
                                          (added) =>
                                              added.target === item.target &&
                                              added.occurrence ===
                                                  item.occurrence,
                                      ),
                              ),
                              ...contextualEvidence,
                          ]
                        : evidence;
                    const confidence = evaluateConfidence(
                        word.word,
                        allEvidence,
                        this.structuredKeyword,
                    );
                    matches.push(
                        createMatch(
                            options.budget,
                            word.word,
                            allEvidence.some(
                                (item) => item.kind === 'supplementary',
                            )
                                ? 'supplementary'
                                : 'unicode-keyword',
                            confidence.confidence,
                            confidence.disposition,
                            sourceSpans,
                            text,
                            allEvidence,
                        ),
                    );
                }
            }
        }

        keywords.store();

        if (this.detection.confusables && hasNonAscii(tracked.value)) {
            const { skeleton, spansById } = memo.get('skeleton', text, () => {
                const owners = tracked.sourceIdsByCodeUnit.map(
                    (owner) => owner || '',
                );
                const spans = new Map<string, readonly SourceSpan[]>();
                for (let i = 0; i < owners.length; i++) {
                    if (!spans.has(owners[i]))
                        spans.set(owners[i], tracked.sourceSpansByCodeUnit[i]);
                }
                return {
                    skeleton: this.getUts39Skeleton(tracked.value, owners),
                    spansById: spans,
                };
            });
            const skeletonAllowed = coverageIndex(
                findKeywordRanges(
                    skeleton.value,
                    this.allowedWords,
                    this.detection,
                    options.budget,
                    memo,
                    options.report,
                ),
            );
            const skeletonKeywords = this.keywordMatcher(
                skeleton.value,
                options.budget,
                memo,
                options.report,
            );
            for (const word of this.words) {
                if (word.raw) {
                    continue;
                }
                for (const pattern of word.patterns) {
                    if (pattern instanceof RegExp) {
                        continue;
                    }
                    for (const match of skeletonKeywords.find(pattern)) {
                        const start = match.start;
                        const end = match.end;
                        if (rangeCovered(skeletonAllowed, start, end)) {
                            continue;
                        }
                        const ids = [
                            ...new Set(
                                skeleton.ownersByCodeUnit
                                    .slice(start, end)
                                    .flat(),
                            ),
                        ];
                        if (!ids.some((id) => id.length > 0)) {
                            continue;
                        }
                        const sourceSpans = mergeSpans(
                            ids.flatMap((id) => spansById.get(id) ?? []),
                        );
                        if (
                            sourceSpans.length &&
                            rangeCovered(
                                contextualSourceAllowed,
                                sourceSpans[0].start,
                                sourceSpans.at(-1)!.end,
                            )
                        )
                            continue;
                        const evidence = evidenceForSpans(
                            text,
                            sourceSpans,
                            word.word,
                            this.structuredKeyword,
                        );
                        if (
                            evidence.length === 0 ||
                            !sourceSpans.some((span) =>
                                [...text.slice(span.start, span.end)].some(
                                    (character) =>
                                        character.codePointAt(0)! > 0x7f,
                                ),
                            )
                        ) {
                            continue;
                        }
                        const confidence = evaluateConfidence(
                            word.word,
                            evidence,
                            this.structuredKeyword,
                        );
                        matches.push(
                            createMatch(
                                options.budget,
                                word.word,
                                'uts39',
                                confidence.confidence,
                                confidence.disposition,
                                sourceSpans,
                                text,
                                evidence,
                            ),
                        );
                    }
                }
            }
            skeletonKeywords.store();
        }

        if (this.structuredBoundary) {
            const boundary = this.structuredBoundary;
            const accepted = matches.filter((m) =>
                matchesBoundary(
                    text,
                    m.sourceSpans[0]?.start ?? 0,
                    m.sourceSpans.at(-1)?.end ?? 0,
                    boundary,
                    true,
                ),
            );
            matches.length = 0;
            for (const m of accepted) matches.push(m);
        }
        if (options.transforms) {
            if (this.maskableWords.length)
                matches.push(
                    ...this.analyzeMasked(
                        text,
                        options.budget,
                        memo,
                        options.report,
                    ),
                );
            if (this.detection.confusables)
                matches.push(
                    ...this.analyzeObservedVisual(
                        text,
                        options.budget,
                        memo,
                        options.report,
                    ),
                );
            matches.push(
                ...this.analyzeOrientation(
                    text,
                    options.budget,
                    memo,
                    options.report,
                ),
            );
            const bidi = this.detection.bidirectional
                ? memo.get(
                      'bidi',
                      text,
                      (report) =>
                          createBidirectionalRepresentation(text, report),
                      options.report,
                  )
                : undefined;
            if (bidi?.transformed) {
                const detections = this.analyzeInternal(
                    bidi.transformed.value,
                    {
                        transforms: false,
                        contextual: false,
                        raw: false,
                        report: options.report,
                        budget: options.budget,
                        memo,
                    },
                );
                for (const detection of detections?.matches ?? []) {
                    const spans = mapTransformedSpans(
                        bidi.transformed,
                        detection.sourceSpans,
                    );
                    matches.push(
                        createMatch(
                            options.budget,
                            detection.word,
                            'bidi-visual',
                            BIDI_ONLY_CONFIDENCE,
                            'informational',
                            spans,
                            text,
                            [],
                            { transformation: bidi.transformed.transformation },
                            detection.evidence.map((entry) => ({
                                ...entry,
                                disposition: 'informational',
                                ...(entry.sourceSpans
                                    ? {
                                          sourceSpans: mapTransformedSpans(
                                              bidi.transformed!,
                                              entry.sourceSpans,
                                          ),
                                      }
                                    : {}),
                            })),
                        ),
                    );
                }
            }
            if (this.steganographyEnabled) {
                for (const decoded of memo.get(
                    'glyphcrypt',
                    text,
                    (report) => decodeGlyphCrypt(text, report),
                    options.report,
                )) {
                    const detection = this.analyzeInternal(decoded.text, {
                        transforms: false,
                        contextual: false,
                        raw: false,
                        report: options.report,
                        budget: options.budget,
                        memo,
                    });
                    for (const nested of detection?.matches ?? []) {
                        const disposition: DetectionDisposition =
                            nested.disposition === 'actionable' &&
                            this.steganographyAction === 'enforce'
                                ? 'actionable'
                                : 'informational';
                        matches.push(
                            createMatch(
                                options.budget,
                                nested.word,
                                'glyphcrypt',
                                nested.confidence,
                                disposition,
                                [decoded.sourceSpan],
                                text,
                                [],
                                {
                                    decodedContent: decoded.text,
                                    transformation: decoded.method,
                                },
                                nested.evidence.map((entry) => ({
                                    ...entry,
                                    disposition,
                                    coordinateSpace: 'decoded',
                                })),
                            ),
                        );
                    }
                }
            }
        }

        const unique = this.sortMatches(deduplicateMatches(matches));
        return unique.length ? buildResult(unique) : null;
    }

    private sortMatches(matches: SwearproofMatch[]): SwearproofMatch[] {
        const order = new Map(
            this.words.map((word, index) => [word.word, index]),
        );
        const ruleOrder = new Map(
            this.structuredRules.map(({ rule }, index) => [rule.id, index]),
        );
        const rank = (m: SwearproofMatch) =>
            m.ruleId === undefined
                ? (order.get(m.word) ?? 0)
                : this.words.length + (ruleOrder.get(m.ruleId) ?? 0);
        return matches.sort(
            (a, b) =>
                (a.sourceSpans[0]?.start ?? 0) -
                    (b.sourceSpans[0]?.start ?? 0) ||
                (b.sourceSpans.at(-1)?.end ?? 0) -
                    (a.sourceSpans.at(-1)?.end ?? 0) ||
                rank(a) - rank(b),
        );
    }

    private analyzeObservedVisual(
        text: string,
        budget: ScanBudget,
        memo: ScanMemo,
        report?: (reason: ScanLimitation) => void,
    ): SwearproofMatch[] {
        const transformed = memo.get('observed', text, () =>
            createObservedVisualRepresentation(text),
        );
        if (!transformed) {
            return [];
        }
        const nested = this.analyzeInternal(transformed.value, {
            transforms: false,
            contextual: false,
            raw: false,
            report,
            budget,
            memo,
        });
        const matches: SwearproofMatch[] = [];
        for (const detection of nested?.matches ?? []) {
            const sourceSpans = mapTransformedSpans(
                transformed,
                detection.sourceSpans,
            );
            const evidence = transformed.units.flatMap((unit) => {
                if (
                    !unit.evidence ||
                    !unit.sourceSpans.some((span) =>
                        sourceSpans.some(
                            (matched) =>
                                span.start < matched.end &&
                                span.end > matched.start,
                        ),
                    )
                ) {
                    return [];
                }
                return [unit.evidence];
            });
            if (evidence.length === 0) {
                continue;
            }
            matches.push(
                createMatch(
                    budget,
                    detection.word,
                    'supplementary',
                    'ambiguous',
                    'informational',
                    sourceSpans,
                    text,
                    evidence,
                    { transformation: transformed.transformation },
                ),
            );
        }
        return matches;
    }

    private analyzeMasked(
        text: string,
        budget: ScanBudget,
        memo: ScanMemo,
        report?: (reason: ScanLimitation) => void,
    ): SwearproofMatch[] {
        const found = findMaskedWords(text, this.maskableWords);
        if (!found.length) return [];
        budget.candidate(found.length);
        const allowed = coverageIndex(
            findKeywordRanges(
                text,
                this.allowedWords,
                this.detection,
                budget,
                memo,
                report,
            ),
        );
        return found
            .filter(({ start, end }) => !rangeCovered(allowed, start, end))
            .map(({ term, start, end }) =>
                createMatch(
                    budget,
                    term,
                    'masked',
                    'ambiguous',
                    'informational',
                    [{ start, end }],
                    text,
                ),
            );
    }

    private analyzeOrientation(
        text: string,
        budget: ScanBudget,
        memo: ScanMemo,
        report?: (reason: ScanLimitation) => void,
    ): SwearproofMatch[] {
        if (!this.detection.orientation) return [];
        const matches: SwearproofMatch[] = [];
        for (const representation of memo.get(
            'orientation',
            text,
            (collect) => createOrientationRepresentations(text, collect),
            report,
        )) {
            const nested = this.analyzeInternal(
                representation.transformed.value,
                {
                    transforms: false,
                    contextual: false,
                    raw: false,
                    report,
                    budget,
                    memo,
                },
            );
            for (const detection of nested?.matches ?? []) {
                const sourceSpans = mapTransformedSpans(
                    representation.transformed,
                    detection.sourceSpans,
                );
                const orientationEvidence = summarizeOrientationMatchEvidence(
                    representation.transformed,
                    sourceSpans,
                );
                const patternLength = countWordCharacters(
                    detection.word,
                    this.structuredKeyword,
                );
                const orientationDisposition =
                    detection.disposition === 'actionable' &&
                    representation.confidence === 'high' &&
                    orientationEvidence.sufficient &&
                    patternLength >= 4
                        ? 'actionable'
                        : 'informational';
                matches.push(
                    createMatch(
                        budget,
                        detection.word,
                        'orientation',
                        orientationDisposition === 'actionable'
                            ? 'high'
                            : 'ambiguous',
                        orientationDisposition,
                        sourceSpans,
                        text,
                        orientationEvidence.mappingEvidence,
                        {
                            transformation:
                                representation.transformed.transformation,
                            contributingOrientationGlyphs:
                                orientationEvidence.mappingEvidence.length,
                            contributingNonAsciiOrientationGlyphs:
                                orientationEvidence.nonAsciiCount,
                            distinctOrientationAnchors:
                                orientationEvidence.distinctAnchorCount,
                        },
                        detection.evidence.map((entry) => ({
                            ...entry,
                            disposition:
                                orientationDisposition === 'informational'
                                    ? 'informational'
                                    : entry.disposition,
                            ...(entry.sourceSpans
                                ? {
                                      sourceSpans: mapTransformedSpans(
                                          representation.transformed,
                                          entry.sourceSpans,
                                      ),
                                  }
                                : {}),
                        })),
                    ),
                );
            }
        }
        return matches;
    }
}

function validateOptions(value: unknown): ConfigurationIssue[] {
    const issues: ConfigurationIssue[] = [];
    const add = (
        path: string,
        code: ConfigurationIssue['code'],
        message: string,
    ) => issues.push({ path, code, message });
    const object = (
        v: unknown,
        path: string,
        keys: readonly string[],
    ): Record<string, unknown> | undefined => {
        if (
            !v ||
            typeof v !== 'object' ||
            Array.isArray(v) ||
            (Object.getPrototypeOf(v) !== Object.prototype &&
                Object.getPrototypeOf(v) !== null)
        ) {
            add(path, 'type', 'must be a plain object');
            return;
        }
        for (const key of Object.keys(v)) {
            if (!keys.includes(key))
                add(path, 'unknown-key', 'contains an unsupported option');
        }
        return v as Record<string, unknown>;
    };
    const root = object(value, 'options', [
        'blockedWords',
        'rawBlockedPatterns',
        'allowedWords',
        'cache',
        'steganography',
        'rules',
        'detection',
        'privacy',
        'budget',
        'numericMatches',
        'evasion',
        'masking',
        'inflections',
    ]);
    if (!root) return issues;
    const numeric = (v: unknown, path: string) => {
        if (
            v !== undefined &&
            !['ignore', 'review', 'enforce'].includes(v as string)
        )
            add(path, 'range', 'must be ignore, review or enforce');
    };
    const integer = (v: unknown, path: string, min: number, max: number) => {
        if (
            v !== undefined &&
            (!Number.isInteger(v) || (v as number) < min || (v as number) > max)
        )
            add(path, 'range', `must be an integer from ${min} to ${max}`);
    };
    numeric(root.numericMatches, 'numericMatches');
    if (root.masking !== undefined && typeof root.masking !== 'boolean')
        add('masking', 'type', 'must be boolean');
    if (root.inflections !== undefined && typeof root.inflections !== 'boolean')
        add('inflections', 'type', 'must be boolean');
    if (root.evasion !== undefined) {
        const evasion = object(root.evasion, 'evasion', [
            'enabled',
            'threshold',
            'weights',
        ]);
        if (evasion) {
            if (
                evasion.enabled !== undefined &&
                typeof evasion.enabled !== 'boolean'
            )
                add('evasion.enabled', 'type', 'must be boolean');
            integer(evasion.threshold, 'evasion.threshold', 1, 100);
            if (evasion.weights !== undefined) {
                const ids = Object.keys(DEFAULT_EVASION_WEIGHTS);
                const weights = object(evasion.weights, 'evasion.weights', ids);
                if (weights)
                    for (const id of ids)
                        integer(weights[id], `evasion.weights.${id}`, -10, 10);
            }
        }
    }
    for (const key of ['blockedWords', 'rawBlockedPatterns', 'allowedWords']) {
        const list = root[key];
        if (list === undefined) continue;
        if (!Array.isArray(list)) {
            add(key, 'type', 'must be an array of strings');
            continue;
        }
        if (list.length > SWEARPROOF_LIMITS.entriesPerList) {
            add(key, 'range', 'too many entries');
            continue;
        }
        let length = 0;
        for (let index = 0; index < list.length; index++) {
            const entry = list[index];
            const path = `${key}[${index}]`;
            if (typeof entry !== 'string') {
                add(path, 'type', 'must be a string');
                continue;
            }
            length += entry.length;
            if (entry.length > SWEARPROOF_LIMITS.entryCodeUnits) {
                add(path, 'range', 'entry exceeds limit');
                continue;
            }
            if (
                !entry.length ||
                (key !== 'rawBlockedPatterns' &&
                    !normalizeText(parseWildcard(entry).body).trim())
            ) {
                add(path, 'empty-pattern', 'must contain a nonempty pattern');
            }
        }
        if (length > SWEARPROOF_LIMITS.listCodeUnits)
            add(key, 'range', 'total entry length exceeds limit');
    }
    if (root.rules !== undefined) {
        if (!Array.isArray(root.rules))
            add('rules', 'type', 'must be an array');
        else if (root.rules.length > SWEARPROOF_LIMITS.structuredRules)
            add('rules', 'range', 'too many structured rules');
        else {
            const ids = new Set<string>();
            let size = 0;
            for (let i = 0; i < root.rules.length; i++) {
                const path = `rules[${i}]`;
                const rule = object(root.rules[i], path, [
                    'id',
                    'term',
                    'mode',
                    'boundary',
                    'caseSensitive',
                    'category',
                    'action',
                    'allowedWords',
                    'numericMatches',
                    'threshold',
                    'strict',
                    'inflections',
                    'context',
                ]);
                if (!rule) continue;
                if (
                    typeof rule.id !== 'string' ||
                    !rule.id.trim() ||
                    rule.id.length > 256
                )
                    add(
                        path + '.id',
                        'type',
                        'must be a nonempty string of at most 256 code units',
                    );
                else if (ids.has(rule.id))
                    add(path + '.id', 'type', 'must be unique');
                else ids.add(rule.id);
                if (typeof rule.term !== 'string' || !rule.term.length)
                    add(
                        path + '.term',
                        'empty-pattern',
                        'must be a nonempty string',
                    );
                else {
                    size += rule.term.length;
                    if (rule.term.length > 256)
                        add(path + '.term', 'range', 'entry exceeds limit');
                    if (
                        rule.mode === 'keyword' &&
                        !normalizeText(rule.term).trim()
                    )
                        add(
                            path + '.term',
                            'empty-pattern',
                            'must contain a detectable pattern',
                        );
                }
                if (rule.mode !== 'keyword' && rule.mode !== 'literal')
                    add(path + '.mode', 'type', 'must be keyword or literal');
                if (
                    rule.boundary !== undefined &&
                    ![
                        'whole-input',
                        'word',
                        'prefix',
                        'suffix',
                        'contains',
                    ].includes(
                        typeof rule.boundary === 'string' ? rule.boundary : '',
                    )
                )
                    add(path + '.boundary', 'type', 'invalid boundary');
                if (
                    rule.caseSensitive !== undefined &&
                    (typeof rule.caseSensitive !== 'boolean' ||
                        rule.mode !== 'literal')
                )
                    add(
                        path + '.caseSensitive',
                        'type',
                        'only literal rules accept a boolean caseSensitive',
                    );
                if (
                    rule.category !== undefined &&
                    (typeof rule.category !== 'string' ||
                        rule.category.length > 256)
                )
                    add(
                        path + '.category',
                        'type',
                        'must be a string of at most 256 code units',
                    );
                if (
                    rule.action !== undefined &&
                    rule.action !== 'review' &&
                    rule.action !== 'enforce'
                )
                    add(path + '.action', 'type', 'must be review or enforce');
                for (const key of ['numericMatches', 'threshold', 'strict'])
                    if (rule[key] !== undefined && rule.mode === 'literal')
                        add(
                            `${path}.${key}`,
                            'type',
                            'only keyword rules accept this option',
                        );
                numeric(rule.numericMatches, path + '.numericMatches');
                integer(rule.threshold, path + '.threshold', 1, 100);
                if (
                    rule.strict !== undefined &&
                    typeof rule.strict !== 'boolean'
                )
                    add(path + '.strict', 'type', 'must be boolean');
                if (
                    rule.inflections !== undefined &&
                    (typeof rule.inflections !== 'boolean' ||
                        rule.mode !== 'keyword')
                )
                    add(
                        path + '.inflections',
                        'type',
                        'only keyword rules accept a boolean inflections',
                    );
                validateContext(rule.context, path + '.context', add);
                if (rule.allowedWords !== undefined) {
                    const nested =
                        rule.mode === 'literal'
                            ? validateOptions({
                                  rawBlockedPatterns: rule.allowedWords,
                              })
                            : validateOptions({
                                  allowedWords: rule.allowedWords,
                              });
                    for (const issue of nested)
                        add(
                            path +
                                '.' +
                                issue.path.replace(
                                    'rawBlockedPatterns',
                                    'allowedWords',
                                ),
                            issue.code,
                            issue.message,
                        );
                    if (
                        rule.mode === 'keyword' &&
                        Array.isArray(root.allowedWords) &&
                        Array.isArray(rule.allowedWords)
                    ) {
                        if (
                            root.allowedWords.length +
                                rule.allowedWords.length >
                                SWEARPROOF_LIMITS.entriesPerList ||
                            [...root.allowedWords, ...rule.allowedWords].reduce(
                                (n: number, x: unknown) =>
                                    n + (typeof x === 'string' ? x.length : 0),
                                0,
                            ) > SWEARPROOF_LIMITS.listCodeUnits
                        )
                            add(
                                path + '.allowedWords',
                                'range',
                                'combined global and rule exceptions exceed list limits',
                            );
                    }
                    if (
                        Array.isArray(rule.allowedWords) &&
                        rule.allowedWords.length <=
                            SWEARPROOF_LIMITS.entriesPerList
                    )
                        size += rule.allowedWords.reduce(
                            (n: number, x: unknown) =>
                                n + (typeof x === 'string' ? x.length : 0),
                            0,
                        );
                }
            }
            if (size > SWEARPROOF_LIMITS.listCodeUnits)
                add('rules', 'range', 'total rule length exceeds limit');
        }
    }
    for (const key of ['detection', 'privacy']) {
        if (root[key] === undefined) continue;
        const keys =
            key === 'detection'
                ? Object.keys(defaultDetection)
                : ['retainInput'];
        const nested = object(root[key], key, keys);
        if (!nested) continue;
        for (const name of keys) {
            if (nested[name] !== undefined && typeof nested[name] !== 'boolean')
                add(key + '.' + name, 'type', 'must be boolean');
        }
    }
    if (root.budget !== undefined) {
        const maxima = {
            maximumMatches: SWEARPROOF_LIMITS.scanMatches,
            maximumEvidence: SWEARPROOF_LIMITS.scanEvidenceUnits,
            maximumCandidates: SWEARPROOF_LIMITS.scanCandidates,
        };
        const budget = object(root.budget, 'budget', Object.keys(maxima));
        if (budget)
            for (const key of Object.keys(maxima) as (keyof typeof maxima)[]) {
                const value = budget[key];
                if (
                    value !== undefined &&
                    (typeof value !== 'number' ||
                        !Number.isInteger(value) ||
                        value < 1 ||
                        value > maxima[key])
                )
                    add(
                        'budget.' + key,
                        'range',
                        'must be an integer within scan limits',
                    );
            }
    }
    for (const key of ['cache', 'steganography']) {
        if (root[key] === undefined) continue;
        const nested = object(
            root[key],
            key,
            key === 'cache'
                ? ['enabled', 'maximumEntries']
                : ['enabled', 'action'],
        );
        if (!nested) continue;
        if (nested.enabled !== undefined && typeof nested.enabled !== 'boolean')
            add(key + '.enabled', 'type', 'must be boolean');
        if (
            key === 'cache' &&
            nested.maximumEntries !== undefined &&
            (typeof nested.maximumEntries !== 'number' ||
                !Number.isInteger(nested.maximumEntries) ||
                nested.maximumEntries < 1 ||
                nested.maximumEntries > SWEARPROOF_LIMITS.cacheEntries)
        )
            add(
                'cache.maximumEntries',
                'range',
                'must be an integer within cache limits',
            );
        if (
            key === 'steganography' &&
            nested.action !== undefined &&
            nested.action !== 'log' &&
            nested.action !== 'enforce'
        )
            add('steganography.action', 'range', 'must be log or enforce');
    }
    return issues;
}

function validateContext(
    value: unknown,
    path: string,
    add: (
        path: string,
        code: ConfigurationIssue['code'],
        message: string,
    ) => void,
): void {
    if (value === undefined) return;
    const isObject = (item: unknown): item is Record<string, unknown> =>
        !!item && typeof item === 'object' && !Array.isArray(item);
    if (!isObject(value)) return add(path, 'type', 'must be an object');
    for (const key of Object.keys(value))
        if (!['require', 'otherwise', 'cues'].includes(key))
            add(`${path}.${key}`, 'unknown-key', 'unknown option');
    if (value.require !== 'directed')
        add(path + '.require', 'type', 'must be directed');
    if (![undefined, 'review', 'ignore'].includes(value.otherwise as string))
        add(path + '.otherwise', 'type', 'must be review or ignore');
    const { cues } = value;
    if (cues === undefined) return;
    if (!isObject(cues))
        return add(path + '.cues', 'type', 'must be an object');
    for (const [key, list] of Object.entries(cues)) {
        const at = `${path}.cues.${key}`;
        if (key !== 'directed' && key !== 'notDirected')
            add(at, 'unknown-key', 'unknown option');
        else if (list === undefined) continue;
        else if (!Array.isArray(list) || list.length > 64)
            add(at, 'type', 'must be an array of at most 64 phrases');
        else if (
            !list.every(
                (cue) =>
                    typeof cue === 'string' &&
                    cue.length <= 256 &&
                    cue.split('{term}').length === 2 &&
                    /[\p{L}\p{N}@]/u.test(cue.replace('{term}', '')),
            )
        )
            add(at, 'type', 'each phrase needs {term} once and other words');
    }
}

function validateStringList(
    value: readonly string[] | undefined,
    name: string,
): string[] {
    if (value === undefined) {
        return [];
    }
    if (
        !Array.isArray(value) ||
        value.some((item) => typeof item !== 'string')
    ) {
        throw new TypeError(`${name} must be an array of strings`);
    }
    if (value.some((item) => item.length > SWEARPROOF_LIMITS.entryCodeUnits)) {
        throw new RangeError(
            `${name} entries must not exceed 256 UTF-16 code units`,
        );
    }
    if (value.length > MAX_CONFIG_ENTRY_COUNT) {
        throw new RangeError(
            `${name} must not contain more than ${MAX_CONFIG_ENTRY_COUNT} entries`,
        );
    }
    const entries = [...value].filter((item) => item.length > 0);
    const total = entries.reduce((sum, item) => sum + item.length, 0);
    if (total > MAX_CONFIG_TOTAL_CODE_UNITS) {
        throw new RangeError(
            `${name} entries must not exceed ${MAX_CONFIG_TOTAL_CODE_UNITS} UTF-16 code units in total`,
        );
    }
    return entries;
}

function validateText(value: string, maximum: number, name: string): void {
    if (typeof value !== 'string') {
        throw new SwearproofTypeError(
            'invalid-input',
            `${name} must be a string`,
            name,
        );
    }
    if (value.length > maximum) {
        throw new SwearproofRangeError(
            'input-limit',
            `${name} must not exceed ${maximum} UTF-16 code units`,
        );
    }
}

function compileWord(
    word: string,
    spec = parseWildcard(word),
    separators = true,
    inflections = false,
): KeywordPattern[] {
    const { body, prefixWildcard, suffixWildcard } = spec;
    const characters = [...normalizeText(body)].filter(
        (character) => !separators || !/\s/u.test(character),
    );
    if (!characters.length) {
        return [];
    }
    const units: KeywordUnit[] = [];
    for (let index = 0; index < characters.length;) {
        const character = characters[index];
        let runLength = 1;
        while (characters[index + runLength] === character) {
            runLength++;
        }
        if (/[\p{L}\p{N}]/u.test(character)) {
            units.push({ character, minimum: runLength });
        } else {
            for (let count = 0; count < runLength; count++) {
                units.push({ character, minimum: 1 });
            }
        }
        index += runLength;
    }
    const normalizedBody = normalizeText(body);
    const contextualBody =
        !prefixWildcard &&
        !suffixWildcard &&
        /^[a-z]{4,}$/u.test(normalizedBody)
            ? normalizedBody
            : undefined;
    const inflected =
        inflections && !suffixWildcard
            ? inflectionsOf(normalizedBody).flatMap((form) =>
                  compileWord(
                      form,
                      { body: form, prefixWildcard, suffixWildcard },
                      separators,
                  ).map((pattern) => ({
                      ...pattern,
                      contextualBody: undefined,
                      exactEnd: form === `${normalizedBody}es`,
                  })),
              )
            : undefined;
    return [
        { units, prefixWildcard, suffixWildcard, contextualBody, inflected },
    ];
}

/* English plural and past forms; other spellings need their own entry. */
function inflectionsOf(body: string): string[] {
    if (!/[a-z]$/u.test(body)) return [];
    const forms = [`${body}s`, body.endsWith('e') ? `${body}d` : `${body}ed`];
    if (/(?:[sxzo]|ch|sh)$/u.test(body)) forms.push(`${body}es`);
    return forms;
}

function buildCharacterAliases(): Map<string, Set<string>> {
    const aliases = new Map<string, Set<string>>();
    for (const letter of 'abcdefghijklmnopqrstuvwxyz0123456789') {
        aliases.set(letter, new Set([letter]));
    }
    for (const [letter, values] of Object.entries(EXPLICIT_CONFUSABLES)) {
        for (const value of values) {
            aliases.get(letter)?.add(value);
            aliases.get(letter)?.add(normalizeText(value));
        }
    }
    for (const [source, target] of confusablesMap) {
        const canonical = normalizeText(target);
        const normalizedSource = normalizeText(source);
        if (
            canonical.length === 1 &&
            /[\p{L}\p{N}]/u.test(canonical) &&
            /[\p{L}\p{N}]/u.test(source)
        ) {
            aliases.get(canonical)?.add(source);
            if (
                normalizedSource.length === 1 &&
                (normalizedSource === canonical ||
                    normalizedSource.codePointAt(0)! > 0x7f)
            ) {
                aliases.get(canonical)?.add(normalizedSource);
            }
        }
    }
    for (const [target, variants] of Object.entries(
        SUPPLEMENTARY_VISUAL_CONFUSABLES,
    )) {
        for (const variant of variants) {
            const normalized = normalizeText(variant);
            if (normalized.length === 1) {
                aliases.get(target)?.add(normalized);
            }
        }
    }
    const leet: Readonly<Record<string, string>> = {
        a: '4@',
        b: '8',
        e: '3',
        g: '69',
        i: '1!|',
        l: '1!|',
        o: '0',
        s: '5$',
        t: '7+',
    };
    for (const [target, values] of Object.entries(leet)) {
        for (const value of values) {
            aliases.get(target)?.add(value);
        }
    }
    return aliases;
}

function buildSupplementaryEvidence(): Map<string, MappingEvidence[]> {
    const mappings = new Map<string, MappingEvidence[]>();
    for (const [target, values] of Object.entries(
        SUPPLEMENTARY_VISUAL_CONFUSABLES,
    )) {
        for (const value of values) {
            const normalized = normalizeText(value);
            if (normalized.length !== 1 || normalized.codePointAt(0)! <= 0x7f) {
                continue;
            }
            for (const character of value) {
                const entry: MappingEvidence = {
                    kind: 'supplementary',
                    source: character,
                    target,
                    confidence: isAmbiguousScript(character)
                        ? 'ambiguous'
                        : 'high',
                    provenance: 'curated supplementary visual-confusable table',
                };
                const current = mappings.get(character) ?? [];
                if (!current.some((item) => item.target === entry.target)) {
                    current.push(entry);
                    mappings.set(character, current);
                }
            }
        }
    }
    return mappings;
}

function normalizeText(value: string): string {
    let output = '';
    for (const character of value) output += normalizeCharacter(character);
    return output;
}

function normalizeCharacter(character: string): string {
    if (character.charCodeAt(0) < 0x80) return character.toLowerCase();
    return (enclosedLetter(character) ?? character)
        .normalize('NFKC')
        .normalize('NFKD')
        .replace(MARKS, '')
        .replace(DEFAULT_IGNORABLES, '')
        .toLowerCase();
}

function normalizeTracked(value: string): TrackedText {
    let output = '';
    const sourceSpansByCodeUnit: SourceSpan[][] = [];
    const sourceIdsByCodeUnit: string[] = [];
    let offset = 0;
    let sourceId = 0;
    const seen = new Map<string, string>();
    for (const source of value) {
        const span = { start: offset, end: offset + source.length };
        const sourceIdText = `${sourceId}`;
        let normalized = seen.get(source);
        if (normalized === undefined)
            seen.set(source, (normalized = normalizeCharacter(source)));
        output += normalized;
        for (let index = 0; index < normalized.length; index++) {
            sourceSpansByCodeUnit.push([span]);
            sourceIdsByCodeUnit.push(sourceIdText);
        }
        offset += source.length;
        sourceId++;
    }
    return { value: output, sourceSpansByCodeUnit, sourceIdsByCodeUnit };
}

function spansForRange(
    tracked: TrackedText,
    start: number,
    end: number,
): SourceSpan[] {
    const spans = tracked.sourceSpansByCodeUnit.slice(start, end).flat();
    return mergeSpans(spans);
}

function mapTransformedSpans(
    transformed: TransformedText,
    spans: readonly SourceSpan[],
): SourceSpan[] {
    return mergeSpans(
        spans.flatMap((span) =>
            sourceSpansForRange(
                transformed.sourceSpansByCodeUnit,
                span.start,
                span.end,
            ),
        ),
    );
}

function mergeSpans(spans: readonly SourceSpan[]): SourceSpan[] {
    const sorted = [
        ...new Map(
            spans.map((span) => [`${span.start}:${span.end}`, span]),
        ).values(),
    ]
        .filter((span) => span.end > span.start)
        .sort(
            (left, right) => left.start - right.start || left.end - right.end,
        );
    const merged: SourceSpan[] = [];
    for (const span of sorted) {
        const previous = merged.at(-1);
        if (previous && span.start <= previous.end) {
            merged[merged.length - 1] = {
                start: previous.start,
                end: Math.max(previous.end, span.end),
            };
        } else {
            merged.push(span);
        }
    }
    return merged;
}

function evidenceForSpans(
    input: string,
    spans: readonly SourceSpan[],
    configuredWord: string,
    spec = parseWildcard(configuredWord),
): MappingEvidence[] {
    const evidence: MappingEvidence[] = [];
    if (
        !spans.some(({ start, end }) => NON_ASCII.test(input.slice(start, end)))
    )
        return evidence;
    const targetCharacters = new Set([...normalizeText(spec.body)]);
    for (const span of spans) {
        let offset = span.start;
        for (const source of input.slice(span.start, span.end)) {
            const start = offset;
            const end = start + source.length;
            offset = end;
            if (source.codePointAt(0)! <= 0x7f) continue;
            const enclosed = enclosedLetter(source);
            if (enclosed !== undefined && targetCharacters.has(enclosed)) {
                evidence.push({
                    kind: 'compatibility',
                    source,
                    target: enclosed,
                    confidence: 'high',
                    provenance: 'Unicode enclosed-letter ordinal (not NFKC)',
                    occurrence: `${start}`,
                    sourceSpan: { start, end },
                });
                continue;
            }
            const supplementary = (
                supplementaryEvidence.get(source) ?? []
            ).filter((item) => targetCharacters.has(item.target));
            if (supplementary.length) {
                evidence.push(
                    ...supplementary.map((item) => ({
                        ...item,
                        occurrence: `${start}`,
                        sourceSpan: { start, end },
                    })),
                );
                continue;
            }
            const compatible = normalizeText(source);
            const reviewed = reviewedAlias(compatible);
            const indicator = regionalIndicator(source);
            const digit = enclosedDigit(source);
            const digitTarget =
                digit === undefined
                    ? undefined
                    : targetCharacters.has(digit)
                      ? digit
                      : [...targetCharacters].find((target) =>
                            leetAliases.get(target)?.includes(digit),
                        );
            const namedTarget =
                indicator && targetCharacters.has(indicator)
                    ? indicator
                    : digitTarget;
            if (reviewed && targetCharacters.has(reviewed.target)) {
                evidence.push({
                    ...reviewed,
                    source,
                    confidence: 'high',
                    occurrence: `${start}`,
                    sourceSpan: { start, end },
                });
                continue;
            }
            if (namedTarget !== undefined) {
                evidence.push({
                    kind: 'compatibility',
                    source,
                    target: namedTarget,
                    confidence: 'high',
                    provenance: indicator
                        ? 'Unicode regional indicator ordinal'
                        : 'Unicode named digit ordinal and bounded ASCII leet policy',
                    occurrence: `${start}`,
                    sourceSpan: { start, end },
                });
                continue;
            }
            const mapped = confusablesMap.get(source);
            const target = mapped ? normalizeText(mapped) : compatible;
            if (
                target.length === 1 &&
                target.codePointAt(0)! <= 0x7f &&
                targetCharacters.has(target) &&
                source.codePointAt(0)! > 0x7f
            ) {
                if (hasUts39Mapping(source)) {
                    evidence.push({
                        kind: 'uts39',
                        source,
                        target,
                        confidence: 'high',
                        provenance: 'Unicode UTS #39 skeleton',
                        occurrence: `${start}`,
                        sourceSpan: { start, end },
                    });
                    continue;
                }
                evidence.push({
                    kind: mapped ? 'official-confusable' : 'compatibility',
                    source,
                    target,
                    confidence: 'high',
                    provenance: mapped
                        ? 'confusables dependency'
                        : 'Unicode NFKC',
                    occurrence: `${start}`,
                    sourceSpan: { start, end },
                });
            }
        }
    }
    return evidence;
}

function evaluateConfidence(
    word: string,
    evidence: readonly MappingEvidence[],
    spec = parseWildcard(word),
): { confidence: ConfidenceLevel; disposition: DetectionDisposition } {
    const { body, prefixWildcard, suffixWildcard } = spec;
    return evaluateMappingConfidence({
        evidence: [...evidence],
        configuredWordLength: [...normalizeText(body)].filter((character) =>
            /[\p{L}\p{N}]/u.test(character),
        ).length,
        hasWordBoundary: !prefixWildcard && !suffixWildcard,
        usesWildcard: prefixWildcard || suffixWildcard,
    });
}

function createMatch(
    budget: ScanBudget,
    word: string,
    methodId: DetectionMethodId,
    confidence: ConfidenceLevel,
    disposition: DetectionDisposition,
    sourceSpans: readonly SourceSpan[],
    _text: string,
    mappingEvidence: readonly MappingEvidence[] = [],
    details: Readonly<Record<string, string | number | boolean>> = {},
    additionalEvidence: readonly DetectionEvidence[] = [],
): SwearproofMatch {
    budget.match(sourceSpans, mappingEvidence, additionalEvidence);
    const spans = sourceSpans.map((span) => ({ ...span }));
    const evidence: DetectionEvidence[] = [
        {
            methodId,
            confidence,
            disposition,
            sourceSpans: spans,
            details,
        },
        ...mappingEvidence.map((item) => ({
            methodId,
            confidence: item.confidence,
            disposition,
            sourceSpans: item.sourceSpan ? [{ ...item.sourceSpan }] : spans,
            details: {
                mappingKind: item.kind,
                source: item.source,
                target: item.target,
                provenance: item.provenance ?? '',
                occurrence: item.occurrence ?? '',
            },
        })),
        ...additionalEvidence,
    ];
    const decodedContent =
        typeof details.decodedContent === 'string'
            ? details.decodedContent
            : undefined;
    return {
        word,
        methodIds: [methodId],
        confidence,
        disposition,
        sourceSpans: spans,
        evidence,
        ...(decodedContent === undefined ? {} : { decodedContent }),
    };
}

function deduplicateMatches(
    matches: readonly SwearproofMatch[],
): SwearproofMatch[] {
    const unique = new Map<string, SwearproofMatch>();
    for (const match of matches) {
        let key = `${match.disposition}:`;
        for (const { start, end } of match.sourceSpans)
            key += `${start}-${end},`;
        key += `${match.word.length}:${match.word}${match.ruleId ?? ''}`;
        const existing = unique.get(key);
        if (!existing) {
            unique.set(key, match);
            continue;
        }
        unique.set(key, {
            ...existing,
            methodIds: [
                ...new Set([...existing.methodIds, ...match.methodIds]),
            ],
            confidence:
                existing.confidence === 'high' || match.confidence === 'high'
                    ? 'high'
                    : existing.confidence === 'ambiguous' ||
                        match.confidence === 'ambiguous'
                      ? 'ambiguous'
                      : 'low',
            evidence: [
                ...new Map(
                    [...existing.evidence, ...match.evidence].map(
                        (evidence) => [
                            `${evidence.methodId}:${JSON.stringify(evidence.details ?? {})}`,
                            evidence,
                        ],
                    ),
                ).values(),
            ],
        });
    }
    return [...unique.values()];
}

function buildResult(matches: readonly SwearproofMatch[]): SwearproofResult;
function buildResult(
    matches: readonly SwearproofMatch[],
    fragments: readonly TextFragment[],
    separator: string,
): SwearproofFragmentResult;
function buildResult(
    matches: readonly SwearproofMatch[],
    fragments?: readonly TextFragment[],
    separator = '',
): SwearproofResult | SwearproofFragmentResult {
    const result: SwearproofResult = {
        disposition: matches.some((match) => match.disposition === 'actionable')
            ? 'actionable'
            : 'informational',
        words: [...new Set(matches.map((match) => match.word))],
        matches,
    };
    return fragments ? { ...result, fragments, separator } : result;
}

function mapMatchToFragments(
    match: SwearproofMatch,
    ranges: readonly FragmentRange[],
): Array<{ fragmentId: string; sourceSpans: readonly SourceSpan[] }> {
    const result: Array<{ fragmentId: string; sourceSpans: SourceSpan[] }> = [];
    for (const range of ranges) {
        const spans = match.sourceSpans.flatMap((span) => {
            const start = Math.max(span.start, range.start);
            const end = Math.min(span.end, range.end);
            return end > start
                ? [{ start: start - range.start, end: end - range.start }]
                : [];
        });
        if (spans.length) {
            result.push({
                fragmentId: range.id,
                sourceSpans: mergeSpans(spans),
            });
        }
    }
    return result;
}

function findKeywordRanges(
    text: string,
    patterns: readonly KeywordPattern[],
    policy: DetectionPolicy,
    budget: ScanBudget,
    memo: ScanMemo,
    report?: (reason: ScanLimitation) => void,
): SourceSpan[] {
    const ranges: SourceSpan[] = [];
    for (const pattern of patterns) {
        for (const match of findKeywordMatches(
            text,
            pattern,
            policy,
            memo,
            report,
        )) {
            budget.candidate(1);
            ranges.push({ start: match.start, end: match.end });
        }
    }
    return ranges;
}

function startRules(policy: DetectionPolicy): StartRules {
    return {
        hasAliases: (character) =>
            characterAliases.has(character.toLowerCase()),
        matches: (text, position, character) =>
            characterMatches(text, position, character, policy),
        isWordCharacter,
    };
}

function findKeywordMatches(
    text: string,
    pattern: KeywordPattern,
    policy: DetectionPolicy,
    memo: ScanMemo,
    report?: (reason: ScanLimitation) => void,
): SourceSpan[] {
    const matches: SourceSpan[] = [];
    if (!pattern.units.length) return matches;
    if (text.length > MAX_INPUT_CODE_UNITS) {
        report?.('normalized-keyword-length-limit');
        return matches;
    }
    const starts = memo
        .get('starts', text, () => new StartIndex(text, startRules(policy)))
        .starts(pattern.units[0].character);
    for (const start of pattern.prefixWildcard ? starts.all : starts.bounded) {
        const end = matchInflectedAt(text, pattern, start, policy, report);
        if (end >= 0) matches.push({ start, end });
    }
    return matches;
}

/* Longest end of the word or one of its inflected forms. */
function matchInflectedAt(
    text: string,
    pattern: KeywordPattern,
    start: number,
    policy: DetectionPolicy,
    report?: (reason: ScanLimitation) => void,
): number {
    const base = matchKeywordAt(text, pattern, start, policy, report);
    let longest = base;
    for (const form of pattern.inflected ?? []) {
        const end = matchKeywordAt(text, form, start, policy, report);
        if (end <= longest) continue;
        if (
            base >= 0 &&
            /\s/u.test(text.slice(base, end)) &&
            !SPACED_LETTERS.test(text.slice(start, base))
        )
            continue;
        longest = end;
    }
    return longest;
}

function matchKeywordAt(
    text: string,
    pattern: KeywordPattern,
    start: number,
    policy: DetectionPolicy,
    report?: (reason: ScanLimitation) => void,
): number {
    let ambiguous = false;
    let fallbackBoundary = -1;
    scan: for (const priority of ['repeat', 'literal', 'alias']) {
        if (priority !== 'repeat' && !ambiguous) break;
        let next = start;
        let terminalSeparatorBoundary = -1;
        for (let i = 0; i < pattern.units.length; i++) {
            const { character, minimum } = pattern.units[i];
            if (minimum > MAX_MATCH_REPETITIONS) {
                report?.('keyword-repetition-limit');
                return -1;
            }
            for (let count = 0; count < minimum; count++) {
                if (next !== start) {
                    next = skipSeparators(text, next, character, policy);
                }
                if (!characterMatches(text, next, character, policy))
                    continue scan;
                next += codePointLengthAt(text, next);
            }

            const following = pattern.units[i + 1]?.character;
            for (
                let extra = 0;
                policy.repetitions &&
                !(pattern.exactEnd && following === undefined) &&
                extra < MAX_MATCH_REPETITIONS;
                extra++
            ) {
                if (
                    following === undefined &&
                    !pattern.suffixWildcard &&
                    (next === text.length || !isWordCharacter(text, next))
                ) {
                    fallbackBoundary = Math.max(fallbackBoundary, next);
                }
                const end = skipSeparators(text, next, character, policy);
                if (!characterMatches(text, end, character, policy)) break;
                if (
                    following === undefined &&
                    end > next &&
                    !isWordCharacter(text, next)
                ) {
                    terminalSeparatorBoundary = next;
                }
                if (following !== undefined) {
                    const split = skipSeparators(
                        text,
                        next,
                        following,
                        policy,
                        end,
                    );
                    if (characterMatches(text, split, following, policy)) {
                        if (
                            priority === 'alias' ||
                            (priority === 'literal' &&
                                text.codePointAt(split) ===
                                    following.codePointAt(0))
                        )
                            break;
                        ambiguous = true;
                    }
                }
                next = end + codePointLengthAt(text, end);
                if (
                    report &&
                    extra === MAX_MATCH_REPETITIONS - 1 &&
                    characterMatches(
                        text,
                        skipSeparators(text, next, character, policy),
                        character,
                        policy,
                    )
                )
                    report('keyword-repetition-limit');
            }
        }
        if (
            pattern.suffixWildcard ||
            next === text.length ||
            !isWordCharacter(text, next)
        ) {
            if (
                pattern.suffixWildcard &&
                terminalSeparatorBoundary >= 0 &&
                isWordCharacter(text, next)
            ) {
                return terminalSeparatorBoundary;
            }
            return next;
        }
    }
    return fallbackBoundary;
}

function characterMatches(
    text: string,
    position: number,
    character: string,
    policy: DetectionPolicy,
): boolean {
    if (position < 0 || position >= text.length) {
        return false;
    }
    const codePoint = text.codePointAt(position)!;
    if (codePoint === character.codePointAt(0)) return true;
    const aliases = characterAliases.get(character.toLowerCase());
    if (!aliases) return false;
    const actual = String.fromCodePoint(codePoint);
    const value = actual.toLowerCase();
    if (value === character.toLowerCase()) return true;
    if (policy.confusables && codePoint > 0x7f) {
        const reviewed = reviewedAlias(value);
        if (reviewed?.target === character) return true;
        const indicator = regionalIndicator(value);
        if (
            indicator === character &&
            !regionalIndicator(
                text.slice(Math.max(0, position - 2), position),
            ) &&
            !regionalIndicator(
                String.fromCodePoint(
                    text.codePointAt(position + actual.length) ?? 0,
                ),
            )
        ) {
            return true;
        }
        const digit = enclosedDigit(value);
        if (
            digit !== undefined &&
            (digit === character ||
                (policy.leetspeak &&
                    leetAliases.get(character)?.includes(digit)))
        ) {
            return true;
        }
    }
    if (policy.confusables && policy.leetspeak) return aliases.has(value);
    const isLeet = leetAliases.get(character)?.includes(value) ?? false;
    return (
        (policy.leetspeak && isLeet) ||
        (policy.confusables && !isLeet && aliases.has(value))
    );
}

function codePointLengthAt(text: string, position: number): number {
    const codePoint = text.codePointAt(position);
    if (codePoint === undefined) {
        return 0;
    }
    return codePoint > 0xffff ? 2 : 1;
}

function skipSeparators(
    text: string,
    position: number,
    nextCharacter: string,
    policy: DetectionPolicy,
    limit = text.length,
): number {
    if (!policy.separators) return position;
    let end = position;
    while (end < limit) {
        if (characterMatches(text, end, nextCharacter, policy)) {
            break;
        }
        const code = text.charCodeAt(end);
        if ((code >= 97 && code <= 122) || (code >= 48 && code <= 57)) break;
        const character = String.fromCodePoint(text.codePointAt(end) ?? 0);
        if (!/[\p{P}\p{S}\p{Z}\s]/u.test(character)) {
            break;
        }
        end += codePointLengthAt(text, end);
    }
    return end;
}

function isWordCharacter(text: string, position: number): boolean {
    if (position < 0 || position >= text.length) {
        return false;
    }
    if (
        position > 0 &&
        /[\uDC00-\uDFFF]/u.test(text[position]) &&
        /[\uD800-\uDBFF]/u.test(text[position - 1])
    ) {
        position--;
    }
    const codePoint = text.codePointAt(position);
    if (codePoint === undefined) return false;
    return /[\p{L}\p{N}]/u.test(String.fromCodePoint(codePoint));
}

function findMatches(text: string, pattern: RegExp): RegExpExecArray[] {
    pattern.lastIndex = 0;
    const matches: RegExpExecArray[] = [];
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
        matches.push(match);
        if (!match[0].length) {
            pattern.lastIndex++;
        }
    }
    return matches;
}

// Largest end of any one allowance starting at or before each offset.
function literalAllowanceEnds(
    text: string,
    exceptions: readonly RegExp[],
    budget: ScanBudget,
): Int32Array | undefined {
    if (!exceptions.length) return undefined;
    const ends = new Int32Array(text.length);
    for (const pattern of exceptions) {
        for (const hit of findOverlappingLiteralMatches(text, pattern)) {
            budget.candidate(1);
            ends[hit.index] = Math.max(
                ends[hit.index],
                hit.index + hit[0].length,
            );
        }
    }
    for (let i = 1; i < ends.length; i++)
        ends[i] = Math.max(ends[i], ends[i - 1]);
    return ends;
}

function findOverlappingLiteralMatches(
    text: string,
    pattern: RegExp,
): RegExpExecArray[] {
    pattern.lastIndex = 0;
    const matches: RegExpExecArray[] = [];
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
        matches.push(match);
        pattern.lastIndex =
            match.index + (text.codePointAt(match.index)! > 0xffff ? 2 : 1);
    }
    return matches;
}

function matchesBoundary(
    text: string,
    start: number,
    end: number,
    boundary: RuleBoundary,
    keyword = false,
): boolean {
    if (boundary === 'contains') return true;
    const previousAt = (at: number) =>
        at > 0
            ? Array.from(text.slice(Math.max(0, at - 2), at)).at(-1)
            : undefined;
    const nextAt = (at: number) =>
        at < text.length
            ? String.fromCodePoint(text.codePointAt(at)!)
            : undefined;
    let previous = previousAt(start);
    let next = nextAt(end);
    const ignored = (c: string) =>
        /^[\p{M}\p{Default_Ignorable_Code_Point}\p{Cf}]$/u.test(c);
    while (keyword && previous !== undefined && ignored(previous)) {
        start -= previous.length;
        previous = previousAt(start);
    }
    while (keyword && next !== undefined && ignored(next)) {
        end += next.length;
        next = nextAt(end);
    }
    if (boundary === 'whole-input') return start === 0 && end === text.length;
    const word = (c: string | undefined) =>
        c !== undefined && /[\p{L}\p{N}\p{M}_]/u.test(c);
    const left = !word(previous),
        right = !word(next);
    return (
        (boundary === 'word' && left && right) ||
        (boundary === 'prefix' && left) ||
        (boundary === 'suffix' && right)
    );
}

function coverageIndex(ranges: SourceSpan[]): readonly SourceSpan[] {
    ranges.sort((a, b) => a.start - b.start || b.end - a.end);
    const index: SourceSpan[] = [];
    let maximum = -1;
    for (const range of ranges) {
        if (range.end > maximum) {
            index.push(range);
            maximum = range.end;
        }
    }
    return index;
}
function rangeCovered(
    ranges: readonly SourceSpan[],
    start: number,
    end: number,
): boolean {
    let lo = 0,
        hi = ranges.length;
    while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (ranges[mid].start <= start) lo = mid + 1;
        else hi = mid;
    }
    return lo > 0 && ranges[lo - 1].end >= end;
}

function estimateCacheValueWeight(key: unknown, value: unknown): number {
    const keyText = typeof key === 'string' ? key : String(key);
    return (keyText.length + countCachedItems(value)) * 2 + 64;
}

function countCachedItems(value: unknown): number {
    if (typeof value === 'string') return value.length;
    if (Array.isArray(value)) return value.length * 32;
    if (value instanceof Map) {
        let total = 0;
        for (const item of value.values()) total += countCachedItems(item);
        return total;
    }
    if (typeof value === 'object' && value !== null) {
        let total = 0;
        for (const item of Object.values(value))
            total += countCachedItems(item);
        return total;
    }
    return 0;
}

function cloneTrackedText(tracked: TrackedText): TrackedText {
    return {
        value: tracked.value,
        sourceSpansByCodeUnit: tracked.sourceSpansByCodeUnit.map((spans) =>
            spans.map((span) => ({ ...span })),
        ),
        sourceIdsByCodeUnit: [...tracked.sourceIdsByCodeUnit],
    };
}

function countWordCharacters(word: string, spec = parseWildcard(word)): number {
    return [...normalizeText(spec.body)].filter((character) =>
        /[\p{L}\p{N}]/u.test(character),
    ).length;
}

function hasNonAscii(value: string): boolean {
    return NON_ASCII.test(value);
}

function isAmbiguousScript(character: string): boolean {
    return /[\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Armenian}\p{Script=Georgian}\p{Script=Coptic}\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(
        character,
    );
}

function parseWildcard(value: string): {
    readonly body: string;
    readonly prefixWildcard: boolean;
    readonly suffixWildcard: boolean;
} {
    const prefixWildcard = value.startsWith('*');
    const suffixWildcard = value.endsWith('*');
    return {
        body: value.slice(
            prefixWildcard ? 1 : 0,
            value.length - (suffixWildcard ? 1 : 0),
        ),
        prefixWildcard,
        suffixWildcard,
    };
}

function escapeRegex(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function summarizeResult(result: SwearproofResult): SwearproofSummary {
    return {
        disposition: result.disposition,
        matches: result.matches.map((match) => ({
            ...(match.ruleId !== undefined ? { ruleId: match.ruleId } : {}),
            ...(match.category !== undefined
                ? { category: match.category }
                : {}),
            methodIds: [...match.methodIds],
            confidence: match.confidence,
            disposition: match.disposition,
            ...(match.evasion
                ? {
                      evasion: {
                          score: match.evasion.score,
                          signals: match.evasion.signals.map((signal) => ({
                              ...signal,
                          })),
                      },
                  }
                : {}),
            ...(match.context ? { context: { ...match.context } } : {}),
            sourceSpans: match.sourceSpans.map(({ start, end }) => ({
                start,
                end,
            })),
            ...(match.fragmentIds
                ? { fragmentIds: [...match.fragmentIds] }
                : {}),
            ...(match.fragmentSpans
                ? {
                      fragmentSpans: match.fragmentSpans.map(
                          ({ fragmentId, sourceSpans }) => ({
                              fragmentId,
                              sourceSpans: sourceSpans.map(
                                  ({ start, end }) => ({ start, end }),
                              ),
                          }),
                      ),
                  }
                : {}),
        })),
    };
}
