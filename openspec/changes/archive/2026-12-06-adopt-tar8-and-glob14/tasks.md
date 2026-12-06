## 1. Force the fixed majors

- [x] 1.1 In root `package.json` `overrides`, replace `"tar@7": "7.5.24"` with `"tar": "8.1.3"` and widen `"glob@9 - 14.0.6"` to `"glob@7 - 14.0.6": "14.0.7"`; set `packages/server-core` `tar` to `^8.1.3`; remove any `patchedDependencies`. Verify: `npm ls tar glob --all` shows only `tar@8.1.3` and `glob@14.0.7`.
- [x] 1.2 Regenerate `package-lock.json` with npm 12.2.1. Verify: `lockfileVersion` is `3`, no entry has a `patched` field, and `npm audit` reports `found 0 vulnerabilities`.

## 2. Repository patcher (ADR-0185)

- [x] 2.1 Add `scripts/apply-dependency-patches.mjs` (exact-context unified-diff application, every installed copy found by package name in the v3 lockfile, fails on stale, unappliable or escaping patches, idempotent, no external binaries). Chain it after `ensure-node-pty-helper-mode.mjs` in the root `postinstall`. Verify: `scripts/apply-dependency-patches.test.mjs` covers apply, re-apply no-op, stale patch, context mismatch, `..` path, and a scoped name, and passes.
- [x] 2.2 Add `scripts/apply-dependency-patches.test.mjs` and `scripts/tar-glob-floor.test.mjs` (every lockfile `tar >= 8.0.2`, `glob >= 14.0.6`, matched by package name) to `test:release-evidence`. Verify: both pass; the floor test fails against the `origin/main` lockfile.

## 3. The patches

- [x] 3.1 `patches/pacote@22.0.1.patch`: `#extract` uses `tar.x({ ..., input: drain(tarball) })`, and `drain()` attaches a persistent `'error'` listener synchronously; `dir.js` wraps `tar.c()` in `Readable.fromWeb`; bin mode and the `patchedDependencies` strip move to `onWriteEntry`. Verify: tests in 5.1–5.4 pass, and a stream error before the first read rejects extraction instead of crashing (5.3).
- [x] 3.2 `patches/node-gyp@13.1.0.patch` and `patches/node-gyp@12.4.0.patch`: the streamed header download hashes and extracts every byte through the same `drain()`. Verify: `node <each node-gyp>/bin/node-gyp.js install --devdir=<tmp> --target=24.15.0` prints `gyp info ok` with the headers present (recorded in the evidence).
- [x] 3.3 `patches/@electron/asar@3.4.1.patch` (glob@14 promise, `windowsPathsNoEscape`, sorted) and `patches/rimraf@2.6.3.patch` (`glob.glob(...).then`, `glob.globSync`, `windowsPathsNoEscape` on Windows for `hasMagic`, `glob` and `globSync`). Verify: `scripts/patched-build-tools.test.mjs` runs rimraf sync and async glob deletion and `asar.createPackage` (sorted entries) and passes.
- [x] 3.4 Run `npm ci` from clean. Verify: the postinstall reports each patch applied to its copies (pacote 1, node-gyp 2, asar 1, rimraf 1), and a second `node scripts/apply-dependency-patches.mjs` reports every file already patched.

## 4. Every install sees the patches

- [x] 4.1 Add `COPY patches patches` and `COPY scripts/apply-dependency-patches.mjs ...` (with each file's existing `--chown` form) before `npm ci` in `Dockerfile`, `Dockerfile.e2e-base`, `Dockerfile.linux-floor` and `apps/terminay-server/Dockerfile`. Verify: the contract test in 4.3 passes, as do `scripts/ghcr-image.test.mjs` and `apps/terminay-server/test/docker-contract.test.mjs`.
- [x] 4.2 Make `scripts/e2e-base-image-key.mjs` expand a directory COPY source recursively (relative to the Dockerfile's directory) into sorted files, and update the existing "covers every file the base Dockerfile copies" assertion to accept a directory source covered by its files. Verify: a new test shows every `patches/**` file, including `patches/@electron/...`, is an input, and that adding or changing a patch changes the key.
- [x] 4.3 In `scripts/e2e-container-contract.test.mjs` (run by the `spec-checks` CI job), add a test that every Dockerfile that copies `package-lock.json` and runs `npm ci` also copies `patches` and the patch script. Verify: it passes, and fails with the COPY line removed.

- [x] 4.4 Make every Linux install give node-pty's source build local Node headers, because it runs before the postinstall patches node-gyp: the three Dockerfiles without it set `npm_config_nodedir` from `scripts/node-build-header-prefix.mjs`, `scripts/install-ci-dependencies.sh` prefetches headers with npm's own node-gyp when none match, and AGENTS.md says so. Verify: a Docker build of `apps/terminay-server/Dockerfile` through `npm ci` succeeds, fails with `extract needs input or file` without `npm_config_nodedir`, and the 4.3 test checks every tracked Dockerfile that runs `npm ci`.

## 5. Installer tests for the specified behaviour

- [x] 5.1 `packages/server-core/test/npm-client.test.mjs`: the real worker materializes an uploaded archive with crafted traversal, absolute, sibling-package, outward-symlink, through-symlink and hard-link entries. Nothing is created outside the package directory: nothing in the test root outside the stage and work directories, and nothing in a sibling package. No link is created. Verify: the test passes.
- [x] 5.2 Same file: the worker's `install` operation, given a lock whose integrity for the archive doesn't match its bytes, fails with an integrity error and installs nothing. Verify: the test passes, and fails if `drain()`'s end-of-stream read is removed.
- [x] 5.3 Same file, or a pacote-level test: a tarball stream that errors before the first chunk rejects extraction rather than crashing the process. Verify: the test passes.
- [x] 5.4 Same file: a well-formed archive with a declared bin and a `.gitignore` extracts with its content; on POSIX the bin file is owner-executable, and `.gitignore` is installed as `.npmignore`. Verify: the test passes.

- [x] 5.5 Same file: a packed directory strips `patchedDependencies` from its manifest, also when `package.json` is hard-linked to a file that sorts before it. Verify: the test passes, and fails without the hard-link handling.

## 6. Regression runs and evidence

- [x] 6.1 Build and run the full server-core suite (`npx turbo run build --filter=@terminay/server-core...`, then the bounded `node --test` command). Verify: 0 failures.
- [x] 6.2 Run `npm run test:release-evidence`, `scripts/e2e-container-contract.test.mjs`, `scripts/ghcr-image.test.mjs`, `apps/terminay-server/test/docker-contract.test.mjs`, `npm run lint` and `openspec validate --all`. Verify: all pass. Any failure must also fail on `origin/main`, checked by rerunning there, and is listed in the PR.
- [x] 6.3 Update `openspec/adr/evidence/tar8-glob14-adoption.md` with the patcher, the lockfile-v4 finding, the final audit and the test results. Verify: ADR-0185 links to it and it matches the final numbers.

## 7. Ship

- [x] 7.1 Archive the change so the deltas fold into `extension-platform` and `pull-request-ci`, before opening the PR. Verify: `openspec validate --all` passes after the archive.
- [ ] 7.2 Open the PR on Gitea with "Closes #785", and include before/after `npm audit` output under "Reproduction". Verify: the PR exists and its body has both audits.
- [ ] 7.3 Get every CI status on the final head SHA green. Verify: every status is `success` or `skipped`.
