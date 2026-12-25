# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-25
- Reviewer: Claude (for Mark Wylde)
- Change: add-lost-device-checklist

## In-Force ADR Context Reviewed

Screened by title and by their `Supersedes` fields; the ones below bear on this change.

- openspec/adr/0048-a-connection-belongs-to-a-window-and-authority-to-a-device.md - in force; each revocation is authorised by this device's trust on that server.
- openspec/adr/0047-a-window-is-one-server-running-the-host-bundle.md - in force; superseded in part by ADR-0237 for this change.
- openspec/adr/0230-an-optional-account-syncs-invites-a-server-mints-never-device-keys.md and openspec/adr/0231-signing-in-syncs-every-connection.md - in force; the account gains no authority.
- openspec/adr/0013-device-bound-host-approval-and-channel-only-credentials.md and openspec/adr/0011-security-trust-boundary-model.md - in force; no server-supplied bundle gains the lane.

## Repository-Level ADRs Created

- openspec/adr/0237-a-desktop-window-may-manage-another-servers-devices-for-incident-response.md
