## Context

The terminal context menu (`src/components/TerminalPanel.tsx`) offers Copy, Paste and, over a link, Copy link. File tabs are opened by `openFile(path)` in `src/App.tsx`. Each folder has its own Dockview, and `openFile` binds a panel to that folder's root and `FileViewerClient.forFolder(folderId)`. `FilePanel`'s gateway (`src/services/fileViewer/serverFileGateway.ts`) turns every path into a folder-relative protocol path. On the server, every `files.*` adapter canonicalises against the project root or a server-resolved folder root (ADR-0050) and rejects anything outside it. That boundary confines a remote or browser client to the projects it is authorised for (ADR-0011).

The paths people want to open from a terminal are often outside the project: dropped files in the server's `terminay-drops` scratch directory (ADR-0113), `/tmp`, `~/Downloads`. The user chose to make **any file the server account can read** openable, read-only.

The argument that this does not widen authority: a connection with write scope over a running terminal session can already type `cat <path>` into a shell running as the server account, so it can already read every file that account can. A grant gives that same connection a structured, read-only view of one file it named through that terminal. A read-only viewer of the terminal gets nothing.

What the file panel calls today, and where it lives:

| Gateway call | Operation | Adapter |
| --- | --- | --- |
| `getFileInfo`, `readFileText` | `files.preview-metadata` | catalog adapter |
| `readFileBytes`, text window | `files.content-range` | content adapter |
| performant text engine | `file.text-metadata`, `file.text-lines` | content adapter (per-project `ServerTextIndex`) |
| preview source | `files.content-preview` | content adapter |
| `watchFile` | `files.watch` | observation adapter |
| save | `files.open/edit/save`, `file.save-sparse` | session adapter, host |
| `getGitRepoInfo`, `getFileDiff` | `file.get-git-diff` | host |
| `getMutationRevision` | `file.mutation-revision` | host |

## Goals / Non-Goals

**Goals:**
- Right-click a selected path in any terminal (Desktop, browser, remote server) and open it in the existing file tab, which previews text, images, PDFs and HTML.
- Files inside the terminal panel's folder keep the full editable tab. Every other file opens read-only.
- The project-scope boundary stays intact for every operation except a fixed set of reads of one granted file.

**Non-Goals:**
- Editing, saving or diffing files outside the folder.
- Live refresh of a read-only tab. Grant tabs do not watch; reopening re-reads.
- Opening directories.
- Jumping to the `:line:column` of a suffix; the suffix is only stripped.
- Bare extensionless names such as `Dockerfile` with no separator; the shape test does not offer them. `./Dockerfile` works.
- Detecting paths that are not selected, and the touch selection pill.
- Persisting grant tabs. File panels are local Dockview panels and are not restored after a reload.

## Decisions

### 1. The client only decides whether to offer the item

