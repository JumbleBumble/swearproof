# Configuration reference

Import the named `Swearproof` class and optional configuration type:

```ts
import { Swearproof, type SwearproofOptions } from 'swearproof';

const options: SwearproofOptions = { blockedWords: ['example'] };
const issues = Swearproof.validateOptions(options);
const detector = new Swearproof(options);
```

Constructors validate the configuration and compile the rules. Empty configuration detects nothing. Unknown keys, invalid types, empty patterns and values beyond supported bounds are rejected; `validateOptions` returns issues without creating a detector.

## Top-level options

| Option               | Type                          | Default                     | Meaning                                                                            |
| -------------------- | ----------------------------- | --------------------------- | ---------------------------------------------------------------------------------- |
| `blockedWords`       | readonly string[]             | []                          | Unicode-aware keywords with edge wildcard syntax                                   |
| `rawBlockedPatterns` | readonly string[]             | []                          | Case-insensitive literal substrings of the original input, not regular expressions |
| `allowedWords`       | readonly string[]             | []                          | Exceptions covering keyword matches                                                |
| `rules`              | readonly SwearproofRule[]     | []                          | Independently identified keyword or literal rules                                  |
| `numericMatches`     | 'ignore', 'review', 'enforce' | 'review'                    | Handling of [numeric-only matches](#numeric-matches)                               |
| `inflections`        | boolean                       | false                       | [Plural and past forms](#inflections) of `blockedWords`                            |
| `masking`            | boolean                       | false                       | Review-only [masked words](#masked-words)                                          |
| `evasion`            | EvasionOptions                | Enabled, threshold 3        | [Evasion scoring](#evasion-scoring)                                                |
| `detection`          | DetectionOptions              | All enabled                 | Keyword technique switches                                                         |
| `steganography`      | object                        | Disabled, action log        | Optional style-bit payload scanning                                                |
| `cache`              | object                        | Enabled, maximumEntries 128 | Instance retention controls                                                        |
| `privacy`            | object                        | retainInput true            | Override input-derived cache retention                                             |
| `budget`             | ScanBudgetOptions             | Exported maxima             | Bound cumulative scan work                                                         |

Legacy keyword patterns accept `cat` for a word, `cat*` for a prefix, `*cat` for a suffix and `*cat*` for a substring. Allowlists use the same edge syntax and suppress a covered keyword match; separate partially overlapping exceptions do not combine to cover a larger match. Raw patterns are literal substrings before normalization, ignore keyword allowlists and are not regular expressions.

## Structured rules

| Property         | Type                                                            | Default  |
| ---------------- | --------------------------------------------------------------- | -------- |
| `id`             | Unique nonempty string (max 256 code units)                     | Required |
| `term`           | Nonempty string (max 256 code units)                            | Required |
| `mode`           | `'keyword' \| 'literal'`                                        | Required |
| `boundary`       | `'whole-input' \| 'word' \| 'prefix' \| 'suffix' \| 'contains'` | word     |
| `caseSensitive`  | boolean (literal only)                                          | false    |
| `category`       | string (max 256 code units)                                     | Omitted  |
| `action`         | `'enforce' \| 'review'`                                         | enforce  |
| `allowedWords`   | readonly string[]                                               | []       |
| `numericMatches` | `'ignore' \| 'review' \| 'enforce'` (keyword only)              | Global   |
| `threshold`      | integer 1–100 (keyword only)                                    | Global   |
| `inflections`    | boolean (keyword only)                                          | false    |
| `context`        | see [Directed context](#directed-context)                       | none     |
| `strict`         | boolean (keyword only)                                          | false    |

Keyword rules use the same obfuscation-resistant techniques as legacy keywords. Literal rules compare original input without transformations. Asterisks in a structured term are ordinary characters. The boundary options are:

| Boundary    | For term `cat`                                  |
| ----------- | ----------------------------------------------- |
| whole-input | Entire input (normalization-aware for keywords) |
| word        | Both sides must be word boundaries              |
| prefix      | Beginning of a word, e.g. catapult              |
| suffix      | End of a word, e.g. bobcat                      |
| contains    | Anywhere, e.g. concatenate                      |

The explicit boundary check treats Unicode letters, numbers, combining marks and underscores as word characters. Keyword rules retain the underlying engine's matching constraints. Keyword boundaries ignore marks and formatting characters discarded by normalization. For transformed keyword text the boundary check uses the logical representation; whole-input additionally requires the original input to be covered.

Review rules report informational findings even when the underlying detection is actionable. Enforce rules preserve underlying confidence and disposition. Multiple rules can report the same range independently. Keyword rules inherit global keyword allowlists and their wildcard syntax; literal rules use only their own literal exceptions (with the same case setting as the term).

Use legacy lists for large dictionaries. Structured keyword scans run separately to preserve rule-specific exceptions.

## Directed context

`context: { require: 'directed' }` on a rule reports how a match is used, so a term can be actionable only when it looks aimed at someone.

```js
new Swearproof({
    rules: [
        {
            id: 'insult',
            term: 'dumbass',
            mode: 'keyword',
            inflections: true,
            context: { require: 'directed', otherwise: 'ignore' }, // otherwise defaults to 'review'
        },
    ],
});
```

| `match.context.verdict` | Example                         | Result                               |
| ----------------------- | ------------------------------- | ------------------------------------ |
| `directed`              | `you're such a dumbass`         | Unchanged by context                 |
| `unsure`                | `what a dumbass`                | Informational                        |
| `not-directed`          | `the word dumbass is offensive` | Informational, or dropped (`ignore`) |
| (self-directed)         | `i'm such a dumbass`            | Not reported                         |

The built-in cues are written to work with any term, so questions such as `are you {term}?` stay `unsure`, while requests such as `can you not be a {term}` are `directed`. How a phrase reads can still depend on the word, so add custom cues where needed.

Set `otherwise: 'ignore'` to drop `not-directed` matches. `unsure` matches are always kept for review. A `directed` verdict never raises a match that other settings made informational. `match.context.cue` names the pattern that decided.

Add your own phrases for slang or other languages. Each contains `{term}` once, must sit directly around the match, and is checked before the built-in cues (`notDirected` first):

```js
context: {
    require: 'directed',
    cues: { directed: ['eres un {term}'], notDirected: ['fire {term}'] },
}
```

Limits:

- Cues are heuristics for English, read within one sentence. They do not know who a reply is aimed at.
- Keep the term out of `blockedWords`, which would report it regardless of context.
- Encoded, rotated and bidirectional matches are `unsure`.
- In `analyzeFragments`, a cue in another fragment can make a match `directed`; `fragmentIds` then lists only the fragment holding the term.

Rules take their own `inflections: true` (keyword only), which the top-level option does not set.

## Numeric matches

A leetspeak match written only in digits, punctuation and symbols, such as `455` for `ass`, is numeric-only. `review` (default) reports it as informational, `ignore` drops it and `enforce` keeps it. Terms without letters and raw patterns are unaffected.

A code made of one uppercase letter and digits, such as `A55`, is handled the same way. Lowercase `a55` still matches.

## Inflections

`inflections: true` also matches the `s`, `es` and `ed` forms of each term in `blockedWords`, so `fuck` covers `fucks` and `fucked`. It is meant for imported word lists and dictionaries, where adding `*` to every term would also match unrelated words. Matches report the configured term and follow your other detection settings.

- `es` is added only after `s`, `x`, `z`, `o`, `ch` and `sh`, and its final letter cannot be stretched, so `ass` does not match `assess`.
- A term ending in `e` takes `d` instead of `ed`.
- Only terms ending in a letter from `a` to `z` are extended. Terms ending in `*` already cover any ending.
- Other spellings, such as `ing`, `er`, `ies` or a doubled consonant, need their own entry or a wildcard.
- A suffix written as a separate word is not joined, unless the term itself is spaced out, as in `f u c k s`.
- Allowlist entries are not extended. List each form you want exempted.
- Structured rules and `masking` are not affected.

Some extended terms are ordinary words (`ho` becomes `hoes`), so allowlist the ones you need. Extending every term also adds some scan time with large lists.

## Masked words

`masking: true` reports words that hide letters with `*`, `#` or `@`, such as `f**k`, as informational. It never affects `hasMatch()` or `censor()`. The first and last characters must be literal letters, the length must equal the term, and the term needs at least four letters and no wildcard. Fragment joins and structured rules are not covered.

## Evasion scoring

Informational lookalike matches are scored using the words they touch. A score at or above the threshold makes the match actionable. Scoring never creates a match, lowers an actionable one, or overrides an allowlist or a review rule. Orientation-only, bidi, encoded and observed-visual findings are not scored.

```ts
import { Swearproof } from 'swearproof';

const detector = new Swearproof({
    blockedWords: ['example'],
    evasion: { threshold: 3, weights: { fullwidthLetters: 0 } },
});
```

| Signal                | Default | Evidence                                                      |
| --------------------- | ------- | ------------------------------------------------------------- |
| `mixedScript`         | 3       | Latin mixed with another lookalike script in one word         |
| `invisibleCharacters` | 3       | Zero-width space, word joiner or tag characters inside a word |
| `bidiControls`        | 3       | Direction overrides                                           |
| `joinersOrSoftHyphen` | 1       | Zero-width joiner, non-joiner or soft hyphen                  |
| `styledLetters`       | 2       | Mathematical, enclosed or similar letters                     |
| `fullwidthLetters`    | 1       | Fullwidth forms                                               |
| `mixedStyles`         | 2       | Plain and styled letters in one word                          |
| `stackedMarks`        | 2       | Three or more piled combining marks                           |
| `rotatedLetters`      | 2       | Turned characters                                             |
| `spacedLetters`       | 2       | Single letters split apart                                    |
| `symbolInWord`        | 1       | Digit or symbol among letters                                 |
| `extraRepeats`        | 1       | Letters repeated three or more times                          |
| `multipleLookalikes`  | 1 each  | Lookalikes after the first, at most 2                         |
| `foreignToContext`    | 2       | Non-Latin match among words in another script                 |
| `matchesContext`      | -2      | Non-Latin match among words in its own script                 |
| `acrossWords`         | -2      | Match stitched from parts of words                            |

`weights` overrides only the listed signals (integers -10 to 10; 0 disables). `evasion.enabled: false` turns scoring off; `strict: true` rules still escalate any lookalike match. Scored matches report `evasion.score` and `evasion.signals`, which contain no input text.

Weights are heuristics. Test them against your own traffic. To restore 0.1.0 decisions, set `numericMatches: 'enforce'` and `evasion: { enabled: false }`, and omit `strict`.

## Detection techniques

All six switches default to true and affect keyword rules and exceptions, not raw or structured literals.

| Switch          | Effect when enabled                                            |
| --------------- | -------------------------------------------------------------- |
| `confusables`   | Explicit, supplementary, observed visual and UTS #39 matching  |
| `leetspeak`     | Direct ASCII digit/symbol aliases                              |
| `separators`    | Skip inserted punctuation, symbols and whitespace              |
| `repetitions`   | Allow extra repeated characters                                |
| `orientation`   | Inspect candidate rotated representations                      |
| `bidirectional` | Inspect visual-order bidi representations (informational only) |

Baseline Unicode normalization (case folding, compatibility decomposition, enclosing forms, combining mark and ignorable-character removal) remains even when switches are disabled. Other enabled Unicode techniques can independently recognize similar glyphs. With separators off, configured whitespace and punctuation must match; with repetitions off, configured repetitions still match. Keyword matching and allowlists share the same native matching policy. Selected weaker aliases require a complete contiguous normalized keyword of four or more ASCII letters, exactly one reviewed non-ASCII substitution and at least three literal ASCII anchors. This extra path does not expand wildcard patterns or short keywords. Digit-shaped aliases also require leetspeak. For example, `зcho` can match exact keyword `echo`, while `*echo*` does not obtain this extra alias. Existing techniques may independently match other glyphs. Visual aliases are selective, not universal. If an ordinary spelling uses a symbol that is not recognized as a letter alias, add that exact spelling to `allowedWords` when it should be exempted from a shorter blocked keyword. For example, with `blockedWords: ["*pal*"]`, explicitly allow `["opal", "❤pal"]` if both spellings are intended to be exempt. Avoid broad wildcard allowances unless you intend to exempt every matching span.

An orientation candidate needs at least three exact non-ASCII rotations in a token. An actionable orientation match requires at least three such rotations inside its actual spans, two distinct named turned forms, a configured term of at least four letters/digits, high representation confidence, and an actionable nested match. Ordinary phonetic text can meet these conditions. Bidi visual reordering is skipped for unsupported supplementary characters or length limits. The UTS #39 table is pinned to Unicode 16.0.0.

### Encoded text

| Property                | Default |
| ----------------------- | ------- |
| `steganography.enabled` | false   |
| `steganography.action`  | log     |

Opt in to framed style-bit payload detection. Log means the result is informational; the library never actually logs text. Enforce allows an actionable validated nested finding to remain actionable. Encoded evidence may contain decoded payload text. Be mindful of disclosure and prefer summary methods for minimal reporting.

## Cache and privacy

| Property               | Default             |
| ---------------------- | ------------------- |
| `cache.enabled`        | true                |
| `cache.maximumEntries` | 128; integer 1–1024 |
| `privacy.retainInput`  | true                |

Setting retention false overrides cache enablement and prevents input-derived instance cache retention. Effective cache caps are 64 for tracked text and UTS39 results, and 128 for keyword results (or a lower configured maximum). Each keyword entry covers one searched text and all block-list terms. The cache also uses an estimated 8 MiB weighted budget and skips oversized entries. This is not exact heap accounting. Call `clearCache()` to remove retained analysis data. No network transmission occurs.

## Resource budgets

Budget settings are positive integers, defaulting to the listed maximums.

| Property                   | Default and maximum | Counts                                                    |
| -------------------------- | ------------------- | --------------------------------------------------------- |
| `budget.maximumMatches`    | 65,536              | Generated matches before deduplication                    |
| `budget.maximumEvidence`   | 524,288             | Evidence records and source-span references               |
| `budget.maximumCandidates` | 262,144             | Collected matching ranges, including exception candidates |

A single scan shares these budgets across legacy and structured rules, allowlists, transformed scans and fragment join attempts. They bound cumulative work rather than the final result size alone. Dependencies can allocate a bounded batch before checking; the limits are not exact memory or time bounds. A budget abort returns no partial result; see the [diagnostics reference](api.md#detailed-analysis).

## Fixed limits

The frozen `SWEARPROOF_LIMITS` object exposes all of the following. Counts are UTF-16 code units unless explicitly marked otherwise.

| Key                        | Value             |
| -------------------------- | ----------------- |
| inputCodeUnits             | 16,384            |
| fragmentCount              | 16 (minimum 2)    |
| fragmentCodeUnits          | 4,096             |
| fragmentTotalCodeUnits     | 8,192             |
| entriesPerList             | 1,024             |
| entryCodeUnits             | 256               |
| listCodeUnits              | 16,384            |
| cacheEntries               | 1,024             |
| structuredRules            | 64                |
| scanMatches                | 65,536            |
| scanEvidenceUnits          | 524,288           |
| scanCandidates             | 262,144           |
| keywordExtraRepetitions    | 256               |
| orientationTokenCodePoints | 256 code points   |
| orientationCandidates      | 4096              |
| bidirectionalCodeUnits     | 4,096             |
| decoderInputCodePoints     | 4,096 code points |
| decoderPayloadBytes        | 256 bytes         |

Combined rule term and local exception length is bounded by listCodeUnits. Keyword rule global plus local exception lists must also satisfy the list count and length limits. Input over the public bounds throws instead of truncating.
