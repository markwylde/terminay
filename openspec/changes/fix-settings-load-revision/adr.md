# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-06
- Reviewer: Claude (DeepSeek V4.1 Flash)
- Change: fix-settings-load-revision

## In-Force ADR Context Reviewed

- openspec/adr/0153-a-bots-trigger-write-checks-that-triggers-own-revision.md - a write is checked against the revision of the state it changes; this change orders reads against the same monotonic revision.
- openspec/adr/0173-a-failed-read-is-not-corrupt-state.md - a read is not authoritative over the bytes it did not see; a stale read must not overwrite newer state.
- openspec/adr/0115-settings-are-organised-by-the-place-that-stores-them.md - server settings stay server-owned; this change does not move any setting's authority.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change. The change applies the existing revisioned-state contract to the client's read/observe ordering.

## Notes

- The revision guard is local to the two clients that observe revisioned state; no new shared abstraction or protocol change was needed.
