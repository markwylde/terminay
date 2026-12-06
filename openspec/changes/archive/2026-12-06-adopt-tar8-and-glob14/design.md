## Context

#921 cleared the non-breaking advisories and left `tar <=8.0.1` (7 high) and
`glob <=14.0.5` (6 moderate) open under a time-boxed exception to ADR-0080, which
promises that every installer-dependency advisory is fixed by an override or bump.
The exception was recorded in the archived `build-dependency-advisories` change and in
`openspec/adr/evidence/tar-glob-build-advisories.md`.

Where the vulnerable versions come from (`npm ls tar glob --all` at `origin/main`):

| Package | Pulled in by | Runs in |
| --- | --- | --- |
| `tar@7.5.24` | `pacote@22.0.1` | **shipped** extension installer worker (server, Desktop-embedded server, standalone server) |
| `tar@7.5.24` | `node-gyp@13.1.0` (`@npmcli/run-script` via arborist), `node-gyp@12.4.0` (`@electron/rebuild`) | native-module header download at build time |
| `tar@7.5.24` | `app-builder-lib@26.18.1` | `electron-builder` packaging |
| `glob@7.2.3` | `@electron/asar@3.4.1` (exact pin in `app-builder-lib`), `rimraf@2.6.3` (`temp` ← `electron-winstaller`) | `electron-builder` packaging |

`tar@8` is a full rewrite. It uses promises and web streams, has no Node-stream
`Unpack`/`Pack`, and its `extract()`/`create()` take `input`/`file` and return a promise
or a `ReadableStream`. `glob@9+` dropped the callback API. No upstream release of these
consumers accepts the fixed majors (see proposal).

GitHub's dependency graph and Dependabot read `package-lock.json`. npm 12's native
`patchedDependencies` was tried first. It works, but it rewrites the lockfile as
`lockfileVersion: 4`, which Dependabot does not read (dependabot/dependabot-core#16618),
and Dependabot updates of patched packages fail (#16634). If the lockfile went
unread, alerts would close for the wrong reason and new advisories would not be
reported.

Boundary crossed: the extension installer's untrusted-archive extraction (ADR-0011 trust
boundary, ADR-0080 installer). The renderer, protocol, and project/terminal-session
boundaries are untouched.

## Goals / Non-Goals

**Goals:**

- `npm audit` reports 0 vulnerabilities, and Dependabot's `tar`/`glob` alerts close
  because it reads a v3 lockfile with the fixed versions.
- The installer keeps its extraction behaviour (gitignore→npmignore rename, link
  entries dropped, mode normalization, owner ignored, `strip: 1`), keeps its integrity
  verification, and gains tar@8's path containment.
- Packaging (`electron-builder`, `@electron/rebuild`, asar, Squirrel) keeps working.
- An upstream bump of a patched package, or a missing or mismatched patch, fails the
  install loudly. The vulnerable versions cannot come back unnoticed.

**Non-Goals:**

- Upgrading `electron-builder` to 27 alpha or `@electron/asar` to 4 (ESM, alpha).
- Replacing `pacote`/`@npmcli/arborist` in the installer (ADR-0080 stands).
- Making hostile registry tarballs fail closed. npm skips refused entries with a
  warning, and so does the installer. Uploaded archives already fail closed at
  inspection ("Archive inspection fails closed").

## Decisions

### D1. Force the fixed majors with `overrides`

Root `overrides`: `"tar": "8.1.3"` (replacing `"tar@7": "7.5.24"`), and
`"glob@7 - 14.0.6": "14.0.7"` (widening the existing `glob@9 - 14.0.6` rule).
`server-core` declares `tar: ^8.1.3`. The lockfile stays `lockfileVersion: 3`.

Alternatives rejected:

- *Wait for upstream*: no release accepts tar@8 and there's no date.
- *`electron-builder@27.0.0-alpha.16`*: still pins `tar ^7.5.7`; fixes glob only, and
  moves release packaging onto an alpha.
- *A tar@7-compatible shim aliased in*: it would re-implement tar@7's Node-stream
  `Unpack`/`Pack` on tar@8, which is a far larger surface than five call sites.

### D2. A strict repo-owned patcher, not npm `patchedDependencies` or `patch-package`

`scripts/apply-dependency-patches.mjs` runs from the root `postinstall`, after
`ensure-node-pty-helper-mode.mjs`. AGENTS.md already requires installs with scripts
enabled. The script:

- reads `patches/**/<name>@<version>.patch` (scoped names live under
  `patches/@scope/`);
- finds every installed copy from the v3 lockfile's `packages` map (by package name,
  so aliases count) and patches each copy whose version matches;
