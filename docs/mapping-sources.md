# Mapping sources

Swearproof combines standard Unicode data, dependency-provided mappings
and project-maintained detection policies. These are heuristic relationships,
not an assertion that glyphs or languages are interchangeable.

| Group                             | Source                                                                                                                                            |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unicode skeletons                 | Unicode 16.0.0 UTS #39 [confusables.txt](https://www.unicode.org/Public/security/16.0.0/confusables.txt), 6,355 ordered pairs, Unicode License v3 |
| Dependency confusables            | The `confusables` runtime dependency, MIT                                                                                                         |
| Explicit and supplementary shapes | Project-maintained tables and visual hypotheses                                                                                                   |
| Enclosed Latin letters            | Ordinal relationships in Unicode enclosed-letter ranges                                                                                           |
| Orientation                       | 40 project-maintained relationships, including weak compatibility approximations                                                                  |
| Leetspeak                         | Project-maintained ASCII substitutions and vertical-stroke aliases                                                                                |
| Style-bit decoding                | Replacement project implementation, mathematical sans-serif and fullwidth Unicode carrier alphabets                                               |

A narrow set of reviewed letter-like symbols uses direct mappings from the
existing `confusables` dependency or single-character UTS #39 skeletons (including ASCII case folding).
Named regional indicator letters and decorated single-digit ordinals are
derived from Unicode character ranges. The native regional-indicator rule
does not interpret adjacent indicators (which can encode flags). Enclosed
digit-to-letter substitutions require both confusables and leetspeak.
These rules are shared by native keyword matching and allowlists; they do
not establish that arbitrary symbols are equivalent to letters.

A separate contextual policy recognizes selected additional shapes only in
complete normalized ASCII-looking keywords at least four letters long,
with exactly one selected glyph and at least three literal ASCII anchors.
Adjacent letters, numbers or symbols invalidate boundaries; wildcards,
separator skipping and multiple substitutions are not used. Selected
mathematical operators qualify only at the start of a token, not infix.
Six reviewed digit-shaped characters require confusables and leetspeak.
The same contextual policy serves keyword allowlists. Generated visual or
decoded representations do not activate this additional path.

Unicode character charts are referenced in the implementation of the
ordinal and carrier alphabets. Neutral decoder fixtures document their
reference generator in their own metadata. No upstream encoder is included.
The replacement decoder is distinct from earlier implementations.

The inherited MIT copyright and reviewed dependency and Unicode notices
are retained in the root license files. Refer to
[THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) for details. Contributions
that add or change a mapping should document the source, applicable license,
confidence limitations and neutral regression coverage. A geometric or
visual resemblance is not evidence of malicious intent.
