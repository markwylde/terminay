## 1. Reproduce

- [x] 1.1 Add `scripts/file-save-keeps-mode.test.mjs`, driving the Desktop-embedded server's real file save and create; on unchanged code it fails with mode `600 !== 755` and `ENAMETOOLONG`. Verified by running it before the fix.
- [x] 1.2 Add `apps/terminay-server/test/standalone-file-save-mode.test.mjs`, driving a real standalone server; on unchanged code it fails the same two ways. Verified by running it before the fix.
- [x] 1.3 Extend both tests: assert a created file's mode is `0o666 & ~umask`, a 4755 file saves as 0755, skip mode assertions on Windows, and drop the unused `systemShellProfiles` helper. Verified by both tests passing after the fix.

## 2. Shared helper

- [x] 2.1 Add `packages/server-core/src/fileService/atomicFileWrite.ts` with `atomicTemporaryPath` and `writeFileAtomically` as design decisions 2–5 describe, export it from `fileService/index.ts` and from `packages/server-core/src/index.ts`. Verified by `packages/server-core/test/atomic-file-write.test.mjs` under an explicit umask 022: mode kept (0755, 0664), setuid dropped, fixed `mode` option, new-file mode, 255-byte name, temporary name length, temporary file owner-only while written (observed through the signal hook), non-ENOENT stat failure, directory and FIFO targets fail before writing, abort before the rename leaves the target and no temporary file.
- [x] 2.2 Sparse save: create the temporary file 0600 and apply `mode & 0o777` with `FileHandle.chmod` before `sync`. Verified by `atomic-file-write.test.mjs`: a 0664 file stays 0664 under umask 022 and a 7755 file becomes 0755.

## 3. Hosts

- [x] 3.1 Make the embedded `atomicWrite` in `electron/serverTerminalAuthority.ts` call the helper, keeping the `atomicWrite: async (` signature `scripts/task16-embedded-file-mutations.test.mjs` checks. Verified by 1.1 and that test passing.
- [x] 3.2 Make the standalone `atomicWrite` in `apps/terminay-server/src/cli.ts` call the helper. Verified by 1.2 passing.
- [x] 3.3 Make `savePreviewDownload` and `saveImportExportBundle` in `electron/main.ts` use the helper, the bundle with `mode: 0o600`. Verified by typecheck and a new test in `scripts/security-privilege-boundary.test.mjs` that both handlers call `writeFileAtomically`, the bundle with `mode: 0o600`, and that no temporary name in `electron/main.ts` embeds a destination's base name.
- [x] 3.4 Make the real-disk test storages in `packages/server-core/test/file-save-through-symlink.test.mjs` and `packages/server-core/test/file-save-external-change.test.mjs` use the helper, so they mirror the hosts. Verified by both suites passing.

## 4. Specs, wiring and checks

- [x] 4.1 Sync the change's delta specs into `openspec/specs/` (`openspec-sync-specs`) so `scripts/spec-coverage.mjs` knows the new requirements. Verified by `node scripts/spec-coverage.mjs` passing.
- [x] 4.2 Add `scripts/file-save-keeps-mode.test.mjs` to `test:scripts:built` in `package.json`. Verified by `scripts/script-test-reachability.test.mjs`.
- [x] 4.3 Tag tests with `// @covers file-viewer: Saving keeps the file's mode`, `// @covers file-viewer: A save never widens who can read the file` and `// @covers file-explorer-and-folder-tabs: Creating a file works for every name and gets the default mode`. Verified by `node scripts/spec-coverage.mjs`.
- [x] 4.4 Build workspace dependencies, then run lint, typecheck, the server-core and standalone server suites, `scripts/file-save-keeps-mode.test.mjs`, `scripts/task16-embedded-file-mutations.test.mjs`, `scripts/security-privilege-boundary.test.mjs`, `scripts/file-viewer-performant.test.mjs`, and `openspec validate save-keeps-file-mode --strict`. Verified by all passing.

## 5. Review follow-ups

- [x] 5.1 Cap group bits at the old other bits when the replacement's group differs (`keptPermissionBits`), in the helper and the sparse save. Verified by `atomic-file-write.test.mjs`.
- [x] 5.2 Treat `EPERM` from `fchmod` of a just-created temporary file as a filesystem that cannot hold the mode (FAT/exFAT), so those saves keep working. Verified by `atomic-file-write.test.mjs`.
- [x] 5.3 State in ADR-0204 that Desktop's streamed host save is outside the decision. Verified by `openspec validate save-keeps-file-mode --strict`.
- [x] 5.4 Fold in the Antigravity code review: explicit umask in both host tests, sparse-save special bits and FIFO target tests, an abort check after the stat, and a read-only temporary file made writable before cleanup. Verified by the suites in 4.4.