- fails the install if `patches/` is missing, if a patch matches no installed copy
  (an upstream bump made it stale), if a patched file or its real directory is not
  under the package directory, or if a hunk's context doesn't match exactly (no
  fuzz);
- is idempotent: a file whose hunks are already in their patched form is left alone,
  so re-running `npm install` or the script is safe;
- needs no `patch` or `git` binary, so it works in `node:*-slim` images.

Rejected: npm `patchedDependencies` (lockfile v4, see Context); `patch-package` (an
extra dependency with fuzzy application and its own lockfile assumptions).

Dependabot sees the real versions. A Dependabot bump of a patched package fails CI at
`npm ci` until the patch is ported or dropped, which is the desired signal.

### D3. The patches and what each one keeps

- **pacote `fetcher.js` `#extract`**: `tar.x({ ...#tarxOptions, input: drain(tarball) })`.
  tar@8 calls `filter` in its parser before the path checks and `strip`, so pacote's
  in-place `entry.path`/`entry.mode` rewrites and its `Link$` drop work unchanged.
  `drain()` is a plain function. It attaches persistent `'error'`, `'end'` and
  `'close'` listeners to the Minipass stream **synchronously**, before the `'data'`
  listener that starts the flow, because Minipass's async iterator removes its own
  listener between chunks and an unhandled `'error'` would crash the worker. A
  `'close'` without an end is an error, so a destroyed stream cannot hang the read.
  It returns an async iterator that yields every chunk, rethrows a recorded error,
  and in `return()` reads the rest of the stream. tar@8 calls `return()` on its input at
  end-of-archive, and pacote's `ssri` stream verifies integrity only at its end, so
  without draining, the check would never run. An `EINTEGRITY` raised there rejects
  `return()`, which tar@8 turns into a fatal extraction error.
- **pacote `dir.js` / `tar-create-options.js`** (directory packing; `pacote.tarball.file`):
  wrap `tar.c()` with `Readable.fromWeb`. tar@7 used `filter` for bin modes and
  `onWriteEntry` to swap the stat of `package.json`; both move to tar@8's
  `onWriteEntry`, which may change `mode`, `body` and `size` before the header is
  written. Its path does not yet have the `package/` prefix, so the bin check adds it,
  which is what `isPackageBin` expects. The stripped `package.json` is an in-memory
  body. A `package.json` that the packer sees as a hard link to an earlier file is
  written as the stripped file, as tar@7's `nlink = 1` did.
- **node-gyp `install.js`** (13.1.0 and 12.4.0, identical code): the streamed header
  download becomes `Promise.all([pipeline(res.body, shaSum), extract({ input:
  drain(shaSum) })])`, with the same `drain()`, so the SHA-256 checked against
  `SHASUMS256.txt` covers every byte. A failed extraction destroys the hash stream,
  so the download does not wait on a reader that has gone. The `tarPath` branch already used
  `extract({ file })`.
- **@electron/asar 3.4.1 `crawlfs.js`**: `glob(dir, { windowsPathsNoEscape: true,
  ...options })` then `.sort()`. That's glob@7's default order, and it matches
  `@electron/asar@4`'s crawl.