The menu shows **Open in tab** when the server advertises `terminal-open-path.v1` and the trimmed selection is one line, at most 4096 characters, not a URL (`^[A-Za-z][A-Za-z0-9+.-]*://`), and contains `/` or `\`, starts with `~`, or ends in `.ext`. This lives in `src/components/terminalSelectedPath.ts`. Offered items are always enabled; failure becomes a notice. *Alternative rejected:* probing the server while the menu opens, which makes items appear late and costs a filesystem probe on every right-click.

### 2. The server resolves the selection

`terminal.open-path` takes `{projectId, sessionId, text, folderId?}`. It is authorised like `terminal.materialize-clipboard-image` and the drop commands: write scope, project claim, `isProjectHidden` check. It also requires the session to be `running`, because `getSession` still returns exited sessions. Resolution is in `packages/server-core/src/terminalService/openPath.ts`:

1. **Unquote** with the server platform's shell rules. On POSIX that means single quotes, including the `'\''` form Terminay's own drop escaping emits, double quotes with backslash escapes, and bare backslash escapes. On Windows only surrounding double quotes are stripped.
2. **Expand** a leading `~` or `~/` against `os.homedir()`. `~user` is left alone and fails.
3. **Resolve** relative paths against `TerminalService.currentCwd()`. If the cwd is unknown (`source: 'spawn'` fallback), the spawn cwd is used; it is still the session's own directory.
4. **Canonicalise** with `realpath`, then require `isFile()` and `access(R_OK)`. Devices and FIFOs fail `isFile()`.
5. **Retry** without a trailing `:N`, `:N:M` or either plus `:`, only when the full text failed.

*Why:* only the server knows the terminal's cwd and filesystem, and a browser client must never invent server paths. *Boundary crossed:* the terminal-session authorisation boundary becomes the gate for one read outside the project.

### 3. In-folder results reuse the ordinary file tab

The client sends the `folderId` of the folder its panel belongs to, if any. The server resolves that folder's root itself, through the same resolver the file adapters use, or the project root when there is no folder. If the canonical file is inside that root, the response is `{kind: 'folder', path: <canonical absolute>}` and the client calls the existing `openFile(path)`. A file in a different folder of the same project is treated as outside and opens read-only. *Alternative rejected:* returning any project folder and opening the file in that folder's Dockview. That moves the user to another folder and needs cross-folder open plumbing that doesn't exist.

### 4. Everything else gets a single-file read grant

The server mints or reuses a grant in `TerminalPathGrantRegistry` (`packages/server-core/src/terminalService/pathGrants.ts`). A grant is `{grantId, serverId, projectId, clientId, connectionId, sessionId, canonicalPath}`, with a 128-bit random URL-safe id. It is keyed for dedupe by `(connectionId, projectId, canonicalPath)`, so asking again returns the same id. Each connection holds at most 64 grants, evicting the oldest. The response is `{kind: 'grant', grantId, path: canonicalPath}`.

Grants are released by:
- `terminal.open-path-release {projectId, grantId}`: read scope, owner connection only, idempotent;
- connection close, through the same teardown hook file drops use;
- `releaseProject`;
- `retireIdentity` of the issuing session (a terminal moved between projects, ADR-0043).

Grant requests carry `grantId` as a field separate from `folderId`. A payload with both is rejected.

*Why not a pseudo-folder:* a folder is a project root that allows listing and writes (ADR-0049, ADR-0050). Reusing `folderId` would make every folder-aware adapter a possible write path. *Alternative rejected:* copying the file into scratch. It goes stale, doubles large files, and is a fourth scratch write (ADR-0113).

### 5. Which operations accept a grant

A shared helper `resolveGrantScope(registry, authorization, projectId, grantId)` checks server, project, client and connection. It then re-`realpath`s the stored path, requires equality and `isFile()`, and returns a context rooted at the file's parent directory whose only admissible relative path is the basename. Any other path is `path_escape`.

- **Accept:** `files.preview-metadata` in the catalog adapter (only that catalog operation), and in the content adapter `files.content-capabilities`, `-range`, `-text`, `-hex`, `-preview`, `file.text-metadata` and `file.text-lines`. Grant text indexes are cached per grant id, never in the per-project map.
- **Reject with `path_escape`:** every other catalog operation (`list`, `search`, `tasks`, `create*`, `rename`, `delete`); the observation adapter (`files.watch*`, `files.folder-size.*`); the session adapter; host-registered `file.get-git-diff`, `file.mutation-revision` and `file.save-sparse`; language, documentation and MDX adapters. These reject any payload carrying `grantId`. Adapters that never parse `grantId` already ignore it, and they are covered by a test that sends one.
- **Rootless projects:** `refuseRootlessProjectOperations` lets a request through when it carries `grantId` and names an accepting operation.

*Boundary crossed:* the file-service project-scope boundary, for reads of one file, gated by the terminal-session boundary and bound to one connection.

### 6. The read-only tab

`openFile(path, {grant: {grantId}})` uses the panel key `grant:<canonicalPath>`. Panel params carry `grantId`, `readOnly: true` and the path. A second open for the same path focuses the existing panel; the server returned the same grant, so nothing leaks. Because the grant is per connection, project and file, read-only tabs of one file in two folders of a project share it, so the window counts the tabs holding each grant (`src/components/file-viewer/grantHolders.ts`) and calls `releasePath` from the Dockview panel-removal lifecycle only when the last of them closes. A grant that reaches no tab (the workspace is not ready) is released at once.

`FilePanel` in grant mode:
- builds its gateway with `FileViewerClient.forGrant(grantId)` and `projectRoot = dirname(path)`, so relative paths resolve to the basename;
- passes no language gateway; language intelligence is keyed off `readOnly`, not path containment;
- makes Text, Performant text and HEX read-only, which needs a `readOnly` prop on `HexViewer` and `PerformantTextViewer`;
- skips `refreshDiff`, save registration and watching;
- limits presentations to Preview, Text and HEX, with Markdown and MDX defaulting to Preview;
- forbids `PreviewViewer`'s `file://` fallback, and stops `MarkdownPreview` from rewriting relative links to `file://` or dispatching `terminay-open-file` in grant mode;
- shows a "Read-only" badge and the start-truncated canonical path (rule 47) with shared parts. The `File panel chrome` requirement's "no path strip" is about the editable chrome; the read-only line is the grant tab's own state.

A failed read after load (grant evicted, connection reconnected) shows the shared load-failure banner. Its Retry re-reads, and fails again until the user reopens from the terminal. The tab's own close control closes it.

### 7. The failure notice

A failure uses the existing terminal input notice area (`terminal-input-notice`, `role="alert"`) as a new `open-path` kind, with a Dismiss button. It sits beside its cause (rule 43), is not a toast, does not resize the terminal, and does not take focus (rule 50). Messages name the reason: not found, is a folder, cannot be read, not allowed.

### 8. Capability and composition

`terminal-open-path.v1` is added to `FEATURE_CAPABILITIES` and the client/server optional capabilities. `terminal.open-path` and `terminal.open-path-release` map to it for capability coverage. `createServerCoreComposition` and both hosts (`electron/serverTerminalAuthority.ts`, `apps/terminay-server/src/cli.ts`) construct one registry and pass it to the terminal protocol, the catalog and content adapters, and the rootless guard. The capability is advertised only when a registry is composed.

## Risks / Trade-offs

- [A grant reads files outside the project] → only for a connection that already has shell-equivalent write authority over a running terminal of that project, one file at a time, read-only, revalidated at every operation, and never usable by another connection.
- [Large files] → reads keep the existing per-mode byte limits and the performant engine's ranged reads.
- [Path detection false positives] → the item only appears; choosing it on a non-file shows a notice.
- [Grants accumulate] → deduplicated, bounded per connection, and released on close, disconnect, project close and terminal move.
- [A new adapter forgets to reject `grantId`] → ADR-0160 makes rejection the default, and a capability-coverage-style test sends `grantId` to every registered `files.*`/`file.*` operation and asserts only the allow-list accepts it.

## Migration Plan

Additive. Older servers do not advertise `terminal-open-path.v1`, so newer clients hide the item. No stored state changes.

## Open Questions

None. In-force ADRs reviewed are listed in `adr.md`; none is revisited.
