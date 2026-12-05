# Build-time and installer tar and glob advisory evidence

Date: 2026-12-05
Issue: markwylde/terminay#785

## Audit before and after

`npm audit` in a clean worktree of `origin/main` (lockfile materialized by the
pinned npm 12.2.1):

- Before: 19 advisories — 8 low, 7 moderate, 4 high.
- After `npm audit fix` (no `--force`) plus the `minimatch` override raised to
  `11.0.10`: 13 advisories — 0 low, 6 moderate, 7 high.

`npm audit fix` cleared the `tuf-js` chain (`@tufjs/models`, `tuf-js`,
`ignore-walk`, `@npmcli/map-workspaces`), and the override cleared the
`minimatch@11.0.6–11.0.9` advisory (GHSA-3924-r96c-gp9w) and `@npmcli/arborist`.
Six vulnerable packages are gone. The three `electron-builder`/`dmg-builder`/
`electron-builder-squirrel-windows` findings were previously reported as low or
moderate only because the now-cleared `minimatch` was the worst link in their
`via` chain; they are the same `tar`/`glob` dependency findings.

## Residual advisories and why they are deferred

The remaining high/moderate findings are `tar` (`<=8.0.1`) and `glob`
(`<=14.0.5`), plus `app-builder-lib`/`electron-builder` chains that only exist
because they depend on those two.

`tar` is fixed only at `8.0.2+`. Forcing it breaks the installer's runtime
extraction path:

- `tar@8` made `extract` async-only, and `x` is an alias for `extract`, so
  `pacote/lib/fetcher.js`'s `tarball.pipe(tar.x(...))` throws. This is the path the
  installer uses.
- `pacote/lib/dir.js`'s `tar.c(...).on(...).pipe(...)` also breaks, but only the test
  fixtures use it: the installer sets `allowDirectory: 'none'`.
- `node-gyp` does not run in the installer (`ignoreScripts: true`).

`glob` is fixed only at `14.0.6+`. `@electron/asar` 3.4.1 (pinned exactly by
`app-builder-lib`) calls `promisify(glob)`, which needs the callback API glob 9
removed; `rimraf` 2.6.3 (via `temp` → `electron-winstaller`) uses `glob@7`.

## Runtime reach of the tar advisories

The tar advisories are not build-time only. `installerWorker.ts` runs
`Arborist.reify` (`packages/server-core/src/extensions/installerWorker.ts`), which
extracts untrusted registry packages and uploaded archives through `pacote`'s
`#extract` → `tar.x`. The advisories are symlink/linkpath escapes, so a crafted
archive can write outside its extraction directory as the server user. The sterile
child process, disabled scripts and deadline bound execution, not the write, and
uploaded archives bypass the public-npmjs restriction; nothing in the installer
prevents the write itself. This is the extension installer's trust boundary
(untrusted archive → server filesystem, ADR-0011). #785 stays open until upstream
accepts `tar@8` / `glob@14`.

## Commands

```sh
npm audit            # before: 19 advisories
npm audit fix        # no --force
# package.json: minimatch override 11.0.8 -> 11.0.10
npm install
npm audit            # after: 13 advisories (tar/glob remain)
```
