# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-14
- Reviewer: DeepSeek V4.1 Flash (workflow agent)
- Change: explorer-watch-cleanup

## In-Force ADR Context Reviewed

- openspec/adr/0022-watch-do-not-poll.md - the Explorer observes through server-owned watches; a watch the client no longer needs must be stopped, not left polling for the client.
- openspec/adr/0059-a-workspace-change-reaches-every-layer-as-the-change.md - each layer's work is proportional to the change; the watch effect is keyed on the expanded set, so a watch that set no longer contains is work the layer should not keep doing.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change. The fix applies the existing watch-lifecycle contract of the Explorer.

## Notes

The two races are client-side lifecycle bugs in one React effect; no server,
protocol, or architectural contract changes.
