# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-01
- Reviewer: Claude Code
- Change: design-epic-findings

## In-Force ADR Context Reviewed

- 0156 shared UI comes from one package measured against written rules: every fix here moves a screen onto a package part or a token, or changes wording to what the rules say. The one package addition (`Choice bare`) has a kitchen-sink entry and a test. No rule's number, title or text changes.
- 0157 UI changes are reviewed against the rules by a read-only model: the review runs on the pull request; it was not run locally for this change.
- 0158 Undo is a removal held in the window until its toast is gone: unchanged. A recording's row label is "Delete" on both layouts and still offers Undo.
- 0125 compact drawers and sheets are navigation surfaces: the edge drawer keeps its place in the stack; only how its layer is written changes.

## Repository-Level ADRs Created

None in this part of the change.

## Notes

Highest number in use before this change: 0158.
