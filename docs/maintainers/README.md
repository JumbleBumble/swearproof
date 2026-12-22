# Local release checks

Use Node.js 24 with npm and run the commands from the repository root.
No GitHub Actions, registry token or npm login is needed to run the checks
against the public registry. Keep npm credentials in your user profile.

## Development

- `npm run ci:local` installs the locked dependencies from scratch, including
  dev dependencies, then runs `npm run check`. Stop any watchers first.
- `npm run check` uses the current install. It runs type checking, lint,
  formatting, the build and tests, examples, notice verification and the
  JavaScript and TypeScript consumer checks against a temporary npm package.

## Before a release

Check the version in both package files and the changelog. Confirm the npm
name, author, public repository, homepage and issue tracker in `package.json`.
For a first release, check the intended npm account and name availability
before creating the initial commit. Keep the original license and notices.

A checkout with `"private": true` is for rehearsal. The checks preserve
this setting. Only when publication is approved, run `npm pkg delete private`
in the destination working copy before committing the release. If you
previously rehearsed in that directory, move the old archive out of
`.release/` first.

```sh
npm run release:check
```

This validates the package metadata, does a clean install, runs the npm
audit and source checks, compares the bundled UTS #39 data with Unicode's
reference file and tests the packed package in a temporary consumer.
It needs network access. The audit sends dependency metadata to your
configured npm registry and fails on any reported severity or request
failure. Resolve failures before continuing.

The last step prints the file list and SHA-512 integrity string, then
leaves the tested tarball in `.release/`. An existing archive of the same
version stops the check. Move it aside and rerun if anything changes.
The directory is ignored by Git. Keep it out of the source commit.

## Manual publication

Review the staged files, commit the release and confirm the working tree
is clean. Review the tarball contents and verify that the account and
registry are correct. For example, for 0.1.0:

```sh
git status --short
npm config get registry
npm whoami
npm publish --dry-run ./.release/swearproof-0.1.0.tgz
```

When ready, publish that exact archive manually with
`npm publish ./.release/swearproof-0.1.0.tgz`. No check runs this command.
Confirm the registry's `npm view swearproof@0.1.0 dist.integrity` matches
the saved integrity string. Test a fresh install and tag the source commit
`v0.1.0`. Use the corresponding version for subsequent releases.
