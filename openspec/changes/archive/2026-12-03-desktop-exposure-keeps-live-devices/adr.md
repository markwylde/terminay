# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-03
- Reviewer: Claude (agent)
- Change: desktop-exposure-keeps-live-devices

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md - device trust is server-owned; the fix keeps the server's own registry as the only source of which devices may sign in.
- openspec/adr/0013-device-bound-host-approval-and-channel-only-credentials.md - a device is trusted only after host approval; carrying the live registry means no device regains trust without that approval.
- openspec/adr/0120-every-server-host-serves-runtime-exposure-control-over-the-application-protocol.md - exposure control (rotate, revoke, reset) is unchanged; only the device list a rebuilt exposure starts with changes.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Carrying the replaced exposure's device registry into its replacement is a correctness fix inside one class, recorded in design.md.
