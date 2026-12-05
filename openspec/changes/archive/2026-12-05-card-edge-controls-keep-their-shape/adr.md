# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-05
- Reviewer: Claude (agent)
- Change: card-edge-controls-keep-their-shape

## In-Force ADR Context Reviewed

- openspec/adr/0175-a-choice-in-a-dialog-floats-over-the-dialog.md - a design-system layout decision; unaffected, this change does not touch choices in dialogs.
- openspec/adr/0174-the-ui-review-looks-at-the-running-app.md - UI review measures the running app; the new checks run in the real app and the kitchen sink.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The fix narrows one stylesheet rule; it sets no new pattern beyond the existing design-system card contract.
