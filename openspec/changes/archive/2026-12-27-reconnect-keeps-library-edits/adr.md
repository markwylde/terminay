# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-27
- Reviewer: Claude (agent), for markwylde
- Change: reconnect-keeps-library-edits

## In-Force ADR Context Reviewed

- openspec/adr/0047 - a window is one server running the host bundle; the editors stay in that UI.
- openspec/adr/0115 - Settings is organised by the server that stores a setting; stores are keyed the same way.
- openspec/adr/0128 - workflow dependencies are derived on save; a resend derives them the same way.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Unsaved edits are retained in renderer memory only.
