# ADR Review Manifest

## ADR Review Completed

- Date: 2026-11-29
- Reviewer: Claude (for Mark Wylde)
- Change: resizable-bot-side-panes

## In-Force ADR Context Reviewed

- openspec/adr/0040-home-tabs-are-device-local-presentation-in-their-own-dockview.md - bot tabs are Home tabs; their pane widths are device-local presentation.
- openspec/adr/0047-a-window-is-one-server-running-the-host-bundle.md - the change is renderer-only within the host bundle.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The widths join the existing `terminay.view.column-widths.v1` store. Review was
targeted at the ADRs on Home presentation and host bundles.
