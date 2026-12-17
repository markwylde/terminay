# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-17
- Reviewer: Claude Opus 5.5 (workflow agent)
- Change: task-view-watch-cleanup

## In-Force ADR Context Reviewed

- openspec/adr/0028-no-polling-without-owner-approval.md - supersedes ADR-0022. Decision 6 (whatever starts observing also stops it) is the contract this fix restores; Decision 4 (unobservable means on demand, not sampled) bounds the failure fallback to one catch-up rescan.
- openspec/adr/0059-a-workspace-change-reaches-every-layer-as-the-change.md - each layer's work is proportional to the change; a watch for a directory the task view no longer watches is work the server should not keep doing.
- openspec/adr/0214-every-change-validates-every-active-openspec-change.md - `openspec validate --all` must pass for the change to merge.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change. The fix applies the existing watch-lifecycle and no-polling contracts, as #1067 did for the Explorer.

## Notes

Client-side lifecycle bug in one React effect; no server, protocol, or
architectural contract changes.
