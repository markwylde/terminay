## Why

`npm audit` on `main` reports 19 advisories, four of them high, so the audit can no
longer be read for real regressions. Two of the high findings are node-tar extraction
advisories, and they are not only a build-time concern: the shipped extension installer
extracts untrusted packages through `@npmcli/arborist` and `pacote`, which use the
overridden `tar@7.5.24`. Issue #785 asks for the non-breaking part of this to be cleared.

## What Changes

- Apply `npm audit fix` without `--force`; this clears the four low advisories in the
  `tuf-js` chain (`@tufjs/models`, `tuf-js`, `ignore-walk`, `@npmcli/map-workspaces`).
- Raise the `minimatch` override from `11.0.8` to `11.0.10`, covering the
  `minimatch@11.0.6–11.0.9` cache-key advisory (GHSA-3924-r96c-gp9w). Together these
  take the audit from 19 to 13 advisories.
- Leave the remaining `tar` (high, `<=8.0.1`) and `glob` (moderate, `<=14.0.5`)
  advisories in place, and record the deferral as an explicit, time-boxed exception
  against ADR-0080 rather than a silent one. Forcing `tar@8` breaks the installer's own
  runtime extraction: `tar@8` made `extract` async-only, and `pacote/lib/fetcher.js`
  does `tarball.pipe(tar.x(...))`. `glob` is fixed only in `glob@14`, but
  `@electron/asar` 3.4.1 calls `promisify(glob)` and `rimraf` 2.6.3 (via `temp` →
  `electron-winstaller`) uses `glob@7`. Forcing either fails CI.
- Keep #785 open for the remainder until upstream accepts `tar@8` / `glob@14`.

No product behaviour changes; the overrides only move build-tooling patch versions.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

_None._

## Impact

- Root `package.json` `overrides` (`minimatch`) and `package-lock.json`.
- No source, protocol, renderer or server behaviour changes, so this change carries no
  spec deltas.
- Accepted, bounded risk (explicit ADR-0080 exception): `tar` `<=8.0.1` reachable in
  the extension installer's extraction path, and `glob` `<=14.0.5` in build tooling.
