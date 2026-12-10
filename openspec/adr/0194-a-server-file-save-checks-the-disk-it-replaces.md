# ADR-0194: A server file save checks the disk it replaces

Status: accepted
Date: 2026-12-10

## Context

The server owns file sessions (ADR-0192). Their full save wrote the draft
without looking at the file it replaced, and only a client watch round trip
could flag an external rewrite. An agent or `git checkout` that rewrote an open
file just before a save lost its change, and the save reported success
(issue #1028). The server-side conflict path existed but no watch fed it, and
the client never said which disk state its draft was based on — a Text save
opens its server session at save time, after the rewrite.

## Decision

1. **A full save carries the disk state its draft is based on.** `files.save`
   takes an optional `expectedDiskState` (size and modification time) that the
   client read. The server stats the file before writing; a difference refuses
   the save with `save_precondition`, keeps the draft and marks the session
   conflicted. A match means the draft is based on the current disk, and the
   save writes.
2. **Without a declared base, the session's recorded state is the base.** A
   file session records the size, modification time and host identity it last
   read or wrote, and restats after its own write so its next save, and the
   watch echo of that write, see no change.
3. **A failed pre-save stat fails closed** without a conflict and keeps its
   cause, so storage permission failures stay named (ADR-0150).
4. **Server watch events drive open sessions.** The file adapter subscribes to
   the server's file observations; an event for an open session's path, in the
   same server, project and folder, makes the session restat and apply a real
   difference as an external change.
5. **Hosts supply file identity** from device plus inode in their storage stat, as an opaque per-process token so clients never see host inode numbers.

Alternatives rejected:

- **Rely on the client's watch alone.** It cannot close the race between an
  external write and its own save.
- **Require a disk revision on `files.edit`.** A client saving through a
  session it opens at save time has no prior revision to send.
- **Content hashing before every save.** Correct but reads up to the draft
  limit on every save.

## Consequences

- Every full-save caller should declare its base; one that does not gets the
  recorded-state check only.
- A narrow window between the stat and the atomic rename remains; no portable
  compare-and-swap rename exists.
