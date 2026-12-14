## Context

`ServerFileAdapter` (server-core, used by both Terminay Server and the desktop's embedded server, ADR-0192) maps a session id to a `SessionRecord` holding one `FileSession` per canonical project path. `files.open` reuses the record for a path and otherwise creates one, refusing when `sessions.size >= maxSessions` (1024). Sessions are shared: two panels, or a panel and the desktop gateway, opening one path get the same session id. Records are removed only by `files.close`, which no client sends. The desktop gateway's `saveFile` opens, edits and saves on every Text save. The Documentation view opens a session per document panel and keeps its id for autosave (ADR-0064). `FileSession.write()` stores the written bytes in `diskBytes`. Both hosts' `releaseProject` drop the project's resolver contexts but not the adapter's records, and each record keeps its own context.

Boundaries: the session table is server-owned state behind the file adapter's authorization boundary, and so is eviction. Clients never decide which session goes, and an evicted id answers `not_found`, as an unknown id already does. Project release crosses the project/window security boundary. Once a project is released, nothing may write through its contexts.

## Goals / Non-Goals

**Goals:**
- A server that stays up keeps saving any number of distinct files.
- A clean session holds no file content.
- Releasing a project leaves no file session that can read or write its files.

**Non-Goals:**
- Reference-counting sessions per client or panel, and sending `files.close` from clients. Sessions are shared per canonical path with no owner, so a close from one panel would end the session under another (see Decision 1).
- Changing the 1024 limit or the draft size limit.
- The gateway's handling of `{ ok: false }`, which `main` already does.
- `FileSessionRegistry`, which only tests use. No host uses it.
- Sessions that outlive a project *root update* (`prepareProjectRootUpdate`) keep the old root's context. This was already true before this change and is a separate defect. It should get its own issue.

## Decisions

0. **Relation to "Panel close releases resources".** That requirement asks for a closed file's watch and draft resources to be released. Under this change a clean session holds no file bytes (Decision 2) and the server ends it once it is idle and its slot is needed (Decision 1). Panels therefore never send `files.close`, and the requirement is met on the server.

1. **The server evicts the least recently used clean session when it is full.** The adapter's session map is kept in use order: `open` (new or reused) and every authorized session operation move a record to the end. When `open` needs a slot and the map is full, it walks from the oldest record, takes the first whose session is not dirty, ends it with `close()` and removes it. The slot is taken after the open's last await, and the open re-checks that no session for the path was created meanwhile (two concurrent opens of one path reuse one record). `remove()` drops a path's mapping only when it still names the removed record. It refuses with `file session limit reached` only when every session is dirty. A save in flight keeps its session dirty until the write lands, so eviction cannot pick it. *Alternative:* clients close sessions when panels close. Rejected because a session has no owner: the gateway opens the same session id a Documentation panel holds, so either one closing it breaks the other mid-save, and a client that crashes or disconnects never closes. Server-side eviction covers those cases as well.

2. **A session drops the bytes it saved.** `write()` no longer keeps `diskBytes`. Reads of a clean session already go to storage, and the full-draft read (`readWholeForDraft`) falls back to `storage.readFile`/`readRange`. The cost is one disk read on the next patch edit after a save. Only `readWholeForDraft` (draft patches) ever read the retained bytes, so the test drives a patch after a save and counts storage reads. *Alternative:* keep the bytes and rely on eviction to bound memory. Rejected because 1024 sessions of up to the draft limit is still far too much.

3. **Project release disposes the project's sessions.** `ServerFileAdapter.releaseProject(projectId)` disposes every record of the project, including folder-scoped ones, and removes it. `FileSession.dispose()` marks the session closed and drops its draft and disk bytes even when dirty. An in-flight save re-checks `isClosed()` before writing, so it fails as an unknown session instead of writing through a released project's storage. A write already handed to storage cannot be recalled: it completes, is reported as saved, and the session stays closed. The adapter answers an operation whose session ended while it was in flight as `path_missing` (`not_found`), not as a refused mutation, so clients can tell the two apart. Every await in `FileSession` that resumes into a state change (`write()` after its write and restat, `reload()` after its stat) re-checks `isClosed()` first, so it never sets the session back to `watching` or restats a disposed one. The same guard covers an eviction `close()` that lands while a clean session's reload is pending. The adapter counts releases per project, and an `open` that started before a release of its project fails with `path_missing` after its awaits instead of registering a session. Dropping a dirty draft here is intended: the workspace has already run close confirmation for the project's panels, and the draft's project no longer exists on this server. Client disconnect still keeps dirty drafts. Both hosts call it from their existing `releaseProject`.

4. **A failed Text save leaves no server draft.** The gateway already reloads the session when a save is refused (`{ ok: false }`). It now does the same when `saveSession` throws, as a storage failure (ADR-0150), a timeout or a cancel do. The panel keeps its own draft and sends it whole on the next save. Without this, a failed save on an unwritable file would leave a dirty session that eviction can never end.

5. **The Documentation view reopens an ended session once.** When its autosave edit fails because the server no longer has the session (`ClientError` code `not_found`, alone or as the `cause` of a `ClientOperationError`), `FilePanel` forgets the session id, opens the file again and sends the edit against the fresh session's own draft revision. The controller's revision belongs to the ended session. If the reopened session is dirty, another client holds a draft in it, so the edit is refused instead of overwriting that draft. The save still declares the disk state the draft is based on (ADR-0195), so a file changed on disk while the session was gone is still a conflict. The conflict banner's Keep local edits and Reload from disk treat a gone session as having no server draft: they forget the session id and go on. If the reopen fails too (the file was deleted), that error surfaces as before. The check is a small pure helper, `isFileSessionGone(error)`, so it can be unit-tested away from React.

## Risks / Trade-offs

- [A panel idle across 1024 other opens loses its clean session] → the Documentation view reopens it (Decision 5). The gateway already opens a session on every save. A Text panel holds no session id.
- [Eviction is O(n) over at most 1024 records] → it runs only when the table is full, and stops at the first clean record from the oldest end.
- [Release drops an unsaved draft of a released project] → accepted, as above. Before release the panels' own dirty confirmation applies.

## Migration Plan

None. Session state is in memory only, and no stored data changes.
