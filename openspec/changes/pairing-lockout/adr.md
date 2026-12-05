# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-05
- Reviewer: DeepSeek OpenSpec workflow (review manifest author)
- Change: pairing-lockout

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md - the remote-device boundary and the invariant that device keys, approval, and reconnect grants are protected; the pairing secret is a credential on that boundary.
- openspec/adr/0013-device-bound-host-approval-and-channel-only-credentials.md - credentials travel only on transport-authenticated channels after host approval; the lockout bounds online guessing against a pairing room before any device-key work.
- openspec/adr/0015-self-hosted-direct-signaling-exposure.md - direct exposure shares one device registry, approval queue, and pairing policy with hosted exposure, so the lockout applies to both without a mode split.
- openspec/adr/0048-a-live-connection-belongs-to-a-client-window-authority-belongs-to-the-device.md - authority belongs to the device; the store's per-room lockout protects the credential a device is enrolling with and cannot revoke an already-authenticated peer.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The change makes the store's existing bounded-failure lockout run on the
non-consuming availability check as well as the consuming admission, using a
shared internal helper. It keeps the room state model, the 256-bit secret, the
`consumePairing` rate-limiter layer, and the enrollment order unchanged, so it
does not alter the trust-boundary contract those ADRs record.
