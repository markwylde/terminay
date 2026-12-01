# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-01
- Reviewer: Claude Code
- Change: design-epic-review-fixes

## In-Force ADR Context Reviewed

- 0156 shared UI comes from one package measured against written rules: every fix here either moves a screen onto a package part or changes the package and its rules together. The package changes (no header cap, the unnamed first section, `data` on a `FilterStrip` option) are shown in the kitchen sink and measured by `e2e/design-system.spec.ts`. The rules' numbers and titles are unchanged; rules 2, 20, 23, 26 and 54 gain the decisions made during the epic.
- 0157 UI changes are reviewed against the rules by a read-only model: the review ran on this change, and its "Must fix" findings were fixed.
- 0158 Undo is a removal held in the window until its toast is gone: the phone's Automations and Recordings pages now host that toast, so they use the same held removal. Nothing about the hold, its timing or what the server is told changes.

## Repository-Level ADRs Created

None. No decision here is new architecture: the change applies ADRs 0156 and 0158 to places they had not reached.

## Notes

Highest number in use before this change: 0158.
