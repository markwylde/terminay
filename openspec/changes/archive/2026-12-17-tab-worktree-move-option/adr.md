# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-17
- Reviewer: Claude Opus 5.5 (workflow agent)
- Change: tab-worktree-move-option

## In-Force ADR Context Reviewed

Depth of review: ADR titles up to 0217 were screened by scope, and the ones below were read.

- openspec/adr/0049-a-folder-groups-panels-and-is-not-an-identity-boundary.md - the server may move a panel between folders on its own and a folder carries no authority, so a tab may decline that move without affecting any boundary.
- openspec/adr/0051-terminay-observes-agents-and-does-not-instrument-them.md - attribution of a worktree to a terminal stays with the terminal and Git; this change does not touch it.
- openspec/adr/0059-a-workspace-change-reaches-every-layer-as-the-change.md - the choice is written with `panel.update` and travels in that commit's change record.
- openspec/adr/0214-every-change-validates-every-active-openspec-change.md - the active `linked-folders` change must still validate, now and after this change is archived.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change. It adds one optional field to a panel and one check to an existing decision.

## Notes

The highest ADR sequence number in use is 0217.
