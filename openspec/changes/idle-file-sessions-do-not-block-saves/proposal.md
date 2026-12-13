## Why

On a server that stays up, saving files eventually stops working (#1031). Every Text save opens a server file session for the file, and nothing ever ends it: no client sends `files.close`, and closing a project leaves its sessions behind. The file adapter allows 1024 sessions. Once 1024 distinct files have been saved or autosaved, every save of a file that is not already open fails with `file session limit reached` until the server restarts. Each of those sessions also keeps the whole content of its last save in memory.

The technical cause is in `ServerFileAdapter` and `FileSession`. The adapter's session map only grows, so its limit counts every file ever saved, not the drafts it holds. A session keeps the bytes it wrote after a save, and project release drops the project's contexts but not its sessions.

The issue also says the desktop gateway's `saveFile` ignores `{ ok: false }`. That has already been fixed on `main` (`throwIfRefused`), so this change leaves it alone.

## What Changes

- **Idle sessions are evicted.** When the adapter is full, opening a new file ends the least recently used session that is clean and frees its slot. Only dirty drafts count against the limit, so `file session limit reached` means 1024 unsaved drafts, not 1024 files saved at some point.
- **A save keeps no file bytes.** After a successful save the session drops the bytes it wrote and reads from disk when it next needs them.
- **Project release ends the project's sessions.** When a project is released, the adapter ends every file session of that project, dirty or clean. An operation still in flight cannot write through it afterwards.
- **A failed Text save leaves no server draft.** When `saveSession` throws, the gateway now reloads the session, as it already does when a save is refused.
- **The Documentation view reopens an ended session.** If its autosave session was evicted or ended, the next edit opens a fresh session and continues from it, but never over another client's draft. The conflict banner treats a session that is gone as having no server draft.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `file-viewer`: adds requirements that idle file sessions never stop saves, that a saved session keeps no file bytes, and that releasing a project ends its file sessions.
- `server-owned-workspace-state`: project close lists file sessions among the resources it releases.

## Impact

- `packages/server-core/src/fileService/adapter.ts`: LRU ordering, eviction of clean sessions at the limit, and `releaseProject(projectId)`.
- `packages/server-core/src/fileService/fileSession.ts`: `write()` drops `diskBytes`, and `dispose()` ends a session even when it is dirty.
- `apps/terminay-server/src/cli.ts` and `electron/serverTerminalAuthority.ts`: project release calls `ServerFileAdapter.releaseProject`.
- `src/components/file-viewer/FilePanel.tsx` and a new `src/components/file-viewer/fileSessionGone.ts`: the Documentation autosave reopens a session the server no longer has.
- `src/services/fileViewer/serverFileGateway.ts`: reloads the session when a save throws.
- `openspec/specs/server-owned-workspace-state/spec.md`: project close names file sessions.
- New `packages/server-core/test/file-session-lifecycle.test.mjs` and `apps/terminay-server/test/standalone-file-session-limit.test.mjs`, a unit test for the client helper, and extended host release tests.
- No protocol or preload change.
