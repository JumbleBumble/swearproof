# Contributing

Use Node.js 24 for development. The packaged runtime targets Node.js 18
and later.

```sh
npm run ci:local
```

This installs the locked dependencies from scratch and runs the checks on
your machine. For a repeat run with dependencies already installed, use
`npm run check`. No hosted CI is required.

Use `npm run test:watch` to rebuild and rerun tests when files change, and
`npm run examples:check` to compile and execute the sample programs.

Use `npm run bench` to compare scan times before and after engine changes.
`tests/fixtures/equivalence-0.2.0.json` holds digests of 0.2.0 output. A failure
there means detection results changed; re-record only for an intended change.

To inspect the npm package locally, run `npm pack --dry-run` and
`npm run smoke`. The prepack script builds the TypeScript output.

Keep tests neutral, deterministic and independent of applications or
external services. Document mapping sources and licenses in
[docs/mapping-sources.md](docs/mapping-sources.md). Add regression
coverage for changes to matching, ranges and confidence policies.
See [SECURITY.md](SECURITY.md) for private vulnerability reports.

See the [maintainer guide](docs/maintainers/README.md) for the local
release checks and tarball review. None of the checks publish anything.
