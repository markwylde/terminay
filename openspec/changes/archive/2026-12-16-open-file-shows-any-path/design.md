## Context

`open_file` (mcp-workspace-view, ADR-0070) is relayed to the agent's client as an `openFile` view command. The client calls `openFileTab(path)`, which opens a tab only when `pathInsideRoot(folderRoot, path)` accepts the path; the tab then reads the file through the project's file service, which checks every path against the project's canonical root (ADR-0011, ADR-0020, ADR-0050). Reproduced on `main` (#1289):

- In a project with no root the client still opens a tab, the read is refused, and the tab shows "Unable to load file" — while the tool has already answered `open_file ok`.
- In a rooted project a path outside the root is refused ("That path is not inside the project's folder.").
- Nothing checks the file before the tab opens, so a missing file answers `open_file ok`.

ADR-0160 already gives the viewer one way to show a file outside the project: a read-only, single-file grant bound to server, project, client and connection, which the content and preview-metadata adapters accept and every other file operation refuses. Today only `terminal.open-path` issues one. ADR-0045 records that `show_window`'s adapter-side read is the only file read in Terminay's MCP surface, and that any further read needs its own decision.

## Goals / Non-Goals

**Goals:**

- `open_file` displays any readable regular file the agent names, images included, in rooted and rootless projects.
- `open_file` fails, opening nothing, when the file cannot load, without distinguishing missing from unreadable.
- No file content ever reaches the agent; a grant reaches only a write-scoped client connection.

**Non-Goals:**

- Editing, watching or listing files outside the project; they stay read-only per ADR-0160.
- Widening in-app links (markdown references, folder viewer, language-service navigation); those stay project-scoped.
- Changing `terminal.open-path`.
- Placing an in-root file into a selected linked worktree folder whose root does not contain it; that keeps today's `bad_request` from the client.

## Decisions

### 1. Order of checks: window, project, file, scope

`openFile` in `workspaceViewAdapter` does, in order:

1. **Find the window.** `targetFor(caller)`, then `relay.connectionFor(target)` pinned to one connection for the rest of the call; no window, or one whose connection is bound to another project, is `renderer_unavailable`. Nothing touches the filesystem before a window is known, so a caller with no window learns nothing about files. *Boundary:* the view relay (ADR-0070).
2. **Find the project.** A project-reach caller's own project, or the named one. A workspace-reach caller that names none gets the project its window shows, read with a `layout` request as `anchorFor` already does; a window showing no project in reach is `bad_request`, asking the agent to name one. The grant and the root check then use the same project the client opens the tab in. *Boundary:* MCP reach (ADR-0072).
3. **Check the file** through a new composition hook, `workspaceView.openFile`. `~` and `~/…` expand against the server account's home (as `create_project` and `terminal.open-path` do); another relative path joins the project's root, and with no root is `not_found`. The path is canonicalised and must be a readable regular file, by the check `terminal.open-path` already uses (`openPath.ts`, exported as `readableFilePath`). Every failure is one `not_found`: "No readable file exists at that path." *Boundary:* project-scope file rule (ADR-0011, ADR-0020, ADR-0050).
4. **Decide how it opens.** A canonical path inside the project's canonical root is relayed as that file's absolute path under the root *as the workspace records it*, so a symlinked or aliased root (`/var` vs `/private/var`) still places it, and a relative path never names a file under a linked folder's root instead; it opens as the project's own, editable tab. Any other file needs a grant: the target connection must hold `write` scope, as `terminal.open-path` requires, or the call fails `out_of_scope` and no grant is issued. The grant names the canonical file and is relayed as `{ path: canonical, grantId }`. *Boundary:* the ADR-0160 grant exception, unchanged in what it allows.

*Alternatives:* letting the client report the failure after opening (the tab would already exist, and reading is the server's job); widening the file service to absolute paths (rejected by ADR-0160 for exposing listing and writes).

### 2. The grant is owned by the window, never the agent

The grant's owner is the target connection and client; its session key is the caller's `terminalSessionId` (a terminal's id, a chat's reserved `chat:<id>`, or a bot's key). It ends as every grant does: when its tab releases it, its connection closes, or its project closes; a terminal caller's grant also ends when that terminal moves project. A chat's or bot's grant does not end with the chat or execution: the tab is the user's. The tool result carries only `tab`, `opened` and `layout`, never `grantId`.

The window is chosen once per call: the `layout` request, the check, the grant and the `openFile` request all go to that one connection, so a grant never lands on one window while the tab opens on another. A window whose connection is bound to another project is refused before the path is examined (`relay.admits`).

A failed call does not release a grant it issued: the window may already hold it in a tab (the window can refuse after opening, or the relay can time out after it applied the change). An unheld grant is read-only, names one file the agent asked for, belongs to that window alone, and ends with the connection or project, or by eviction under the per-connection cap (ADR-0160).

### 3. The client opens a grant tab when told to

`useWorkspaceViewController`'s `openFile` passes a relayed `grantId` to `openFileTab(path, { grantId })`. `App.tsx` opens the grant tab the terminal path already uses — rooted at the file's directory, read-only — without the folder-root check, and finds it under `grantPanelKey(path)`. It first waits for the selected folder to finish mounting, so a grant is never handed to a folder that would have to give it back. Without a grant it behaves as before. A grant tab that fails to open is refused `unavailable`, not "not inside the project's folder".

### 4. Agents and approvers see the new reach

`open_file`'s MCP description says it opens any readable file and that a file outside the project opens read-only. The `Ask Permission` prompt shows the requested path (`host.ts`), so a user approving the call sees what will open.

## Risks / Trade-offs

- [The server now stats and realpaths a caller-chosen path] → only after a window is found; the result is one bit (`not_found` or not) to a caller that is already permitted `terminalsManage`, which can open a terminal and run `ls`. ADR-0212 records this as a deliberate exception to ADR-0045's "only file read".
- [A read-only window learns a file exists through `out_of_scope` vs `not_found`] → same bit, same caller; accepted.
- [The file changes between check and read] → the grant re-canonicalises on every read and fails visibly (ADR-0160).
- [`mcp-open-server-desktop` also modifies `View tools`, and `terminal-open-selected-path` still holds ADR-0160's `file-viewer` deltas] → this change syncs its own deltas into the main specs; whichever of those archives later must carry this change's `open_file` text.
- [A server without a grant registry] → every composed server has one; without it a file outside the root is `not_found`, never a broken tab.

## Open Questions

None. ADR-0212 supersedes ADR-0160 in part (who issues a grant) and ADR-0045 in part (the only-file-read rule).
