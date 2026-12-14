# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-14
- Reviewer: Claude (agent)
- Change: recordings-timeline-pages-every-recording

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md - server visibility stays enforced inside the server's recording adapter; clients cannot set it.
- openspec/adr/0028-no-polling-without-owner-approval.md - the timeline's existing on-screen re-read is not widened: still one request per tick.
- openspec/adr/0047-a-window-is-one-server-running-the-host-bundle.md - the timeline reads only its own server; a newer bundle against an older server falls back when `recordingId` is ignored.
- openspec/adr/0158-undo-is-a-removal-held-in-the-window-until-its-toast-is-gone.md - held removals leave the timeline and its count; a committed one lowers the total at once.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Lookup by id is a filter on the existing read-scoped list operation rather than a new operation.
