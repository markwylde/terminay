# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-10
- Reviewer: Claude (issue #1009)
- Change: loopback-only-pairing-authority

## In-Force ADR Context Reviewed

- openspec/adr/0013-device-bound-host-approval-and-channel-only-credentials.md - Requires host approval for first pairing and allows HTTP device endpoints only on the loopback local-UI server. This change enforces that commitment by checking the peer address, so it still holds when the listener is bound off loopback.
- openspec/adr/0015-self-hosted-direct-signaling-exposure.md - Direct exposure serves signaling on the authenticated listener's own HTTPS origin, and every hosted credential invariant applies unchanged. This change closes the gap where binding that listener off loopback also exposed HTTP enrolment and the pairing-token bearer.

- openspec/adr/0011-security-trust-boundary-model.md - The trust-boundary model. A peer's network location is not authentication; first pairing needs fragment plus approval.
- openspec/adr/0167-the-direct-signaling-host-is-the-server-itself-reached-over-loopback.md - Introduced `isLoopbackPeerAddress` and the kernel-address rule, and records that a same-machine proxy or forwarder collapses peers onto loopback. This change reuses that rule and carries the same operator caveat into the runbook.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change. It enforces the existing ADR-0013 boundary and reuses the loopback-peer rule the direct relay already applies.

## Notes

Pairing authority is judged by the kernel-reported peer address, never by a request header. That is the same rule the direct relay uses for host registration.
