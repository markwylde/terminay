# ADR Review Manifest

## ADR Review Completed

- Date: 2026-11-30
- Reviewer: Claude
- Change: `switcher-lists-only-window-projects`

## In-Force ADR Context Reviewed

- openspec/adr/0071-a-running-terminal-always-has-a-place-someone-can-see.md - in force. Tabs lists terminals outside the window; the automation space is never a project. This change restores the second and keeps the first.
- openspec/adr/0040-home-tabs-are-device-local-presentation-in-their-own-dockview.md - Home tabs are opened through one handle; unchanged.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

ADR-0030 defined the automation space and is superseded for MCP reach; its placement rule is restated by ADR-0071 and the `automations` spec.
