## Why

An agent asked to show the user a generated image calls `open_file` with its absolute path, and the user gets an error instead of the picture (#1289). In a project with no root folder every path counts as "outside the project root", so the viewer can open nothing at all; in a rooted project anything outside the root is refused. Worse, `open_file` answers `open_file ok` even when the tab it opened only shows "Unable to load file", so the agent tells the user it worked.

The root restriction on `open_file` was never a product requirement. The tool never returns file content to the agent, and an agent that can call it already runs in a shell that can read the same files.

## What Changes

- `open_file` shows any readable regular file the agent names — by absolute path, `~` path, or a path relative to the project root — wherever it is: inside the root, outside it, or in a project that has no root.
- A file outside the project's root is shown read-only through the existing single-file read grant (ADR-0160), issued by the server to the agent's own window connection, which must hold `write` scope. A file inside the root opens exactly as before, editable.
- `open_file` checks the file on the server before any tab opens. A path that names no readable regular file (missing, unreadable, a folder) fails with `not_found`, opens no tab, and does not say which of those it was.
- `open_file` still never returns file content, and the grant reaches only the agent's own window, never the agent. No path is examined until a window is found.
- The `open_file` tool description and its approval prompt (which now shows the path) say what it can open.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mcp-workspace-view`: `open_file` opens any readable file, outside the root and in a rootless project, through a read-only grant; it fails, opening nothing, when the file cannot load.
- `mcp-server`: the security boundary no longer limits `open_file` to the project root; it still never returns content.

## Impact

- `packages/server-core`: composition's `workspaceView` gains the server-side file check and grant issue for `open_file`; `terminalService/openPath.ts` exports its readable-file check.
- `apps/terminay-server/src/mcp/workspaceViewAdapter.ts`: `openFile` checks the file and carries a grant to the client.
- `src/workspace/useWorkspaceViewController.ts`, `src/App.tsx`: the view command opens a grant tab when the server sent a grant.
- Tests: `e2e/mcp-open-file-any-path.spec.ts` (new), `e2e/mcp-workspace-view.spec.ts`, `apps/terminay-server/test/workspace-view-adapter.test.mjs`, a server-core unit test.
- ADR-0212, superseding ADR-0160 (grant issuer) and ADR-0045 (only-file-read rule) in part.
