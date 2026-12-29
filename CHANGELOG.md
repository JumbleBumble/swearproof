# Changelog

## 0.5.0

- Added: opt-in `inflections` option, which also matches the `s`, `es` and `ed` forms of `blockedWords`.
- Added: `context` on structured rules, so a term is only actionable when it looks aimed at someone (English), with custom cues and optional ignoring of non-directed use.
- Added: `inflections` on keyword rules.
- Added: `context` on matches and summaries for rules that require it.

## 0.4.0

- Faster scans. On one test machine 16k character inputs ran 25% to 70% faster, with the smallest gain on lookalike-heavy abuse.
- Fixed: 16 or more rotated words no longer stop a later rotated word from being checked. `orientationCandidates` is now 4096.
- Changed: uppercase letter and digit codes such as `A55` follow `numericMatches`, which reports them for review by default.
- Added: opt-in `masking` option and the `masked` method ID.

## 0.3.0

- Much faster scans with large word lists. Each word is now tried only where its first letter can appear.
- Structured rules share normalization and transforms within a scan.
- The keyword cache holds one entry per message instead of one per word, so repeat scans stay fast with more than 128 words.
- Removed the per-match evidence cache, which slowed scans with many matches.
- No API or detection changes.
- Added `npm run bench`.

First scan of a 16,000-character message on Node 22 (your timings will differ):

| Rules                     | 0.2.0    | 0.3.0 |
| ------------------------- | -------- | ----- |
| 100 words                 | 96 ms    | 33 ms |
| 1,000 words               | 801 ms   | 47 ms |
| 1,000 blocked and allowed | 1,674 ms | 70 ms |
| 64 structured rules       | 406 ms   | 43 ms |

## 0.2.0

- Numeric-only leetspeak matches such as `455` are informational by default (`numericMatches`).
- Uncertain lookalike matches become actionable when there is evidence of evasion (`evasion`).
- Keyword rules accept `numericMatches`, `threshold` and `strict`.
- Scored matches and summaries report evasion signals.
- To restore 0.1.0 decisions: `numericMatches: 'enforce'` and `evasion: { enabled: false }`.

## 0.1.0 — Initial release

- Unicode-aware configurable keyword and literal matching, allowlists and wildcard boundaries.
- Structured rules with IDs, categories, rule-scoped exceptions and review actions.
- Confusable, leetspeak, separator, repetition, orientation, bidi and opt-in encoded-text detection.
- Confidence, disposition, method evidence and original UTF-16 source spans.
- Cross-fragment detection, grapheme-aware censoring and reusable edit ranges.
- Optional detection techniques, data-minimized summaries and instance-local cache controls.
- Detailed scan diagnostics, configurable resource budgets and typed validation errors.
- ESM package with TypeScript declarations and Node.js 18+ runtime compatibility.
- Native keyword and allowlist engine with selective Unicode aliases; two direct runtime dependencies.
- Context-limited detection of selected extra confusables in complete keywords, with matching allowlist behavior.
