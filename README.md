[![npm version](https://img.shields.io/npm/v/swearproof)](https://www.npmjs.com/package/swearproof)
[![npm downloads](https://img.shields.io/npm/dm/swearproof)](https://www.npmjs.com/package/swearproof)
[![License](https://img.shields.io/npm/l/swearproof)](LICENSE)
[![Node.js](https://img.shields.io/node/v/swearproof)](https://nodejs.org/)

# Swearproof

Swearproof is a configurable, Unicode-aware text-detection and censoring library for JavaScript and TypeScript. Detect caller-defined terms even when text uses alternative glyphs, inserted separators, repeated characters or orientation changes.

## Features

- Configurable keyword, literal and wildcard matching with allowlists.
- Structured rules with IDs, categories, boundaries and review policies.
- Detection across multiple ordered text fragments.
- Confidence, original UTF-16 source ranges and method evidence.
- Grapheme-aware censoring and highlighting.
- Optional encoded-text scanning, privacy controls and resource diagnostics.

Swearproof does not include a word list, make network requests, or take moderation actions. You define the rules and decide what to do with findings.

## Installation

To install from npm:

```sh
npm install swearproof
```

The package uses ESM and includes TypeScript declarations. Its runtime compatibility floor is Node.js 18; use a maintained Node.js LTS release for production (22, 24 or 26 at the time of preparation). Use Node.js 24 for development.

To run from a source checkout:

```sh
npm ci
npm run build
npm run examples:check
```

## Quick start

```ts
import { Swearproof } from 'swearproof';

const detector = new Swearproof({ blockedWords: ['example'] });

detector.hasMatch('hello'); // false
detector.hasMatch('example'); // true
detector.hasMatch('ｅｘａｍｐｌｅ'); // true

detector.censor('Hello ｅｘａｍｐｌｅ!'); // 'Hello *******!'
```

Reuse a detector for a given policy. Use `hasMatch()` for an actionable decision or `analyze()` for detailed findings. Scans are synchronous; invalid input or exhausted work budgets throw instead of silently returning false. A result may be informational rather than actionable; informational findings do not count toward the boolean decision or censoring by default.

```ts
import { Swearproof } from 'swearproof';

const detector = new Swearproof({ blockedWords: ['example'] });
const result = detector.analyze('An ｅｘａｍｐｌｅ');
if (result?.disposition === 'actionable') {
    console.log(result.matches);
}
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

Reuse a configured detector for repeated scans. Caches are instance-local and bounded. Use `privacy: { retainInput: false }` to prevent input-derived instance cache entries or use the summary methods to reduce returned data. These options do not erase caller strings or avoid temporary allocations.

Detailed analysis exposes encountered limitations and budget aborts. Use it before treating a result as complete. Budgets are counts, not CPU deadlines or exact memory bounds; isolate scans where hard deadlines are necessary. See [resource and privacy options](docs/configuration.md#resource-budgets) and [detailed diagnostics](docs/api.md#detailed-analysis).

## Limitations

Detection is heuristic. Ordinary multilingual text can produce findings, and transformed terms can be missed. Informational findings need application-specific review. Tune your own rules and exceptions, and test the languages and inputs you expect. Censoring only edits reported ranges. There is no guarantee of exhaustive detection, anonymity, or security enforcement.

The runtime package is pre-1.0; API changes may occur before a stable release. CommonJS and browser packaging are evaluated separately; see [runtime compatibility](docs/compatibility.md).

## Contributing and license

In the source repository, see `CONTRIBUTING.md` for development and tests and `SECURITY.md` for private vulnerability reporting.

MIT. See [LICENSE](LICENSE), [third-party notices](THIRD_PARTY_NOTICES.md) and [mapping sources](docs/mapping-sources.md).
