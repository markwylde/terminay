# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-04
- Reviewer: Claude (issue #805 workflow)
- Change: menus-bleed-into-their-button

## In-Force ADR Context Reviewed

- openspec/adr/0156-shared-ui-comes-from-one-package-measured-against-written-rules.md - shared controls live in the design system; this change applies it to every button-anchored panel
- openspec/adr/0157-ui-changes-are-reviewed-against-the-rules-by-a-read-only-model.md - rule 27's new wording is what that review measures against
- openspec/adr/0053-in-page-windows-share-one-modal-frame.md - popups are not in-page windows; unaffected
- openspec/adr/0159-management-windows-are-not-modal-and-dialogs-are.md - a popup stays non-modal; unaffected
- openspec/adr/0128-workflow-steps-form-a-dependency-graph-and-the-plans-shape-is-derived.md - names the workflow ⋯ options menu; its contents and removal flow are kept
- openspec/adr/0008-server-bundled-clients-and-protocol-blind-hosts.md - the change is renderer-only, inside the server-bundled UI

## Repository-Level ADRs Created

- openspec/adr/0166-a-panel-a-button-opens-is-the-shared-popup-anchored-to-it.md - every panel opened from a button is the shared Popup anchored to it, the popup marks its button, and no caret is drawn

## Notes

ADR-0156 is extended, not superseded.
