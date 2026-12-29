[![npm version](https://img.shields.io/npm/v/swearproof)](https://www.npmjs.com/package/swearproof)
[![npm downloads](https://img.shields.io/npm/dm/swearproof)](https://www.npmjs.com/package/swearproof)
[![License](https://img.shields.io/npm/l/swearproof)](LICENSE)
[![Node.js](https://img.shields.io/node/v/swearproof)](https://nodejs.org/)

# Swearproof: Unicode-aware profanity filter for JavaScript and TypeScript

`swearproof` is a configurable bad word filter and content moderation library for Node.js. It detects and censors the words you choose, even when they are disguised, in chat messages, comments, usernames and any other text.

Building a Discord bot? [swearproof-discord](https://github.com/JumbleBumble/swearproof-discord) ([npm](https://www.npmjs.com/package/swearproof-discord)) adds auto-moderation for discord.js on top of this library.

## What it catches

With `example` on your block list, these are detected:

| Evasion               | Input                               |
| --------------------- | ----------------------------------- |
| Fullwidth characters  | `ｅｘａｍｐｌｅ`                    |
| Fancy Unicode letters | `𝖊𝖝𝖆𝖒𝖕𝖑𝖊`                           |
| Lookalike letters     | `exаmple` (Cyrillic `а`)            |
| Invisible characters  | `e​x​a​m​p​l​e` (zero-width spaces) |
| Separators            | `e.x.a.m.p.l.e`                     |
| Leetspeak             | `ex4mple`                           |
| Repeated letters      | `exaaaample`                        |
| Letter emoji          | `🇪 🇽 🇦 🇲 🇵 🇱 🇪`                     |
| Split messages        | `exam` then `ple` (with fragments)  |

Detection is heuristic, so no filter catches everything.

## Features

- **Disguise detection:** confusables, leetspeak, separators, repeated letters, invisible characters and upside-down text.
- **Evasion scoring:** uncertain lookalikes are enforced when there is evidence such as mixed scripts.
- **Fewer false positives:** plain numbers such as `455` are not censored by default.
- **Censoring and highlighting:** grapheme-aware masking and original source ranges.
- **Custom rules:** keywords, literals, wildcards, allowlists, categories and review-only actions.
- **Word endings:** optional `s`, `es` and `ed` matching for imported word lists.
- **Directed context:** optionally act on a rule's term only when it's likely directed at someone, and review unclear uses.
- **Split message detection:** find terms spread across ordered text fragments.
- **Privacy and limits:** data-minimized summaries, scan diagnostics and resource budgets.

No word list is included, and no network requests are made. You define the rules and decide what to do with findings.

## Installation

```sh
npm install swearproof
```

The package uses ESM and includes TypeScript declarations. Its runtime compatibility floor is Node.js 18; use a maintained Node.js LTS release for production (22, 24 or 26 at the time of preparation). Use Node.js 24 for development.

## Quick start: detect and censor profanity

```ts
import { Swearproof } from 'swearproof';

const detector = new Swearproof({ blockedWords: ['example'] });

detector.hasMatch('hello'); // false
detector.hasMatch('example'); // true
detector.hasMatch('ｅｘａｍｐｌｅ'); // true

detector.censor('Hello ｅｘａｍｐｌｅ!'); // 'Hello *******!'
```

Reuse a detector for a given policy. Use `hasMatch()` for an actionable decision or `analyze()` for detailed findings. Scans are synchronous; invalid input or exhausted work budgets throw instead of silently returning false. Informational findings do not count toward the boolean decision or censoring by default.

## Check usernames and other input

```ts
import { Swearproof } from 'swearproof';
import assert from 'node:assert';

const detector = new Swearproof({
    rules: [
        {
            id: 'reserved',
            term: 'admin',
            mode: 'keyword',
            boundary: 'contains',
        },
    ],
});

function isAllowedUsername(name: string): boolean {
    return !detector.hasMatch(name);
}

assert(isAllowedUsername('river'));
assert(!isAllowedUsername('Adm1n_Support'));
```

`hasMatch()` returns `true` only for actionable findings. Use `analyze()` when you also want the informational ones.

## Extreme disguises

The default settings catch all of these. Some lines contain invisible characters.

```ts
import { Swearproof } from 'swearproof';
import assert from 'node:assert';

const detector = new Swearproof({
    blockedWords: ['idiot', 'stupid', 'shit', 'scam'],
});

const disguised = [
    '𝖎𝖉𝖎𝖔𝖙', // Fraktur letters
    '𝓲ⓓ𝕚𝐨𝔱', // a different alphabet for every letter
    '5𝕥ⓤ🅿1ｄ', // leetspeak, double-struck, circled, squared and fullwidth
    's̴̢̛t̵̨͝u̶͜͠p̷̧͘i̸̡͝d̴̨̛', // "glitch" text buried in combining marks
    '🇸 🇨 🇦 🇲', // flag emoji letters
    'ʇıɥs', // upside down
    'ѕсаm', // mostly Cyrillic
    '$$ 7 u u u p !! d', // symbols, spacing and stretching
    '$$$ h h h 1 1 1 ||| 7 7 7', // no letter of "shit" except h
    '1​.​d​.​1​.​0​.​7', // leet, dots, invisible characters
];

for (const text of disguised) assert(detector.hasMatch(text), text);
```

## Configuration

Use simple word lists for dictionaries, or structured rules when you need identifiers, specific matching boundaries or review-only findings.

```ts
import { Swearproof } from 'swearproof';

const detector = new Swearproof({
    blockedWords: ['*cat*'],
    allowedWords: ['scatter'],
    rules: [
        {
            id: 'reserved-name',
            term: 'admin',
            mode: 'literal',
            boundary: 'whole-input',
            category: 'username',
        },
        {
            id: 'promotion',
            term: 'free coins',
            mode: 'keyword',
            action: 'review',
        },
    ],
});
```

Keyword wildcards are supported at the edges of a legacy term: `cat*` (prefix), `*cat` (suffix), or `*cat*` (contains). Without wildcards, legacy keywords use word boundaries. Structured rules specify boundaries explicitly.

See the [configuration reference](docs/configuration.md) for every option, its default, rule semantics, supported detection techniques and fixed resource limits.

## API

| API                                         | Returns                                               |
| ------------------------------------------- | ----------------------------------------------------- |
| `hasMatch(text)`                            | `boolean` — an actionable finding exists              |
| `analyze(text)`                             | `SwearproofResult \| null`                            |
| `analyzeDetailed(text)`                     | `DetailedScanResult` — findings and scan limitations  |
| `analyzeSummary(text)`                      | `SwearproofSummary \| null` — data-minimized findings |
| `analyzeFragments(parts, options?)`         | `SwearproofFragmentResult \| null`                    |
| `analyzeFragmentsDetailed(parts, options?)` | `DetailedFragmentScanResult`                          |
| `analyzeFragmentsSummary(parts, options?)`  | `SwearproofFragmentSummary \| null`                   |
| `censor(text, options?)`                    | `string` — original text with selected ranges masked  |
| `getRanges(text, options?)`                 | `MatchRange[]` — original-text edit/highlight ranges  |
| `clearCache()`                              | `void`                                                |
| `Swearproof.validateOptions(value)`         | Configuration issues before construction              |

The package also exports `getMatchRanges`, `censorResult`, `SWEARPROOF_LIMITS`, typed errors and the public TypeScript types. See the [API reference](docs/api.md) for signatures, result fields, offsets, errors, diagnostics and censor options.

## FAQ

### Does it include a swear word list?

No. You supply the words and allowed exceptions, so the rules match your app and language.

### Can I use it without TypeScript?

Yes. It is an ESM package that works from JavaScript. TypeScript declarations are included.

### How do I allow a word that gets caught?

Add it to `allowedWords`. Rules can also have their own exceptions.

### Why is a lookalike reported but not blocked?

Weak evidence gives an informational finding. See [evasion scoring](docs/configuration.md#evasion-scoring) to tune this.

## Documentation

- [Configuration](docs/configuration.md): every option, default and limit.
- [API](docs/api.md): methods, results and errors.
- [Compatibility](docs/compatibility.md): Node.js, CommonJS and browser notes.

## Examples

The [examples directory](examples/) contains runnable TypeScript examples. Each uses the package's root import and asserts its expected behavior.

| Example                                                                   | Use case                                         |
| ------------------------------------------------------------------------- | ------------------------------------------------ |
| [Basic](examples/basic.ts)                                                | Plain and obfuscated keyword detection           |
| [Allowlist](examples/allowlist.ts) / [wildcards](examples/wildcards.ts)   | Match scope and exceptions                       |
| [Censor](examples/censor.ts) / [match details](examples/match-details.ts) | Masking, ranges and evidence                     |
| [Structured rules](examples/structured-rules.ts)                          | Categories, boundaries and review-only rules     |
| [Detection options](examples/detection-options.ts)                        | Restrict detection techniques                    |
| [Fragments](examples/fragments.ts)                                        | Find terms spanning caller-owned text            |
| [Steganography](examples/steganography.ts)                                | Inspect optional style-bit payloads              |
| [Privacy](examples/privacy.ts) / [diagnostics](examples/diagnostics.ts)   | Reduce reported data and handle incomplete scans |

Run all examples with `npm run examples:check` after installing development dependencies.

## Performance and privacy

Reuse a configured detector for repeated scans. Caches are instance-local and bounded. Scans index where each term can start, so large word lists cost far less than one pass per term; run `npm run bench` in the source repository to measure scan times on your machine, reported in milliseconds (ms). Use `privacy: { retainInput: false }` to prevent input-derived instance cache entries or use the summary methods to reduce returned data. These options do not erase caller strings or avoid temporary allocations.

Detailed analysis exposes encountered limitations and budget aborts. Use it before treating a result as complete. Budgets are counts, not CPU deadlines or exact memory bounds; isolate scans where hard deadlines are necessary. See [resource and privacy options](docs/configuration.md#resource-budgets) and [detailed diagnostics](docs/api.md#detailed-analysis).

## Limitations

Detection is heuristic. Ordinary multilingual text can produce findings, and transformed terms can be missed. Informational findings need application-specific review. Tune your own rules and exceptions, and test the languages and inputs you expect. Censoring only edits reported ranges. There is no guarantee of exhaustive detection, anonymity, or security enforcement.

The runtime package is pre-1.0; API changes may occur before a stable release. CommonJS and browser packaging are evaluated separately; see [runtime compatibility](docs/compatibility.md).

## Contributing and license

In the source repository, see `CONTRIBUTING.md` for development and tests and `SECURITY.md` for private vulnerability reporting.

MIT. See [LICENSE](LICENSE), [third-party notices](THIRD_PARTY_NOTICES.md) and [mapping sources](docs/mapping-sources.md).
