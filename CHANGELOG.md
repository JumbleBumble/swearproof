# Changelog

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
