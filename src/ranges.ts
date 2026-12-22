import { SwearproofTypeError, SwearproofRangeError } from './errors.js';
import { SWEARPROOF_LIMITS } from './limits.js';
import type {
    CensorOptions,
    MatchRange,
    RangeOptions,
    SwearproofResult,
} from './types.js';

const ignoredGap = /^[\p{Default_Ignorable_Code_Point}\p{Cf}]*$/u;
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

function validateRangeOptions(options: RangeOptions): void {
    if (!options || typeof options !== 'object' || Array.isArray(options))
        throw new SwearproofTypeError(
            'invalid-range-options',
            'range options must be an object',
        );
    for (const key of ['includeInformational', 'includeEncoded'] as const) {
        if (options[key] !== undefined && typeof options[key] !== 'boolean')
            throw new SwearproofTypeError(
                'invalid-range-options',
                `${key} must be boolean`,
                key,
            );
    }
}

/** Plan edits or highlights from a result produced for this exact input. */
export function getMatchRanges(
    text: string,
    result: SwearproofResult | null,
    options: RangeOptions = {},
): MatchRange[] {
    if (typeof text !== 'string')
        throw new SwearproofTypeError(
            'invalid-input',
            'text must be a string',
            'text',
        );
    if (text.length > SWEARPROOF_LIMITS.inputCodeUnits)
        throw new SwearproofRangeError(
            'input-limit',
            'text exceeds input limit',
            'text',
        );
    validateRangeOptions(options);
    if (!result) return [];
    if ('fragments' in result)
        throw new SwearproofTypeError(
            'fragment-result',
            'fragment results use fragment-local ranges',
        );
    const boundaries = [...segmenter.segment(text)].map((s) => s.index);
    boundaries.push(text.length);
    const floor = (at: number) => {
        let lo = 0,
            hi = boundaries.length - 1;
        while (lo < hi) {
            const mid = Math.ceil((lo + hi) / 2);
            if (boundaries[mid] <= at) lo = mid;
            else hi = mid - 1;
        }
        return lo;
    };
    const ranges: { start: number; end: number; matchIndices: number[] }[] = [];
    for (const [index, match] of result.matches.entries()) {
        if (match.fragmentIds || match.fragmentSpans)
            throw new SwearproofTypeError(
                'fragment-result',
                'fragment matches use fragment-local ranges',
            );
        if (
            match.disposition !== 'actionable' &&
            options.includeInformational !== true
        )
            continue;
        if (
            options.includeEncoded === false &&
            match.methodIds.every((m) => m === 'glyphcrypt')
        )
            continue;
        const spans = match.sourceSpans
            .map(({ start, end }) => {
                if (
                    !Number.isInteger(start) ||
                    !Number.isInteger(end) ||
                    start < 0 ||
                    end <= start ||
                    end > text.length
                )
                    throw new SwearproofRangeError(
                        'invalid-source-span',
                        'invalid source span',
                    );
                return { start, end };
            })
            .sort((a, b) => a.start - b.start || a.end - b.end);
        const joined: { start: number; end: number }[] = [];
        for (const span of spans) {
            const last = joined.at(-1);
            if (
                last &&
                (span.start <= last.end ||
                    ignoredGap.test(text.slice(last.end, span.start)))
            )
                last.end = Math.max(last.end, span.end);
            else joined.push(span);
        }
        for (const { start, end } of joined) {
            const stop = floor(end);
            ranges.push({
                start: boundaries[floor(start)],
                end: boundaries[stop] === end ? end : boundaries[stop + 1],
                matchIndices: [index],
            });
        }
    }
    ranges.sort((a, b) => a.start - b.start || a.end - b.end);
    const merged: typeof ranges = [];
    for (const range of ranges) {
        const last = merged.at(-1);
        if (last && range.start < last.end) {
            last.end = Math.max(last.end, range.end);
            last.matchIndices.push(...range.matchIndices);
        } else merged.push(range);
    }
    return merged.map((r) => ({
        ...r,
        matchIndices: [...new Set(r.matchIndices)].sort((a, b) => a - b),
    }));
}

/** Replace selected original-text ranges using a result from the exact same input. */
export function censorResult(
    text: string,
    result: SwearproofResult | null,
    options: CensorOptions = {},
): string {
    validateRangeOptions(options);
    if (
        options.replacement !== undefined &&
        typeof options.replacement !== 'string'
    )
        throw new SwearproofTypeError(
            'invalid-range-options',
            'replacement must be a string',
            'replacement',
        );
    const ranges = getMatchRanges(text, result, options);
    let offset = 0;
    const pieces: string[] = [];
    for (const { start, end } of ranges) {
        pieces.push(
            text.slice(offset, start),
            options.replacement ??
                '*'.repeat(
                    [...segmenter.segment(text.slice(start, end))].length,
                ),
        );
        offset = end;
    }
    pieces.push(text.slice(offset));
    return pieces.join('');
}
