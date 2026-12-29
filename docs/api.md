# API reference

All methods are synchronous. Import named exports from `swearproof`. The package has no global detector, dictionary, or moderation action.

## Detector methods

| Signature                                                                         | Return and semantics                                         |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `new Swearproof(options?: SwearproofOptions)`                                     | Configured detector; throws on invalid configuration         |
| `Swearproof.validateOptions(value: unknown)`                                      | readonly ConfigurationIssue[]; empty means validation passed |
| `hasMatch(text: string)`                                                          | boolean; true only for actionable aggregate disposition      |
| `analyze(text: string)`                                                           | SwearproofResult or null                                     |
| `analyzeDetailed(text: string)`                                                   | DetailedScanResult                                           |
| `analyzeSummary(text: string)`                                                    | SwearproofSummary or null                                    |
| `analyzeFragments(fragments: readonly TextFragment[], options?: FragmentOptions)` | SwearproofFragmentResult or null                             |
| `analyzeFragmentsDetailed(fragments, options?)`                                   | DetailedFragmentScanResult                                   |
| `analyzeFragmentsSummary(fragments, options?)`                                    | SwearproofFragmentSummary or null                            |
| `censor(text: string, options?: CensorOptions)`                                   | string                                                       |
| `getRanges(text: string, options?: RangeOptions)`                                 | MatchRange[]                                                 |
| `clearCache()`                                                                    | void; clears retained input-derived instance data            |

Options and defaults are documented in the [configuration reference](configuration.md).

## Analysis results

A result is null when there are no reported findings. A non-null result contains:

| Field       | Meaning                                                                         |
| ----------- | ------------------------------------------------------------------------------- |
| disposition | actionable if at least one match is actionable; otherwise informational         |
| words       | Distinct configured terms for the findings, not necessarily original substrings |
| matches     | Occurrence records with metadata and evidence                                   |

A `SwearproofMatch` includes:

