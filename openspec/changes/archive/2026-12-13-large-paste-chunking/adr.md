# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-13
- Reviewer: Claude
- Change: large-paste-chunking

## In-Force ADR Context Reviewed

- openspec/adr/0162-a-server-ui-reads-the-clipboard-only-for-a-paste-the-host-saw.md - the browser native paste is claimed from the trusted event's own `clipboardData`; no new clipboard read, grant or preload call.
- openspec/adr/0132-desktop-pastes-into-a-bot-desktop-through-the-terminal-paste-bridge.md - in force except the part ADR-0162 superseded; the Desktop terminal paste bridge is unchanged.
- openspec/adr/0023-server-owned-clipboard-scratch.md and openspec/adr/0113-dropped-files-are-a-streamed-scratch-write-on-the-terminals-own-server.md - the browser image-paste and file-paste upload paths that share `handleNativeTerminalPaste` are unchanged.
- openspec/adr/0011-security-trust-boundary-model.md - input stays in the renderer's per-panel queue on the existing attachment; no boundary moves.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The bound "no single attachment write exceeds one paste chunk" is a client-side invariant recorded in the `terminal-workspace` requirements this change modifies.
