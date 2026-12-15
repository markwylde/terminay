# ADR-0209: Browser bundle storage is best-effort and pruned per session origin

Status: accepted
Date: 2026-12-15
Supersedes: none

## Context

The direct browser session host wrote every verified workspace bundle into a
Cache Storage cache per session origin and bundle id, and awaited the write
before mounting the workspace. Nothing launched from that cache, older bundles
were never deleted, and a quota rejection showed "Terminay could not start this
workspace" for a bundle that was verified and runnable (issue #1069).

## Decision

1. Archive verification gates the launch. Storing the verified bundle does not:
   the write runs after the launch is returned, and its outcome is a
   `persisted` promise that resolves `true` or `false` and never rejects.
2. Before writing, a store deletes the session origin's bundle caches other
   than a complete active bundle and the incoming one, so a full origin can
   recover. It publishes the active pointer only after every asset is written,
   then deletes the bundle the pointer replaced. A cache name belongs to an
   origin only when its remainder after the origin prefix is a valid, dot-free
   bundle id, and a stored pointer is trusted only when its bundle id is.
3. A failed write deletes its own cache and leaves the previous pointer. A
   pointer that cannot be read deletes nothing. A complete active bundle is not
   written again; an incomplete one is.

## Consequences

- Browser storage pressure can no longer stop a session from opening.
- Cache Storage holds at most one complete bundle per session origin after a
  successful write.
- A future offline launch from the cache must treat a missing bundle as normal,
  because the write is not guaranteed.
