## Why

When a terminal prints a file path (a dropped screenshot, a build artefact, a log a tool wrote), the only way to look at it is to retype or paste the path somewhere else. Terminay already opens files, images, PDFs and HTML in a previewing tab, so selecting the path and right-clicking should open it there.

The technical obstacle is that every file operation is confined to the terminal's project, and the paths people want most often (`/tmp/.../terminay-drops/...png`, `~/Downloads/...`) are outside it.

## What Changes

- The terminal context menu offers **Open in tab** when the selected text looks like a file path, and the terminal's server advertises `terminal-open-path.v1`.
- The terminal's server, not the client, unquotes the selection with its own shell rules, expands `~`, resolves relative paths against the terminal's live working directory, canonicalises the result and requires a regular, readable file. A trailing `:line[:column]` is dropped when needed.
- A file inside the folder the terminal panel belongs to opens the ordinary, editable file tab.
- Any other readable file opens a **read-only** file tab through a server-issued, single-file read grant. A grant is bound to the server, project, client and connection, needs write authority over a running terminal session of that project, allows only metadata, content and preview reads of that one file, and is refused by every other file operation.
- A grant tab is read-only in every view, opens Markdown in Preview, does not watch for changes, and shows its full path.
- A selection that does not resolve to a readable file shows a dismissible terminal notice and opens nothing.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminal-workspace`: the terminal context menu gains **Open in tab** for a selected file path, resolved by the terminal's server.
- `file-viewer`: a file outside the project can be read, read-only, through a terminal-path read grant; project scope, response bounds, panel chrome and Markdown presentation name that exception.

## Impact

- `packages/protocol` — `terminal-open-path.v1` capability, `terminal.open-path` / `terminal.open-path-release` operation types and capability mapping.
- `packages/server-core` — path resolution, the grant registry, terminal protocol wiring, grant handling in the content adapter and `files.preview-metadata`, rejection everywhere else, the rootless-project guard, composition and capability advertisement.
- `electron/serverTerminalAuthority.ts`, `apps/terminay-server/src/cli.ts` — host wiring; host-registered file operations reject grants.
- `packages/client-core` — `TerminayTerminalClient.openPath` / `releasePath`, `FileViewerClient.forGrant`.
- `src/components/TerminalPanel.tsx`, `src/App.tsx`, `src/components/file-viewer/*`, `src/services/fileViewer/serverFileGateway.ts` — the menu item, the open flow, the read-only grant tab.
- New ADR-0160.
