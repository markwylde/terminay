# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-04
- Reviewer: Claude (for markwylde)
- Change: holder-start-survives-unavailable-watch

## In-Force ADR Context Reviewed

- openspec/adr/0035-detached-session-holder-owns-ptys.md - the holder this launch starts; readiness observation is not prescribed.
- openspec/adr/0116-a-session-holder-takes-new-sessions-only-while-its-environment-is-healthy.md - holder health checks are unaffected.
- openspec/adr/0083-windows-x64-desktop-joins-the-matrix-and-holders-prove-themselves-both-ways.md - holder start-up probes still rely on readiness, which is unchanged.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Treating the directory watch as an optimisation, with the readiness descriptor and process events authoritative, is a local implementation choice.
