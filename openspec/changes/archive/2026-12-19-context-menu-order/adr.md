# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-19
- Reviewer: Claude Opus 5.5 (workflow agent)
- Change: context-menu-order

## In-Force ADR Context Reviewed

Depth of review: ADR titles up to 0218 were screened by scope, and the ones below were read.

- openspec/adr/0156-shared-ui-comes-from-one-package-measured-against-written-rules.md - the UI rules are the one written source; this change makes the app's point menu follow rule 27.
- openspec/adr/0166-a-panel-a-button-opens-is-the-shared-popup-anchored-to-it.md - right-click menus open at the pointer through the package's context menu or the app's point menu, and no caret points at a button. The submenu mark sits at the end of a row and points at no button.
- openspec/adr/0162-a-server-ui-reads-the-clipboard-only-for-a-paste-the-host-saw.md - Paste from the menu stays a click the host observes; only how the item is drawn changes.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change. It makes an existing component follow an existing rule.

## Notes

The highest ADR sequence number in use is 0218.