- **rimraf 2.6.3**: `glob.glob(...).then` and `glob.globSync`. On Windows,
  `windowsPathsNoEscape` is passed to `hasMagic`, `glob` and `globSync`, because glob@7
  treated `\` as a separator there and glob@14 treats it as an escape.
- **app-builder-lib**: no patch. `create({ file, ... }, [dir])` and
  `extract({ file, cwd, strip })` are tar@8's promise forms with the same options.

Spiked before this design (with npm-native patches carrying the same diffs): pack and
extract round trip (bin `0711`, `patchedDependencies` stripped). A wrong integrity
gives `EINTEGRITY`. Both node-gyp copies download and verify Node 24.15.0 headers.
rimraf and asar work. The installer suites pass 51/51 (3 skipped).

### D4. Every install sees the patches, and none needs an unpatched node-gyp

npm runs every dependency's lifecycle scripts before the root `postinstall`. On
Linux node-pty has no prebuilt binary, so its `install` script runs
`node-gyp rebuild` through the root `node_modules/.bin/node-gyp` (node-gyp 12.4.0)
before it is patched. If that node-gyp has to download Node headers it fails
against tar@8 (`extract needs input or file`). So every Linux install gives it
local headers: the Dockerfiles set `npm_config_nodedir` from
`scripts/node-build-header-prefix.mjs` (the official `node` images ship verified
headers), as `Dockerfile.linux-floor` and `scripts/install-ci-dependencies.sh`
already did. When CI has no matching local headers, that script first fetches them
into node-gyp's cache with npm's own bundled node-gyp (same `installVersion`), so
the repository's copy finds them and downloads nothing. AGENTS.md tells a Linux
developer to install the same way.


The four Docker builds that copy manifests before `npm ci` (`Dockerfile`,
`Dockerfile.e2e-base`, `Dockerfile.linux-floor`, `apps/terminay-server/Dockerfile`)
also copy `patches` and `scripts/apply-dependency-patches.mjs`. The E2E base-image key
is derived from the base Dockerfile's COPY sources. It now expands a directory source
recursively into its files, sorted and resolved relative to the Dockerfile's
directory, so adding, removing or editing a patch changes the key. The existing
contract assertion ("the base image key covers every file the base Dockerfile
copies") is updated to accept a directory source when the key covers every file
under it. A new test in `scripts/e2e-container-contract.test.mjs`, which runs in the
`spec-checks` CI job, checks that every Dockerfile that copies `package-lock.json` and
runs `npm ci` (found from the tracked files) also copies `patches`, the patch
script and the header-prefix script, and installs with `npm_config_nodedir`.

### D5. Guards against regressions

- `scripts/tar-glob-floor.test.mjs`, modelled on `cross-spawn-floor.test.mjs` and run
  by `test:release-evidence` (which runs on every pull request): every `tar` in the
  lockfile is `>= 8.0.2` and every `glob` is `>= 14.0.6`.
- `scripts/apply-dependency-patches.test.mjs`, added to `test:release-evidence`,
  covers application, idempotency, stale-patch failure, context mismatch, path escape,
  and scoped names.
- Installer tests in server-core `npm-client.test.mjs` drive the real worker with
  crafted archives:
  - containment: traversal, absolute, sibling, symlink and hard-link entries;
  - integrity: the worker's `install` operation with a lock whose integrity doesn't
    match the archive bytes, which exercises `drain()` past the client's own lock
    validation.
- A packaging check (`scripts/patched-build-tools.test.mjs`) runs patched rimraf
  (sync and async glob), `asar.createPackage`, and both patched node-gyp copies
  downloading headers from a local server with a good and a bad checksum. No PR CI
  lane runs the Windows-only Squirrel chain, and CI gives node-gyp local headers.

## Risks / Trade-offs

- [The patches diverge from upstream and must be carried until upstream adopts the
  majors] → They are small, exact-context diffs, and the patcher fails the install
  when a pinned version moves. ADR-0185 asks for each one to be dropped once upstream
  supports the major.
- [An install with `--ignore-scripts` skips the patcher] → AGENTS.md already forbids
  it, because node-pty needs the same postinstall. An unpatched pacote fails loudly
  (`dest.on is not a function`) rather than extracting insecurely.
- [tar@8 extraction is stricter] → That's the fix. pacote already drops link entries.
- [Draining after a failed extraction keeps downloading] → For pacote, the download
  is bounded by the worker deadline. For node-gyp it's the Node headers tarball, a few
  MB, and it's what tar@7's pipe did too.
- [A Linux install without local headers and without a cached download fails] →
  Official Node distributions ship the headers, and the Dockerfiles, CI and AGENTS.md
  all point node-gyp at them. The failure is loud, at `npm ci`.
- [Coverage gaps] → No PR CI lane runs the Windows-only `rimraf@2.6.3` chain or
  `app-builder-lib`'s `.tar.*` targets (Terminay builds dmg/zip/AppImage/nsis). The
  packaging check covers rimraf, asar and node-gyp's header download, and the macOS
  packaged smoke covers asar.

## Migration Plan

Single PR. Rollback is a revert, which restores the `tar@7` override and removes
`patches/` and the patcher. No persisted data or protocol changes.

## Open Questions

- None blocking. ADR-0080 stays in force. ADR-0185 records how a breaking-major
  security fix is adopted before upstream, and ends the `build-dependency-advisories`
  exception.
