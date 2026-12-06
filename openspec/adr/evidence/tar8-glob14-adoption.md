# Adopting tar@8 and glob@14 ahead of upstream

Date: 2026-12-06
Issue: markwylde/terminay#785
Supports: ADR-0185

## Upstream state (2026-12-06)

| Package | Latest | tar / glob range |
| --- | --- | --- |
| `pacote` | 22.0.2 | `tar ^7.4.3` |
| `node-gyp` | 13.1.0 | `tar ^7.5.7` |
| `@electron/rebuild` | 4.2.1 | `node-gyp ^12.2.0` |
| `app-builder-lib` | 26.18.1 (`next` 27.0.0-alpha.16) | `tar ^7.5.7`; `@electron/asar` 3.4.1 (`next`: `^4.3.2`) |
| `electron-winstaller` | 5.4.4 | `@electron/asar ^3.2.1`, `temp ^0.9.0` → `rimraf ~2.6.2` → `glob ^7` |

The fixed releases are `tar >= 8.0.2` (latest 8.1.3) and `glob >= 14.0.6` (14.0.7 on
`v14-legacy`).

## Audit

`npm audit` on `origin/main` @ `44bc3b1d`, installed with `npm ci` on npm 12.2.1:

- Before: 13 vulnerabilities (6 moderate, 7 high), all `tar <=8.0.1` and
  `glob <=14.0.5` chains.
- With `"tar": "8.1.3"` and `"glob@7 - 14.0.6": "14.0.7"` overrides: `found 0
  vulnerabilities`.

## Breakage without patches, and the spike with patches

tar@8 is promise/web-stream based. `tar.x()` with no `file` returns a promise, not a
writable stream, so pacote's `tarball.pipe(tar.x(...))` fails (`dest.on is not a
function`). The same applies to node-gyp's `pipeline(res.body, shaSum, tar.extract())`,
pacote's `tar.c(...).pipe()`, `@electron/asar@3`'s `promisify(glob)` and rimraf 2's
`glob(p, opts, cb)`.

## npm's native patches move the lockfile to v4

The first spike used npm 12's `npm patch` and `patchedDependencies`. It works, but npm
then writes `package-lock.json` as `lockfileVersion: 4` with `patched` entries, and
keeps that version on later installs. Dependabot does not read v4 lockfiles
(dependabot/dependabot-core#16618) and fails to update patched packages (#16634), so
its alerts would close because the lockfile went unread, not because the versions
were fixed. The same diffs are therefore applied by `scripts/apply-dependency-patches.mjs`
from the root `postinstall`, and the lockfile stays `lockfileVersion: 3` with no
`patched` entries.

## With the patches applied

`npm ci` from clean reports each patch applied (`@electron/asar` 1 copy, `node-gyp`
12.4.0 and 13.1.0 one copy each, `pacote` 3 files, `rimraf` 1 copy). A second run
reports every copy already patched. `npm audit`: `found 0 vulnerabilities`;
`npm ls tar glob --all` shows only `tar@8.1.3` and `glob@14.0.7`.

- pacote pack and extract round trip: bin file mode executable, `patchedDependencies`
  stripped from the packed manifest, `.gitignore` installed as `.npmignore`.
- Installer integrity: the worker's `install` operation, reading an archive whose bytes
  differ from the locked integrity, fails with `EINTEGRITY`. The test archive carries
  1 MiB after its end-of-archive marker, and with `drain()`'s final read removed the
  tampered archive installs, so the test covers the drain. Without a cache miss the
  install reuses the bytes the lock step cached by integrity.
- A tarball stream that fails before its first chunk (a missing file) rejects the
  extraction with `ENOENT`. With `drain()`'s `'error'` listener removed the process
  fails instead.
- Hostile uploaded archive (traversal, absolute, sibling-package, outward symlink,
  write through the symlink, hard link to a file outside, hard link inside): nothing
  is created outside the stage and work directories or in a sibling package, no link
  is created, and the outside file keeps one link.
- `node-gyp install --target=24.15.0` succeeds through both patched copies (12.4.0 and
  13.1.0) against nodejs.org, with checksums verified against `SHASUMS256.txt`. The
  packaging check repeats this offline against a local server, and a wrong checksum
  fails the install.
- `scripts/patched-build-tools.test.mjs`: rimraf sync and async glob deletion,
  `@electron/asar` `createPackage` with sorted entries, and the node-gyp checks pass.
- A packed directory strips `patchedDependencies` from its manifest, including when
  `package.json` is hard-linked to a file that sorts before it.

## Native builds run before the postinstall

npm runs dependency lifecycle scripts before the root `postinstall`. On Linux,
node-pty has no prebuilt binary and runs `node-gyp rebuild` through the root
`node_modules/.bin/node-gyp` (12.4.0), still unpatched. A Docker build of
`apps/terminay-server/Dockerfile` through `npm ci` on `node:24.15.0-bookworm-slim`
fails with `gyp ERR! stack TypeError: extract needs input or file` when node-gyp
must download headers. With `npm_config_nodedir` set from
`scripts/node-build-header-prefix.mjs` (the image ships matching headers at
`/usr/local`), the same build installs, applies every patch, and resolves only
`tar@8.1.3` and `glob@14.0.7`.

- server-core suite: 3351 tests, 3316 pass, 35 skipped, 0 fail.
- `npm run test:release-evidence`, run part by part with a clean environment: 183
  pass, 1 fail. The failure is the packed-server test in `test:standalone-artifact`,
  whose cleanup races a desktop session the packed server starts on this host
  (`ENOTEMPTY` under `data/desktop`); it fails the same way on `origin/main`
  (`200546f3`). `scripts/e2e-container-contract.test.mjs` 14/14,
  `scripts/ghcr-image.test.mjs` 15/15, `apps/terminay-server/test/docker-contract.test.mjs`
  1/1, `npm run lint` clean.
