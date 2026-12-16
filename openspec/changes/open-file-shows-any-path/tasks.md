## 1. Reproduce

- [x] 1.1 Add `e2e/mcp-open-file-any-path.spec.ts`: an out-of-root PNG in a rootless project, an out-of-root PNG in a rooted project, and missing/unreadable files. Verified: on unchanged code all three tests fail (`npm run test:e2e -- e2e/mcp-open-file-any-path.spec.ts`) for the reasons #1289 gives.

## 2. Server core

- [x] 2.1 Export the readable-regular-file check from `packages/server-core/src/terminalService/openPath.ts` as `readableFilePath`. Verified by the existing open-path and grant tests, under bounded `node --test --test-force-exit --test-timeout=120000` after `npx turbo run build --filter=@terminay/server-core...`.
- [x] 2.2 `WorkspaceViewRelay` records each attached connection's auth scope and answers `canWrite(connectionId)`. Verified by a relay unit test.
- [x] 2.3 Add `workspaceView.openFile` to the composition: expand `~`, join relative paths to the project root (`not_found` with no root), check the file, answer `{ path }` for a file inside the canonical project root, or check `write` scope and the window's project boundary and issue a grant (`{ path: canonical, grantId }`) for any other; one `not_found` message for every failure. Verified by a bounded server-core unit test: in-root, out-of-root, rootless, `~`, relative without root, symlink escaping the root, folder, missing, unreadable (same message), read-only connection.

## 3. MCP server

- [x] 3.1 `workspaceViewAdapter.openFile`: find the window first (`renderer_unavailable`), resolve the project (asking the window's `layout` for a workspace-reach caller with no `project`), call the hook, relay `grantId` with the path to the same window the grant names, and never return the grant. Wire the hook in `mcp/host.ts`. Verified by `apps/terminay-server/test/workspace-view-adapter.test.mjs` cases.
- [x] 3.2 Update `open_file`'s description in `mcp/stdio.ts` and add an `open_file` case to the approval prompt in `mcp/host.ts` showing the path. Verified by assertions on the `open_file` description in `stdio.test.mjs` and an `open_file` case in `mcp-terminal-approval-details.test.mjs`.

## 4. Client

- [x] 4.1 `useWorkspaceViewController` passes a relayed `grantId` to `openFileTab(path, { grantId })`; `App.tsx` opens the grant tab without the folder-root check and finds it under `grantPanelKey`; a grant tab that fails to open is refused `unavailable`. It waits for a mounting folder before opening. Verified by the E2E tests in 1.1 and `useWorkspaceViewController` unit cases.

## 5. Specs, tests, coverage

- [x] 5.1 Extend `e2e/mcp-open-file-any-path.spec.ts`: the out-of-root tab is read-only, the result carries no `grantId`, missing and unreadable give the same message, a folder and a relative path in a rootless project fail, and `chmod` is restored. Capture a screenshot of the out-of-root image in a rootless project.
- [x] 5.2 Update `e2e/mcp-workspace-view.spec.ts`: `../outside.md` (absent) is `not_found`, and the test title no longer says nothing outside is reachable.
- [x] 5.3 Sync this change's deltas into `openspec/specs/` (spec sync, keeping the change for archive), tag tests `// @covers mcp-workspace-view: Opening a file`, `… A file outside the root opens through a read-only grant`, `… A file that cannot load is not opened`, and `// @covers mcp-server: MCP security and privacy boundaries`. Verified by `node scripts/spec-coverage.mjs` and `openspec validate --all`.
- [x] 5.4 Run lint, typecheck, the affected unit suites and both E2E files through `npm run test:e2e`; all pass.
