## Why

Installing an extension can write files outside its install directory, or let a
crafted package forge files or exhaust memory. The extension installer extracts
untrusted packages, including archives users upload, with `tar@7.5.24`, which has
open symlink-escape, PAX-forgery and memory-exhaustion advisories. The release
toolchain carries the same `tar` and a vulnerable `glob`. GitHub still shows 21 open
Dependabot alerts and `npm audit` reports 13 (7 high), because #921 deferred `tar` and
`glob` under a time-boxed exception to ADR-0080. The maintainer asked for every
remaining alert to be fixed by moving to the fixed majors and adapting our code.

The only fixed releases are `tar@8.0.2+` and `glob@14.0.6+`. Both are breaking majors,
and no upstream release of `pacote`, `node-gyp`, `app-builder-lib`, `@electron/asar` or
`rimraf@2` accepts them yet (checked 2026-12-06: `pacote@22.0.2` → `tar ^7.4.3`;
`node-gyp@13.1.0` → `tar ^7.5.7`; `app-builder-lib@27.0.0-alpha.16` → `tar ^7.5.7`), so
we can't wait for upstream.

## What Changes

- Force every `tar` in the tree to `8.1.3` and every `glob` from 7 to 14.0.6 to `14.0.7`
  through root `overrides`. Raise `@terminay/server-core`'s own `tar` range to
  `^8.1.3`. `npm audit` then reports 0 vulnerabilities, and `package-lock.json` stays
  `lockfileVersion: 3`, which GitHub's dependency graph and Dependabot read.
- Adapt the upstream callers that rely on the tar@7 or glob@7 API with patches under
  `patches/<name>@<version>.patch`. A strict, repo-owned postinstall step
  (`scripts/apply-dependency-patches.mjs`) applies them to every installed copy
  during `npm ci`. npm's own `patchedDependencies` is not used, because it rewrites the
  lockfile as `lockfileVersion: 4`, which Dependabot does not read
  (dependabot/dependabot-core#16618, #16634). The patches:
  - `pacote@22.0.1`: extraction uses tar@8's `extract({ input })`, keeps a
    persistent error listener on the tarball stream, and still reads the whole
    tarball so its integrity check always runs. Packing turns tar@8's web stream into
    a Node stream, and the package-bin mode and `patchedDependencies` stripping move to
    `onWriteEntry`.
  - `node-gyp@13.1.0` and `node-gyp@12.4.0`: the streamed header download extracts
    with `extract({ input })` and still hashes every byte for its SHASUMS check.
  - `@electron/asar@3.4.1`: crawl with glob@14's promise API, sorted the way glob@7
    sorted, the same way `@electron/asar@4` does.
  - `rimraf@2.6.3`: use glob@14's `glob()` promise and `globSync()`, treating `\` as a
    separator on Windows.
  - `app-builder-lib` needs no patch: it already calls tar's promise forms with `file`.
- Make every Docker build that runs `npm ci` copy `patches/` and the patch script
  (`Dockerfile`, `Dockerfile.e2e-base`, `Dockerfile.linux-floor`,
  `apps/terminay-server/Dockerfile`), and count the patch files in the E2E base-image
  key.
- Add regression guards:
  - a lockfile floor test (`tar >= 8.0.2`, `glob >= 14.0.6`);
  - a Docker contract test that every `npm ci` build copies the patches;
  - patcher tests;
  - installer tests showing that a hostile archive can't write outside its package
    directory and that a tarball failing its integrity check is rejected.
- End the time-boxed ADR-0080 exception recorded by the archived
  `build-dependency-advisories` change, and close #785.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `extension-platform`: the installer's archive extraction gets an explicit contract.
  It never writes outside the package's directory, never makes a link, and rejects any
  package whose bytes fail the integrity check.
- `pull-request-ci`: the dependency patches applied during install count as base-image
  inputs, alongside the lockfile and manifests.

## Impact

- Root `package.json` (`overrides`, `postinstall`), `package-lock.json` (still v3),
  `packages/server-core/package.json`, a new `patches/` directory, and
  `scripts/apply-dependency-patches.mjs`.
- Shipped code: the extension installer's `pacote` extraction path (server, Desktop
  embedded server, standalone server). Build tooling: `node-gyp` header downloads
  (`@electron/rebuild`, `@npmcli/run-script`), `@electron/asar` and `rimraf` inside
  `electron-builder`.
- Dockerfiles that install dependencies, plus `scripts/e2e-base-image-key.mjs`.
- No protocol, renderer or UI change.
