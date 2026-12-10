## 1. Reproduce

- [x] 1.1 Add `apps/terminay-server/test/standalone-file-git-diff.test.mjs`: a standalone server on a Git repository answers `file.get-git-diff` for a modified tracked file, refuses a path outside the project, and serves `file.mutation-revision` and `file.save-sparse`. Verify: on unchanged code it fails with `unknown operation file.get-git-diff`.

## 2. Shared server-core operations

- [x] 2.1 Move the sparse writer to `packages/server-core/src/fileService/sparseSave.ts` and make `electron/fileViewer/fileBufferService.ts` delegate to it. Verify: after `npx turbo run build --filter=@terminay/server-core...`, `npm run test:file-viewer-performant` passes.
- [x] 2.2 Add `ServerFileGitAdapter` (`packages/server-core/src/fileService/gitAdapter.ts`) with the three handlers, the project/folder scope logic, scope and project-claim checks, the shared writer as default, and a regular-file check for absolute diff paths; export it. Verify: `packages/server-core/test/file-git-adapter.test.mjs` covers read/write scope, a foreign project claim, a missing project id on sparse save, a root other than the named project's, and a stale revision.
- [x] 2.3 Send `projectId` with `file.save-sparse` from `FileViewerClient` and FilePanel, and require it on the server. Verify: `packages/client-core/test/file-viewer.test.mjs` passes with the new payload.
- [x] 2.4 Register the adapter in `electron/serverTerminalAuthority.ts` in place of its private handlers. Verify: `scripts/server-terminal-authority-folders.test.mjs` passes.
- [x] 2.5 Register the adapter in `apps/terminay-server/src/cli.ts`. Verify: the test from 1.1 passes.
- [x] 2.6 Extend the standalone test to check that every operation in `FILE_VIEWER_OPERATIONS` is registered (none answers `not_found`). Verify: it passes.

## 3. File panel

- [x] 3.1 Add `src/components/file-viewer/diffAvailability.ts`: a failed query keeps Diff selectable and gives no "not tracked" reason. Use it in `FilePanel.tsx`. Verify: `src/components/file-viewer/diffAvailability.test.ts` passes and is part of `npm run smoke`.
- [x] 3.2 Re-query Git after a watch refresh or a text/HEX save when the last query failed, even outside Diff and Tasks; a sparse save keeps its rule. Verify: the unit test of `shouldRefreshDiffAfterChange` passes, and a source check in the same test confirms FilePanel's watch and save paths call it.
- [x] 3.3 Give the Diff view's error banner a Try again action that re-runs the query. Verify: `npm run check:ui` does not rise, and the source check confirms FilePanel passes `onRetry`.

## 4. Checks

- [x] 4.1 `npm run lint`, `npx tsc -p tsconfig.json --noEmit`, `npm run test:file-viewer-diff-sequencing`, `npm run test:file-viewer-performant`, the server-core and terminay-server suites, and `openspec validate fix-standalone-file-git-diff --type change --strict` pass. Verify: each exits 0.
