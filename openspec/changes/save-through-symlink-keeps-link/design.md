## Context

`electron/fileViewer/ipc.ts` registers twelve `file:*` IPC handlers on the Desktop main process, backed by `FileBufferService`, `FileWatchService` and `GitDiffService`. The Desktop preload that invoked them was deleted with the superseded renderer graph (`1ea245d9`). Today `electron/serverUiPreload.ts` exposes no `file:*` channel and nothing in `src/` calls one. The file panel goes `serverFileGateway` → application protocol → `ServerFileAdapter` → `FileSession`, which writes `storage.atomicWrite(canonicalPath)` after `CanonicalProjectPathResolver` has realpathed the opened path and checked it against the project root.

`FileBufferService.saveFile` renames its temporary file over the unresolved path, so it would replace a symlink (issue #738). Because it is unreachable, no user loses data. The embedded server still uses one method of that class: `main.ts` passes `fileBufferService.saveSparseFile` to `ServerTerminalAuthority` as the `file.saveSparse` command, which resolves a project-scoped canonical path and refuses symlinked leaves.

## Goals / Non-Goals

**Goals:**
- Delete the unreachable Desktop file IPC surface and the code only it used, including the defective `saveFile`.
- Prove and specify that the live save path keeps symlinks, and refuses dangling and out-of-project links.

**Non-Goals:**
- Changing the server file session, the path resolver or the hosts' `atomicWrite`.
- Changing the sparse save command's behaviour.

## Decisions

1. **Delete rather than fix `saveFile`.** Fixing it would harden code no client calls and keep an unscoped, any-path write primitive in the privileged process. Deleting it removes the bug and the primitive together. The user chose this when the dead-code finding came up.
2. **Keep `FileBufferService` for the sparse save only.** `saveSparseFile` is live through `file.saveSparse`. It keeps `normalizePath`, `getFileInfo` and `resolveScopedFile`. The text-index cache, which only the deleted `file:get-text-metadata` and `file:read-text-lines` handlers fed, goes. Alternative: move the sparse save into its own module. Rejected as churn beyond this change.
3. **Delete `GitDiffService` and `FileWatchService` whole.** Only the IPC handlers constructed or called them. The live Git and watch behaviour is in `packages/server-core` (`gitService`, `watchRegistry`) with its own tests.
4. **The product-level proof is a server-core test on real disk.** It drives `ServerFileAdapter` with `CanonicalProjectPathResolver` and a storage whose `atomicWrite` is the hosts' (temp beside the given path, then rename). It shows that the adapter hands the canonical target to `atomicWrite`. It runs in CI through `test:workspaces`.

**Boundary crossed:** the Electron privileged main process and its renderer IPC surface (ADR-0011). The change only shrinks that surface; it adds no authority anywhere.

## Risks / Trade-offs

- [A caller of a removed channel exists outside `src/` and `electron/`] → Searched `apps/`, `packages/`, `extensions/`, `scripts/` and `e2e/` for every channel name. The only references are the handler module and its provenance test.
- [Lost test coverage of deleted behaviour] → The deleted tests covered only deleted code. The server-core equivalents (`git-service`, `file-*` tests) cover the live paths.
