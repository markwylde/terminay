# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-22
- Reviewer: Mark Wylde
- Change: optional-account-sync

## In-Force ADR Context Reviewed

- openspec/adr/0005-sandboxed-origin-bound-client-hosts.md - host actions are closed and origin-bound
- openspec/adr/0008-server-bundled-clients-and-protocol-blind-hosts.md - Desktop main holds no feature client, so minting uses the device lane
- openspec/adr/0011-security-trust-boundary-model.md - hosted services stay untrusted
- openspec/adr/0012-pwa-framed-session-host.md - the manager vault and closed frame schema
- openspec/adr/0013-device-bound-host-approval-and-channel-only-credentials.md - narrowed: an invite may stand in for the match code
- openspec/adr/0028-no-polling-without-owner-approval.md - records are fetched on events
- openspec/adr/0048-a-connection-belongs-to-a-window-and-authority-to-a-device.md - authority stays with the device
- openspec/adr/0088-terminay-state-files-are-replaced-durably-and-recovered-by-kind.md - the invite store and account record are state files
- openspec/adr/0120-every-server-host-serves-runtime-exposure-control-over-the-application-protocol.md - both server hosts serve the notice and revocation
- openspec/adr/0136-hosted-manager-and-session-hosts-are-explicit-configuration.md - the sign-in follows the configured App Server

## Repository-Level ADRs Created

- openspec/adr/0230-an-optional-account-syncs-invites-a-server-mints-never-device-keys.md - optional account, invites instead of keys, ciphertext-only storage, revocation ends invites

## Notes

- ADR-0013 is unedited; ADR-0230 supersedes its second decision in part.
