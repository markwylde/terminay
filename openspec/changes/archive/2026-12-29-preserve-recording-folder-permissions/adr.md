# ADR Review Manifest

## ADR Review Completed

- Date 2026-12-29
- Change `preserve-recording-folder-permissions`

## In-Force ADR Context Reviewed

- [ADR-0011](../../../adr/0011-security-trust-boundary-model.md) defines privileged filesystem authorization.
- [ADR-0047](../../../adr/0047-a-window-is-one-server-running-the-host-bundle.md) places recording ownership on the selected server. [ADR-0239](../../../adr/0239-a-desktop-window-may-manage-another-servers-devices-for-incident-response.md) supersedes its device-management policy in part.
- [ADR-0088](../../../adr/0088-terminay-state-files-are-replaced-durably-and-recovered-by-kind.md) governs durable writes. [ADR-0173](../../../adr/0173-a-failed-read-is-not-corrupt-state.md) supersedes its handling of unreadable state.
- [ADR-0164](../../../adr/0164-desktop-clipboard-images-live-in-an-owner-only-folder-for-a-day.md) describes private application-owned storage.
- [ADR-0204](../../../adr/0204-replacing-a-user-file-keeps-its-mode-and-uses-a-fixed-temporary-name.md) distinguishes user-controlled permissions from private state-file permissions.
- [ADR-0210](../../../adr/0210-a-recording-cast-is-flushed-when-it-ends-not-per-event.md) governs cast durability and recovery.

## Repository-Level ADRs Created

The directory creation fix follows the existing filesystem and recording decisions. No new durable ADR is needed.
