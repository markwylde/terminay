# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-04
- Reviewer: Claude (on behalf of markwylde)
- Change: direct-signaling-host-is-loopback-only

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md - the "Server ↔ hosted signaling" row: host registration prevents endpoint substitution, and a compromised relay may cause only bounded denial of service. #756 broke that on the direct endpoint, because a LAN peer could hold the host slot until restart.
- openspec/adr/0015-self-hosted-direct-signaling-exposure.md - the direct endpoint is data-blind with one registered host; it did not say who may register.
- openspec/adr/0013-device-bound-host-approval-and-channel-only-credentials.md - no credential is added to any HTTPS or signaling path by this change.

## Repository-Level ADRs Created

- openspec/adr/0167-the-direct-signaling-host-is-the-server-itself-reached-over-loopback.md - direct host registration is accepted only from a loopback peer; adds to ADR-0015.

## Notes

- No in-force ADR is superseded.
