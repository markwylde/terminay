# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-14
- Reviewer: Claude (for Mark Wylde)
- Change: attached-connections-recover-after-loss

## In-Force ADR Context Reviewed

- openspec/adr/0047-a-window-is-one-server-running-the-host-bundle.md - in tension: it removes attached connections, while the main spec and the shipped attach path keep them. This change neither adds attach surface nor removes it; it fixes the lifetime of the existing path. Recorded as an open question in design.md.
- openspec/adr/0048-a-connection-belongs-to-a-window-and-authority-to-a-device.md - kept and reinforced: a connection belongs to one window's current document, is released with it, and an aborted open no longer races the next document's handshake for the same device.
- openspec/adr/0018-one-workspace-bundle-many-server-connections.md - superseded by ADR-0047; read for the origin of the attached model.
- openspec/adr/0130-desktop-saves-renderer-bytes-through-a-streamed-host-save.md - same per-document release trigger (main-frame navigation, render-process-gone) reused here.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

A lifecycle bug fix inside main's per-window registry; no new boundary or protocol.
