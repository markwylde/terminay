# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-18
- Reviewer: Claude (Opus 5.5)
- Change: home-tab-strip-overflow

## In-Force ADR Context Reviewed

- openspec/adr/0040-home-tabs-are-device-local-presentation-in-their-own-dockview.md - Home tabs stay renderer-only presentation in Home's own Dockview; this change keeps all behaviour inside that host and touches no project lifecycle.
- openspec/adr/0186-home-collection-pages-share-one-frame-and-view-vocabulary.md - section pages are unaffected; only the tab row and draft reuse change.
- openspec/adr/0166-a-panel-a-button-opens-is-the-shared-popup-anchored-to-it.md - leaves Dockview's tab overflow menu outside the shared popup; this change keeps that menu as is.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

- The tab-row rule comes from design-system rules 13 and 51 (tabs never scroll), not a new architectural commitment.
