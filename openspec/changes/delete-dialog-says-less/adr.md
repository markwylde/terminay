# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-02
- Reviewer: Claude (agent)
- Change: delete-dialog-says-less

## In-Force ADR Context Reviewed

- openspec/adr/0156-shared-ui-comes-from-one-package-measured-against-written-rules.md - the delete question moves onto the package's Confirm and Choice; the new dialog layout lives in the package with a kitchen sink entry.
- openspec/adr/0157-ui-changes-are-reviewed-against-the-rules-by-a-read-only-model.md - the PR's changed lines get the UI adherence review.
- openspec/adr/0159-management-windows-are-not-modal-and-dialogs-are.md - the question is a dialog, so it stays modal.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Making `Confirm` accept a control and giving `Choice` a dialog layout extend existing shared parts; they do not change where UI lives or how it is checked. Opening a dialog's choice in place (design decision 4) keeps the package's one-overlay rule as it is; it is recorded in the design, not as a new durable decision.
