## 1. Reproduce

- [x] 1.1 Reproduce the issue: `scripts/file-viewer-save-through-symlink.test.mjs` saves through a symlink with `FileBufferService.saveFile` and fails on unchanged `main` because the link becomes a regular file (recorded output)
- [x] 1.2 Prove the live save path: `packages/server-core/test/file-save-through-symlink.test.mjs` saves through a symlink via `ServerFileAdapter` on real disk and refuses dangling and out-of-project links; verify it passes with `node --test --test-force-exit --test-timeout=120000 packages/server-core/test/file-save-through-symlink.test.mjs` after building server-core

## 2. Remove the dead Desktop file IPC surface

- [x] 2.1 Confirm no caller of any `file:*` channel exists: `grep -rn "file:get-info\|file:read-\|file:save\|file:watch\|file:unwatch\|file:get-" --include=*.ts --include=*.tsx --include=*.mjs src electron packages apps extensions e2e scripts` lists only the handler module and its provenance test
- [x] 2.2 Delete `electron/fileViewer/ipc.ts`, `fileWatchService.ts` and `gitDiffService.ts`, and their construction, registration and disposal in `electron/main.ts`; verify `tsc` passes
- [x] 2.3 Reduce `FileBufferService` to the sparse save and its helpers; verify `tsc` passes and `node --test --test-force-exit --test-timeout=120000 scripts/file-viewer-performant.test.mjs` passes
- [x] 2.4 Delete the repro test from 1.1, since the code it exercises is gone; verify the file is absent

## 3. Tests

- [x] 3.1 Trim tests of deleted code from `scripts/file-viewer-performant.test.mjs`, `scripts/file-viewer-diff.test.mjs`, `scripts/file-viewer-shared-client.test.mjs` and `scripts/trusted-ipc-sender.test.mjs`, delete `scripts/git-worktree-status.test.mjs` and its `package.json` script; verify each remaining file passes under bounded `node --test`

- [x] 3.2 Add `scripts/desktop-no-file-ipc.test.mjs` to `test:security-boundaries` (run by `npm run smoke` in CI) asserting no `electron/` source registers a `file:*` IPC channel; verify it fails against `origin/main`'s `electron/` and passes on the branch

## 4. Checks

- [x] 4.1 Verify `npm run lint`, `npx tsc -p . --noEmit` (root) and `openspec validate --all` pass
