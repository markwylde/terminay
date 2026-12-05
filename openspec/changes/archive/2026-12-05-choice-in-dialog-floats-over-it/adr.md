# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-05
- Reviewer: Claude (agent), for issue #804
- Change: choice-in-dialog-floats-over-it

## In-Force ADR Context Reviewed

- openspec/adr/0166-a-panel-a-button-opens-is-the-shared-popup-anchored-to-it.md - every button-anchored panel is `Popup`; a popup opened from inside another stacks on it. This change extends stacking to a popup opened from inside a dialog.
- openspec/adr/0053-in-page-windows-share-one-modal-frame.md - modal, one at a time, stacked only by nesting. Consistent: the choice's popup is nested in the dialog.
- openspec/adr/0159-management-windows-are-not-modal-and-dialogs-are.md - dialogs are modal and stack above what opened them. Unchanged.

## Repository-Level ADRs Created

- openspec/adr/0175-a-choice-in-a-dialog-floats-over-the-dialog.md - a choice in a dialog opens the shared popup over the dialog, which keeps its size and place; there is no in-flow option list.

## Notes

ADR-0175 does not supersede ADR-0166. It reverses a change-level decision (delete-dialog-says-less, decision 4), which had no ADR.
