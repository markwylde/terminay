# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-03
- Reviewer: Claude (agent)
- Change: dialog-actions-end-on-the-verb

## In-Force ADR Context Reviewed

- openspec/adr/0156-shared-ui-comes-from-one-package-measured-against-written-rules.md - the order lives in the package's rule 30 and its `Confirm`, and product dialogs follow the written rule.
- openspec/adr/0157-ui-changes-are-reviewed-against-the-rules-by-a-read-only-model.md - the PR's changed lines get the UI adherence review against the amended rule.
- openspec/adr/0159-management-windows-are-not-modal-and-dialogs-are.md - defines what is a dialog, which is the scope of the new order; management windows keep page rules.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Button order is a UI rule, and ADR 0156 makes the package's rules the one source for those. Changing rule 30 changes no architecture, boundary or contract, so it is recorded in the rules and this change rather than in a new ADR.
