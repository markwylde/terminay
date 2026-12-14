# ADR-0205: The server evicts idle file sessions and ends them with their project

Status: accepted
Date: 2026-12-13

## Context

The file adapter keeps one server-owned session per canonical project path
(ADR-0192) and allows 1024 of them. Sessions are shared: every panel, client
and the desktop gateway that opens a path gets the same session id. Nothing
removed a session. No client sent `files.close`, project release kept the
adapter's records, and each session kept the bytes of its last save. After 1024
distinct files had been saved, every save of a new file failed until restart
(issue #1031).

## Decision

1. **The session table is in use order, and a full table evicts the least
   recently used clean session.** A session with an unsaved draft is never
   evicted. An open is refused only when every session is dirty. An evicted id
   answers `not_found`, like any unknown id, and a client that still needs the
   file opens it again.
2. **A session holds no file bytes after its save.** It reads from disk when
   it next needs the content.
3. **Releasing a project disposes its sessions,** dirty ones included. A
   disposed session refuses every operation, including a save already in
   flight, so nothing writes through a released project's storage.

Alternatives rejected:

- **Clients close sessions when their panel closes.** A session has no owner.
  A close from one panel ends it under another panel or a gateway save, and a
  client that crashes never closes.
- **Reference-count sessions per client.** This needs client identity and
  reliable release on disconnect. Eviction gives the same bound without either.
- **Raise the limit.** That only delays the failure.

## Consequences

- A client that keeps a session id across idle time must handle `not_found` by
  opening the file again. The Documentation view does.
- The file session limit now bounds unsaved drafts, not files ever opened.
- Only unsaved drafts hold slots for good, so a client whose save fails must not
  leave its draft in the server session. The desktop gateway reloads the session
  after any failed save.
- A client that reopens an ended session must not edit over another client's
  draft in the session it gets back.
