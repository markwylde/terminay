## 1. Reproduce

- [x] 1.1 Add `scripts/file-explorer-toggle-stability.test.mjs`: the real hook and tree against a file system the test edits. Verified: on unchanged code every case fails; one toggle re-opens all four watches, a refresh draws three "Loading…" lines, and a deleted folder reports `requested file resource is unavailable`.

## 2. Fix

- [x] 2.1 Add `src/workspace/explorerDirectories.ts` and `src/workspace/directoryWatches.ts`, and have `useFileExplorerController.ts` reconcile watches against the directories on screen. Verified: the toggle, collapsed-folder and replaced-folder cases of 1.1 pass.
- [x] 2.2 Answer `not_found` below the root by reading the parent. Verified: the deleted, just-deleted, still-listed and missing-root cases of 1.1 pass.
- [x] 2.3 Draw the loading line only for a folder with no rows, and only after 300ms. Verified: the reload case of 1.1 passes; `npm run check:ui` passes.

## 3. Spec and tests

- [x] 3.1 Sync the delta into `openspec/specs/file-explorer-and-folder-tabs/spec.md` and tag the tests. Verified: `openspec validate explorer-toggle-touches-one-folder --strict` and `node scripts/spec-coverage.mjs` exit 0.
- [x] 3.2 Update `scripts/file-explorer-watch-cleanup.test.mjs` and the two source guards for the new lifecycle, and register the new test in `test:scripts:browser`. Verified: those suites and `scripts/script-test-reachability.test.mjs` pass.
- [x] 3.3 Add an end-to-end case to `e2e/file-explorer-sidebar.spec.ts` that deletes and replaces expanded folders on disk. Verified: `npm run test:e2e -- e2e/file-explorer-sidebar.spec.ts e2e/file-explorer-touch.spec.ts` exits 0.

## 4. Pull request and CI

- [ ] 4.1 Commit, push to `origin` and open the pull request. Verify: the pull request is listed with the expected head.
- [ ] 4.2 Read back every status on the head SHA. Verify: each is `success` or `skipped`.