| Field                        | Meaning                                                                                                 |
| ---------------------------- | ------------------------------------------------------------------------------------------------------- |
| word                         | Configured word or rule term (including legacy wildcard syntax)                                         |
| ruleId?, category?           | Caller-supplied structured rule identifiers and categories                                              |
| methodIds                    | Deduplicated contributing method identifiers                                                            |
| confidence                   | high, ambiguous, or low                                                                                 |
| disposition                  | actionable or informational policy result                                                               |
| sourceSpans                  | Original UTF-16 start-inclusive/end-exclusive spans (fragment-local for fragments)                      |
| evidence                     | Method-specific records, confidence, disposition, optional spans and details                            |
| decodedContent?              | Decoded payload when relevant                                                                           |
| evasion?                     | Score and signals for a lookalike match examined by [evasion scoring](configuration.md#evasion-scoring) |
| context?                     | Verdict and cue for a rule with [directed context](configuration.md#directed-context)                   |
| fragmentIds?, fragmentSpans? | Contributing fragment IDs and per-fragment spans                                                        |

Confidence expresses a heuristic evidence classification, **not a probability** or an enforcement decision. High indicates a stronger match interpretation; ambiguous and low indicate uncertainty. Review-only structured rules and some visual or encoded paths can remain informational regardless of confidence. Read the disposition rather than enforcing on confidence alone.

Method IDs are `raw-literal`, `unicode-keyword`, `supplementary`, `uts39`, `orientation`, `glyphcrypt`, `bidi-visual` and `masked`. Individual evidence records may have optional `details` with implementation-specific strings, numbers and booleans; don't assume every method has the same keys. Evidence with no coordinateSpace refers to original text, `decoded` refers to decoded text, and `combined` refers to a joined fragment representation.

## Ranges and censoring

For an existing analysis of the **exact same original text**:

```ts
import { Swearproof, censorResult, getMatchRanges } from 'swearproof';

const detector = new Swearproof({ blockedWords: ['example'] });
const text = 'An ｅｘａｍｐｌｅ';
const result = detector.analyze(text);
const ranges = getMatchRanges(text, result);
const censored = censorResult(text, result);
```

| Function                                                                                 | Return       |
| ---------------------------------------------------------------------------------------- | ------------ |
| `getMatchRanges(text: string, result: SwearproofResult \| null, options?: RangeOptions)` | MatchRange[] |
| `censorResult(text: string, result: SwearproofResult \| null, options?: CensorOptions)`  | string       |

The instance methods scan then call these helpers. Neither helper accepts fragment results; use fragmentSpans for local edits. Ranges are ordered, nonoverlapping and include `matchIndices` indexing the supplied result's matches. Slice original text using zero-based UTF-16 indices (not code-point or grapheme indices). Edits expand to full graphemes and bridge ignored formatting gaps within a match. Overlapping regions merge; adjacent regions stay separate.

| Option                    | Default | Meaning                                                                           |
| ------------------------- | ------- | --------------------------------------------------------------------------------- |
| includeInformational      | false   | Select review-only findings                                                       |
| includeEncoded            | true    | Include encoded-only matches on carrier spans                                     |
| replacement (censor only) | Omitted | One literal string per merged range; omitted masks each grapheme with an asterisk |

Censoring only edits reported ranges. Source spans need not be a continuous substring, particularly after transformation.

## Fragments

Pass an ordered list of 2–16 objects containing a unique nonempty `id` and string `text`. Each text is limited to 4,096 UTF-16 units and total unjoined text to 8,192 units. The library does not store or fetch messages; the caller manages ordering and expiry.

| FragmentOptions      | Default | Meaning                                                      |
| -------------------- | ------- | ------------------------------------------------------------ |
| join                 | auto    | Try direct join then space join, or restrict to direct/space |
| includeInformational | false   | Include cross-fragment review-only findings                  |

A result requires evidence spanning at least two distinct fragments and returns the first successful join. When informational findings are enabled, the first join with either disposition wins. Fragment results add the copied input fragments and `separator`. Use `fragmentSpans` for local source offsets, not combined evidence offsets. Legacy raw literals, observed visual path, bidi visual and GlyphCrypt are intentionally excluded from fragment scans; structured literals remain supported.

## Detailed analysis

Detailed results expose the normal result or null, `aborted`, `complete`, distinct limitation codes and deliberately disabled techniques. Detailed fragment results additionally list attempted joins with limitations and excluded paths. Unattempted joins are not scanned.

| Limitation                      | Meaning                                                               |
| ------------------------------- | --------------------------------------------------------------------- |
| orientation-token-limit         | Candidate token exceeds orientation code-point bound                  |
| orientation-candidate-limit     | Orientation candidate cap reached; not reachable within input limits  |
| bidirectional-length-limit      | Input beyond bidi visual length bound                                 |
| bidirectional-supplementary     | Bidi visual processing cannot track supplementary characters reliably |
| decoder-input-limit             | Encoded scan input beyond decoder bound                               |
| decoder-payload-limit           | Payload beyond decoder size bound                                     |
| normalized-keyword-length-limit | Expanded normalized input beyond keyword scan bound                   |
| keyword-repetition-limit        | Repetition limit reached                                              |
| match-budget                    | Generated-match budget exhausted                                      |
| evidence-budget                 | Evidence budget exhausted                                             |
| candidate-budget                | Candidate budget exhausted                                            |

On resource-budget exhaustion the detailed method returns `aborted: true`, `complete: false`, and `result: null`. Ordinary scan, summary and edit methods throw on that exhaustion rather than silently return a negative or partial result. Invalid input/configuration continues to throw even for detailed methods. Other capability limitations can leave a partial result; `complete` means no reported limitations, not exhaustive coverage.

## Privacy and summaries

Summary methods return only disposition, confidence, method IDs, source spans, evasion signals, context verdicts and caller-supplied rule/category/fragment metadata (plus separator for fragments). They omit configured words, glyph evidence, decoded payloads and fragment text. Use non-sensitive identifiers. Regular detailed analysis may include sensitive content; data minimization of a returned summary is separate from internal cache retention.

## Errors and validation

`SwearproofTypeError` and `SwearproofRangeError` extend the native JavaScript classes. Read their stable `code` and optional `path` fields instead of parsing messages.

| Error code                                                  | Category                                   |
| ----------------------------------------------------------- | ------------------------------------------ |
| invalid-configuration                                       | Configuration shape/range                  |
| invalid-input                                               | Input type or fragment text/id             |
| input-limit                                                 | Input length                               |
| invalid-fragment-options                                    | Unsupported fragment options               |
| fragment-count                                              | Fragment count                             |
| duplicate-fragment-id                                       | Duplicate IDs                              |
| fragment-total-limit                                        | Combined text length                       |
| invalid-range-options                                       | Edit option types                          |
| invalid-source-span                                         | Invalid source offsets                     |
| fragment-result                                             | Fragment passed to single-text edit helper |
| scan-match-limit, scan-evidence-limit, scan-candidate-limit | Scan budget exhaustion                     |

`ConfigurationIssue` has a property path, code (type, range, unknown-key, empty-pattern) and message. Public types include configuration, rule, range, fragment, result, match, evidence, summary, diagnostic, error and option types; see the bundled declarations for exact signatures.

## Exported types

All types are available as named type imports from the package root.

- Configuration: `SwearproofOptions`, `SwearproofRule`, `RuleBoundary`, `DetectionOptions`, `ScanBudgetOptions`, `ConfigurationIssue`, `NumericMatchPolicy`, `EvasionOptions`.
- Results: `SwearproofResult`, `SwearproofMatch`, `DetectionEvidence`, `DetectionMethodId`, `DetectionDisposition`, `ConfidenceLevel`, `SourceSpan`, `EvasionSignalId`, `EvasionSignal`, `EvasionAssessment`, `ContextRule`, `ContextVerdict`, `ContextCue`, `ContextAssessment`.
- Fragments and summaries: `TextFragment`, `FragmentOptions`, `SwearproofFragmentResult`, `SwearproofSummaryMatch`, `SwearproofSummary`, `SwearproofFragmentSummary`.
- Diagnostics: `DetailedScanResult`, `DetailedFragmentScanResult`, `ScanLimitation`, `SwearproofErrorCode`.
- Edits: `MatchRange`, `RangeOptions`, `CensorOptions`.

`SWEARPROOF_LIMITS` is a frozen value export; see [fixed limits](configuration.md#fixed-limits).
