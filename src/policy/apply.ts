import type {
    DetectionDisposition,
    EvasionSignalId,
    NumericMatchPolicy,
    SwearproofMatch,
} from '../types.js';
import { collectSignals, splitWords, type Word } from './signals.js';

export interface MatchPolicy {
    readonly numericMatches: NumericMatchPolicy;
    readonly scoring: boolean;
    readonly threshold: number;
    readonly strict: boolean;
    /** Review-only rules are never escalated. */
    readonly review: boolean;
    readonly weights: Readonly<Record<EvasionSignalId, number>>;
}

const LOOKALIKE_METHODS = new Set([
    'supplementary',
    'uts39',
    'unicode-keyword',
]);
// Digits with only punctuation, spacing, currency or ASCII symbols around them.
const NUMERIC_ONLY = /^(?:(?!\p{L})[\p{Nd}\p{P}\p{Z}\p{Sc}\p{ASCII}])+$/u;

function isNumericOnly(text: string, match: SwearproofMatch): boolean {
    // Configured literals and terms without letters are meant as written.
    if (!/\p{L}/u.test(match.word)) return false;
    if (
        match.methodIds.some(
            (id) => id === 'raw-literal' || id === 'glyphcrypt',
        )
    )
        return false;
    const value = match.sourceSpans
        .map(({ start, end }) => text.slice(start, end))
        .join('');
    return /\p{Nd}/u.test(value) && NUMERIC_ONLY.test(value);
}

function countLookalikes(match: SwearproofMatch): number {
    const positions = new Set<string>();
    for (const { details } of match.evidence) {
        const source = details?.source;
        if (typeof source === 'string' && /\P{ASCII}/u.test(source))
            positions.add(String(details?.occurrence));
    }
    return positions.size;
}

function withDisposition(
    match: SwearproofMatch,
    disposition: DetectionDisposition,
): SwearproofMatch {
    return {
        ...match,
        disposition,
        evidence: match.evidence.map((entry) => ({ ...entry, disposition })),
    };
}

/** Apply numeric handling and evasion scoring to matches found in text. */
export function applyMatchPolicy(
    text: string,
    matches: readonly SwearproofMatch[],
    policyFor: (match: SwearproofMatch) => MatchPolicy,
): SwearproofMatch[] {
    let words: Word[] | undefined;
    const result: SwearproofMatch[] = [];
    for (const match of matches) {
        const policy = policyFor(match);
        if (isNumericOnly(text, match)) {
            if (policy.numericMatches === 'enforce') result.push(match);
            else if (policy.numericMatches === 'review')
                result.push(withDisposition(match, 'informational'));
            continue;
        }
        if (
            match.disposition !== 'informational' ||
            policy.review ||
            !match.methodIds.some((id) => LOOKALIKE_METHODS.has(id)) ||
            // Observed visual hypotheses never enforce on their own.
            match.evidence.some(
                ({ details }) => details?.transformation === 'observed-visual',
            )
        ) {
            result.push(match);
            continue;
        }
        const lookalikes = countLookalikes(match);
        let evasion: SwearproofMatch['evasion'];
        if (policy.scoring) {
            words ??= splitWords(text);
            const signals = collectSignals(
                {
                    text,
                    words,
                    spans: match.sourceSpans,
                    term: match.word,
                    lookalikes,
                },
                policy.weights,
            );
            evasion = {
                score: signals.reduce((sum, signal) => sum + signal.weight, 0),
                signals,
            };
        }
        const escalate =
            (policy.strict && lookalikes > 0) ||
            (evasion !== undefined && evasion.score >= policy.threshold);
        result.push({
            ...(escalate ? withDisposition(match, 'actionable') : match),
            ...(evasion ? { evasion } : {}),
        });
    }
    return result;
}
