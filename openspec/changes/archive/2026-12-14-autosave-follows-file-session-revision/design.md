## Context

A Documentation panel (`FilePanel`) writes a document through a server file
session: `files.edit` with an expected draft revision, then `files.save` with
expected disk and draft revisions. The server keeps one session per canonical
path, shared by every panel and client, until it is evicted idle or the project
is released (ADR-0205). Its draft revision only grows.

The panel holds what it knows of that session in `documentationSessionRef`
(`sessionId`, `draftRevision`, `diskRevision`) and updates it after each of its
own writes, after Reload and after Keep local. The Document editor's
`DocumentationAutosaveController` keeps a second copy, seeded from the
`draftRevision`/`diskRevision` props on the editor's first render and advanced
only by its own writes. Two faults follow:

1. On reopen the editor renders before the panel's `files.open` answers, so
   the props are `undefined` and the controller starts at 0, while the server
   session is at the revision the earlier autosaves left. Every edit is refused
   as stale. Retry calls `flush()`, which sends the same revision. Reproduced
   in E2E by holding `files.open` until the editor is up.
2. The panel's mount effect opens the session with a bare `files.open` and
   assigns its answer to `documentationSessionRef` unconditionally. A late
   answer can move the ref back behind an autosave that opened the session
   itself, and, unlike `openDocumentationSession`, it does not refuse a session
   that holds another window's unsaved draft.
3. Text view saves through the same server session (`serverFileGateway`)
   without touching `documentationSessionRef`, so a ref kept across a visit to
   Text view is stale on return.
4. A conflict or failure turns automatic saving off, and a successful Retry
   save never turns it back on, so later edits only save on blur or close.

The issue also names the panel's explicit save (`saveDocumentationDraft`)
moving the server revision without the controller. With the editor mounted,
that save delegates to the controller's `flush()`, so in today's code it does
not diverge (the save-shortcut E2E passes before the fix). It is still the
same class of fault, removed by the same decision.

## Goals / Non-Goals

**Goals:**

- One owner of the revisions a panel writes with: the panel's session object.
- Reopen, explicit save, Text-view save, Reload, Keep local and Retry all
  leave autosave writing at the session's current revision.
- A successful Retry save resumes automatic saving.

**Non-Goals:**

- Edits made by another window to the same shared server session. A stale
  refusal there protects that window's draft and keeps today's behaviour.
- Server-side session or protocol changes.
- The Document-view save shortcut not writing edits carried over from Text
  view (found while reproducing; separate issue).

## Decisions

1. **The controller holds no revisions.** `DocumentationAutosaveSession`
   becomes `edit(text)` and `save()`. The panel's adapter edits at
   `session.draftRevision` and saves at `session.diskRevision` /
   `session.draftRevision`, and updates the session object with each answer
   (as it already does). The controller keeps what it is for: debounce,
   ordering, one pipeline at a time, conflict/failure state.
   - *Alternative:* create the controller only after `files.open` answers, as
     the issue suggests. That fixes the reopen race but keeps two copies, so
     any later write the controller does not see (explicit save, a future
     writer) diverges again. Rejected.
   - *Alternative:* the controller asks the session for its revision through
     a getter. Same single owner, but leaves the controller passing a number
     the adapter can read itself. Rejected as indirection.
2. **`resolveConflict(kind, resolved: boolean)`.** The conflict banner
   already writes the Reload/Keep local answer into the panel's session; the
   controller only needs to know whether the server accepted it (`resolved`,
   required). An accepted choice resumes automatic saving, and an accepted
   Reload drops the pending text. A refused choice leaves the controller in
   conflict with Retry save. The `DocumentationAutosaveRevision` type is
   removed: the adapter's `edit`/`save` return nothing the controller reads.
3. **No session is opened at mount; the panel holds one only while in Document
   view.** The mount-time `files.open` effect is removed. The first write opens
   the session through `openDocumentationSession`, which refuses a session
   holding another window's draft (ADR-0205), and records it. The panel forgets
   its session (sets the ref to `undefined`) whenever it leaves Document view or
   its file, client or project changes, so a Text-view save or a reconnect never
   leaves a stale revision behind; the next write opens afresh at the server's
   current revision.
   - *Alternative:* keep the mount open and adopt its answer only if the ref is
     still empty. Breaks the Text-save and reconnect paths (the ref is never
     empty there) and still adopts another window's dirty session. Rejected.
   - *Alternative:* a generation counter so a late answer never overwrites a
     newer write. Fixes ordering but keeps the unchecked open. Rejected.
4. **A successful save turns automatic saving back on.** After Retry save (or a
   flush on blur) succeeds, the controller resumes arming its debounce for
   later edits.
5. **A refused write forgets the record; a stale edit reopens once.** When an
   edit is refused as `revision_conflict`, another writer of the shared session
   (another panel's Text save, another client) moved it. The adapter forgets
   its record and reopens through `openDocumentationSession`, then edits once
   more. That reopen refuses a draft still unsaved elsewhere, and the save
   still checks the disk it replaces (ADR-0195), so nothing is overwritten
   silently. Any other refused edit or save (except a disk change, which the
   conflict banner handles on the same session) also forgets the record, so
   Retry starts from a fresh open.
6. **A save goes to the session its edit went to.** The adapter keeps the
   session the last edit used, so a record forgotten between edit and save (a
   reconnect, a file change) does not strand the edit. Opens record their
   answer only if the panel has not forgotten its session since the open
   started (an epoch counter).
7. **An unrecorded draft offers the conflict choice.** When the open refuses a
   session holding a draft this panel did not record (another window's, or one
   this panel's earlier failed save left), the panel raises its existing
   conflict banner. In Document view, Reload and Keep local act on the server
   session even when the panel has no record of it: they open it directly
   (the one bare open left) and reload or keep its draft. Keep local then
   writes over that draft by the user's explicit choice.

No security or architectural boundary is crossed: revisions are an ordering
check inside the existing client/server file-session contract; the server
still refuses a stale edit.

## Risks / Trade-offs

- [Another window edits the shared session between this panel's writes] →
  unchanged: the edit is refused as stale and shown as a conflict.
- [The session object is replaced (`openSession` after eviction)] → the adapter
  reads `documentationSessionRef.current` at each call, so the new session's
  revisions are used.
- [The ref is cleared between an autosave's edit and its save, e.g. a reconnect]
  → the save goes to the session the edit used (Decision 6).
- [A stale edit is reopened and retried automatically] → only through the
  dirty-draft check and the save's disk check, so another writer's unsaved
  draft or saved change is never overwritten without the conflict choice.
- [The first autosave now also pays for `files.open`] → one extra round trip on
  the first edit of a visit to Document view; the mount effect already paid it.

## Migration Plan

None; client-only. Rollback is reverting the commit.

## Open Questions

None.
