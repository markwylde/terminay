# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-19
- Reviewer: Claude (Opus 5.5)
- Change: home-sidebar-toggle-name

## In-Force ADR Context Reviewed

- openspec/adr/0156-shared-ui-comes-from-one-package-measured-against-written-rules.md - product screens use the package's controls instead of drawing their own; this change moves Home's toggle onto `SidebarToggle`.
- openspec/adr/0040-home-tabs-are-device-local-presentation-in-their-own-dockview.md - Home's presentation is device-local; the toggle reads that state and stores nothing new.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

- The control and its pressed state come from design-system rule 35.
