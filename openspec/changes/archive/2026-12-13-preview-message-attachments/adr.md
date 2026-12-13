# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-13
- Reviewer: Claude
- Change: preview-message-attachments

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md - every renderer is untrusted at privileged boundaries; previews stay sandboxed
- openspec/adr/0038-app-views-run-in-a-self-sandboxing-proxy.md - HTML attachments render in the same opaque-origin proxy frame
- openspec/adr/0042-file-previews-that-run-script-use-the-app-view-sandbox.md - file-viewer HTML preview contract reused unchanged
- openspec/adr/0040-home-tabs-are-device-local-presentation-in-their-own-dockview.md - preview tabs are Home tabs, dropped on restore
- openspec/adr/0061-a-notification-is-a-server-owned-record-published-after-a-settle-period.md - decision 4 superseded in part by ADR-0203
- openspec/adr/0100-a-notification-belongs-to-one-terminal-or-one-bot.md - decision 1 superseded in part by ADR-0203
- openspec/adr/0093-bots-communicate-through-a-durable-message-log.md - attachments are durable by id, so a restored tab can read again
- openspec/adr/0130-desktop-saves-renderer-bytes-through-a-streamed-host-save.md - the renderer still never receives the saved path
- openspec/adr/0160-a-file-outside-the-project-is-read-through-a-terminal-scoped-single-file-grant.md - grants are not reused; attachments never become file sessions

## Repository-Level ADRs Created

- openspec/adr/0201-message-attachments-preview-through-the-file-viewers-sandboxed-preview.md - previewable attachments render read-only from in-memory bytes through the file viewer's sandboxed Preview; the kind comes from the name, checked against the content
- openspec/adr/0202-a-committed-host-save-yields-a-window-bound-reveal-and-open-token.md - a kept save returns an opaque document-bound token, the only thing reveal, open (limited to document and image types) and release accept
- openspec/adr/0203-a-window-may-hold-client-local-saved-file-notifications.md - saved-file notifications are window-local; supersedes ADR-0100 (notifications) decision 1 and ADR-0061 decision 4 in part

## Notes

ADR-0202 builds on ADR-0130 and leaves its path rule in force. ADR-0203 is the only supersession.
