import type { EvasionSignal, EvasionSignalId, SourceSpan } from '../types.js';

export const DEFAULT_EVASION_THRESHOLD = 3;

/** Default weight of each evasion signal. A weight of zero disables a signal. */
export const DEFAULT_EVASION_WEIGHTS: Readonly<
    Record<EvasionSignalId, number>
> = Object.freeze({
    mixedScript: 3,
    invisibleCharacters: 3,
    bidiControls: 3,
    joinersOrSoftHyphen: 1,
    styledLetters: 2,
    fullwidthLetters: 1,
    mixedStyles: 2,
    stackedMarks: 2,
    rotatedLetters: 2,
    spacedLetters: 2,
    symbolInWord: 1,
    extraRepeats: 1,
    multipleLookalikes: 1,
    foreignToContext: 2,
    matchesContext: -2,
    acrossWords: -2,
});

// Capped so lookalikes alone (2) stay below the default threshold (3).
const MAX_EXTRA_LOOKALIKES = 2;
const CONTEXT_WORDS = 5;

// Letters, marks, numbers, invisible formatting and enclosed letters.
const WORD =
    /[\p{L}\p{M}\p{N}\p{Cf}\p{Default_Ignorable_Code_Point}\u24B6-\u24E9\u{1F100}-\u{1F1FF}]+/gu;
const SCRIPTS: readonly (readonly [string, RegExp])[] = [
    'Latin',
    'Cyrillic',
    'Greek',
    'Armenian',
    'Cherokee',
    'Coptic',
    'Runic',
    'Canadian_Aboriginal',
    'Lisu',
].map((name) => [name, new RegExp(`\\p{Script=${name}}`, 'u')]);

const INNER = (set: string) =>
    new RegExp(
        `[\\p{L}\\p{N}]\\p{M}*(?:${set})+\\p{M}*(?=[\\p{L}\\p{N}])`,
        'u',
    );
const INVISIBLE = INNER(
    '[\\u034F\\u115F\\u1160\\u180E\\u200B\\u2060-\\u2064\\u3164\\uFEFF\\u{E0000}-\\u{E007F}]',
);
const JOINERS = INNER('[\\u00AD\\u200C\\u200D]');
const BIDI = /[\u202A-\u202E\u2066-\u2069]/u;
const STYLED =
    /[\u2102-\u2134\u2460-\u24FF\u{1D400}-\u{1D7FF}\u{1F100}-\u{1F1FF}]/u;
const FULLWIDTH = /[\uFF10-\uFF19\uFF21-\uFF3A\uFF41-\uFF5A]/u;
const ROTATED = /[ɐɔǝɟƃɥᴉɾʞɯɹʇʌʍʎʅ]/u;
const IGNORABLE = /[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;
const REPEATED = /(\p{L})\1\1/gu;

export interface Word {
    readonly start: number;
    readonly end: number;
    readonly value: string;
}

export function splitWords(text: string): Word[] {
    return [...text.matchAll(WORD)].map((match) => ({
        start: match.index,
        end: match.index + match[0].length,
        value: match[0],
    }));
}

function scriptsOf(value: string): Set<string> {
    const found = new Set<string>();
    for (const character of value) {
        const script = SCRIPTS.find(([, pattern]) => pattern.test(character));
        if (script) found.add(script[0]);
    }
    return found;
}

/** First word ending after offset; words are ordered and nonoverlapping. */
function firstEndingAfter(words: readonly Word[], offset: number): number {
    let low = 0;
    let high = words.length;
    while (low < high) {
        const middle = (low + high) >> 1;
        if (words[middle].end <= offset) low = middle + 1;
        else high = middle;
    }
    return low;
}

export interface SignalInput {
    readonly text: string;
    readonly words: readonly Word[];
    readonly spans: readonly SourceSpan[];
    /** Configured term, used to tell intended repeats from stretched ones. */
    readonly term: string;
    /** Number of distinct non-ASCII lookalike characters in the match. */
    readonly lookalikes: number;
}

/** Collect the evasion evidence around one existing match. */
export function collectSignals(
    input: SignalInput,
    weights: Readonly<Record<EvasionSignalId, number>>,
): EvasionSignal[] {
    const { text, words, spans, term, lookalikes } = input;
    const start = spans[0]?.start ?? 0;
    const end = spans.at(-1)?.end ?? 0;
    const first = firstEndingAfter(words, start);
    let last = first;
    while (last < words.length && words[last].start < end) last++;
    const touched = words.slice(first, last);
    const matched = text.slice(start, end);

    const spaced =
        touched.length >= 3 &&
        touched.every(
            (word) =>
                [...word.value.replace(IGNORABLE, '').replace(/\p{M}/gu, '')]
                    .length === 1,
        );
    // Spaced-out letters are read as one word; otherwise words stay separate,
    // so two adjacent words in different scripts are not "mixed".
    const units = spaced
        ? [touched.map((word) => word.value).join('')]
        : touched.map((word) => word.value);

    const found = new Set<EvasionSignalId>();
    for (const unit of units) {
        const scripts = scriptsOf(unit);
        if (scripts.has('Latin') && scripts.size > 1) found.add('mixedScript');
        if (INVISIBLE.test(unit)) found.add('invisibleCharacters');
        if (BIDI.test(unit)) found.add('bidiControls');
        if (JOINERS.test(unit)) found.add('joinersOrSoftHyphen');
        if (
            /[A-Za-z]/.test(unit) &&
            (STYLED.test(unit) || FULLWIDTH.test(unit))
        )
            found.add('mixedStyles');
    }
    if (STYLED.test(matched)) found.add('styledLetters');
    if (FULLWIDTH.test(matched)) found.add('fullwidthLetters');
    if (/\p{M}{3,}/u.test(matched.normalize('NFD'))) found.add('stackedMarks');
    if (ROTATED.test(matched)) found.add('rotatedLetters');
    if (spaced) found.add('spacedLetters');
    if (/\p{L}/u.test(matched) && /[0-9@$!|+]/.test(matched))
        found.add('symbolInWord');

    const letters = matched
        .normalize('NFKC')
        .toLowerCase()
        .replace(/[^\p{L}]/gu, '');
    const intended = term.normalize('NFKC').toLowerCase();
    if (
        [...letters.matchAll(REPEATED)].some(
            (repeat) => !intended.includes(repeat[0]),
        )
    )
        found.add('extraRepeats');

    if (
        !spaced &&
        touched.length > 1 &&
        (start > touched[0].start || end < touched.at(-1)!.end)
    )
        found.add('acrossWords');

    const own = scriptsOf(units.join(''));
    if (own.size === 1 && !own.has('Latin')) {
        const [script] = own;
        const around = [
            ...words.slice(Math.max(0, first - CONTEXT_WORDS), first),
            ...words.slice(last, last + CONTEXT_WORDS),
        ];
        let same = 0;
        let other = 0;
        for (const word of around) {
            const scripts = scriptsOf(word.value);
            if (scripts.has(script)) same++;
            else if (scripts.size) other++;
        }
        if (same > other) found.add('matchesContext');
        else if (other > same) found.add('foreignToContext');
    }

    const signals: EvasionSignal[] = [];
    for (const id of found) {
        if (weights[id] !== 0) signals.push({ id, weight: weights[id] });
    }
    const extra = Math.min(lookalikes - 1, MAX_EXTRA_LOOKALIKES);
    if (extra > 0 && weights.multipleLookalikes !== 0)
        signals.push({
            id: 'multipleLookalikes',
            weight: extra * weights.multipleLookalikes,
        });
    return signals;
}
