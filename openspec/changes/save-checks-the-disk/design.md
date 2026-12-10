## Context

`FileSession` (`packages/server-core/src/fileService/fileSession.ts`) owns one
canonical file's draft, disk revision and conflict state. `save()` checks only
client-supplied revisions and calls `storage.atomicWrite` blind.
`observeDiskChange()` is the only path that sets `conflict`, and nothing in
production calls it.

Clients buffer edits locally. A Text/HEX save goes through
`serverFileGateway.saveFile`, which opens a session (or reuses one) at save
time, applies the draft, saves, and ignores the `{ ok: false }` result. Document
view keeps a session open and adopts the disk revision `files.edit` returns. In
both, the server cannot know which disk state the user last saw: a session
opened at save time records the already-rewritten file, and a watch-refreshed
clean session records it too. The client does know: `FileInfo` carries the
`size` and `mtimeMs` it read.

`ServerFileObservationAdapter.observe(listener)` reports canonical watch events
to server-owned consumers (language sessions use it). It only sees paths a
client watches; the file panel watches its open file.

## Goals / Non-Goals

**Goals:**
- A save never replaces a file whose disk state differs from the one the
  client's draft is based on, or, failing a declared base, from the one the
  session last read or wrote.
- A refused save reaches the user as the existing conflict banner, and both
  banner actions leave the panel able to save.
- Server watch events update open sessions; a session's own save is not one.

**Non-Goals:**
- Closing the window between the fresh stat and the rename (no portable
  compare-and-swap rename).
- Sparse save (`file.save-sparse`), which already checks ino/size/mtime.
- Server-side watches for sessions no client watches; the panel already watches
  its file, and the save-time check covers the rest.
- `unavailable` watch events: they say the watcher died, not that the file
  changed; they are ignored here.
- New UI.

## Decisions

1. **Recorded fingerprint = size + mtimeMs + host identity.** Recorded at
   construction (initial metadata), reload, observed change, and after each save
   by restatting. Fields are compared only when both sides have them, so a host
   without identity still compares size and mtime. Mode is excluded: a chmod is
   not a content change. *Alternative:* hashing bytes — rejected, reads up to
   the draft limit per save. *Boundary:* server-owned file-session authority.
2. **The client declares its base disk state (`expectedDiskState`).** `files.save`
   takes an optional `{ size, mtimeMs }`. With it, the fresh stat must equal it;
   a match means the draft is based on the current disk, so the session clears a
   stale conflict, records the fresh state, and writes. Without it, the fresh
   stat must equal the recorded state and an unresolved conflict refuses.
   *Boundary:* client→server protocol. The declared state can only make a save
   fail or confirm the current disk; it never names a path or grants authority.
   *Alternative:* require `expectedDiskRevision` on `files.edit` — rejected, the
   client has no disk revision for a Text save before it opens the session.
3. **Stat failure fails closed without a conflict.** A failed stat returns
   `save_precondition` with the error as `cause` and leaves the session
   unchanged, so `serializeSave` still names an `EACCES`/`EPERM` storage failure
   (ADR-0150). A deleted file is already refused earlier by `assertCanonical`
   (`path_missing`). *Boundary:* ADR-0150 storage-failure classification and
   ADR-0020 per-operation canonical revalidation, both unchanged.
4. **Post-save restat; a failed restat is not a failed save.** The bytes landed;
   the session records size from the bytes and clears mtime/identity. A draft
   applied during the save (draft revision moved) stays dirty.
5. **Watch events restat, not trust.** `ServerFileAdapter.observeWatchEvents(source)`
   subscribes to `observe` and returns the unsubscribe. An event matches a
   session when `serverId`, `projectId` and `folderId` are equal and its
   `resource` — or `resource/relatedResource`, the Desktop directory-watch
   shape — equals the session's relative path. The session restats and applies
   only a real difference through `observeDiskChange`; a failed restat applies a
   metadata-less change once (not again while nothing is recorded). Events that
   arrive while a save is in flight are rechecked after it settles. Both hosts
   connect the adapters at composition and release the subscription on
   shutdown (ADR-0192). *Boundary:* ADR-0050 folder scope — sessions are matched
   by the folder the server resolved, never by a client path.
6. **Client: base state, conflict error, Keep local refresh.** `saveSession`
   gains `expectedDiskState`. The gateway passes the base the panel gives it and
   throws a `FileSaveConflictError` for `save_precondition`; other failures
   throw a plain error. The panel passes its `FileInfo` size/mtime, treats the
   conflict error like the sparse path does (conflict banner), and Keep local
   edits reloads `FileInfo` metadata from disk without touching the draft.
   *Boundary:* renderer stays on the protocol client; no preload or path access.

## Risks / Trade-offs

- [External write between the fresh stat and the rename is still lost] →
  microsecond window versus the previous unbounded one.
- [Coarse mtime and no stable inode on some network mounts] → size still
  compared; identity optional.
- [Merge overlap with #1026/#1027 in FilePanel] → additions are local to the
  save call, its catch, and `onKeepLocal`; resolve by keeping both.
- [mtime precision across JSON] → both sides come from the same server `stat`
  and JSON round-trips doubles exactly.

## Migration Plan

None. The new request field is optional; older clients get the recorded-state
check.

## Open Questions

None.
