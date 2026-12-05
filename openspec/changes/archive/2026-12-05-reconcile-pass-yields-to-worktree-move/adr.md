# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-05
- Reviewer: Claude Code
- Change: reconcile-pass-yields-to-worktree-move

## In-Force ADR Context Reviewed

- openspec/adr/0028-no-polling-without-owner-approval.md - the fix adds no timer or watcher; an abandoned pass is re-run only by the existing resume/loop path.
- openspec/adr/0049-a-folder-groups-panels-and-is-not-an-identity-boundary.md - folders stay grouping only; moving panels to General is still the response to a real removal.
- openspec/adr/0050-a-project-reaches-its-repositorys-worktrees-through-server-resolved-folder-roots.md - the reconciler keeps folder links in step with server-resolved worktree paths; this change only prevents stale listings from undoing a relink.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Abandoning a stale pass is a tactical concurrency fix inside one class.
