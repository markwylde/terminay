# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-11
- Reviewer: Claude (issue #1010)
- Change: pairing-token-retires-with-its-room

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md - First pairing needs one-time pairing material plus approval. A pairing secret that outlives its room breaks "one-time".
- openspec/adr/0013-device-bound-host-approval-and-channel-only-credentials.md - Pairing grants a device credential; later access uses the device, not the pairing secret. This change makes the listener enforce that for the startup token.
- openspec/adr/0015-self-hosted-direct-signaling-exposure.md - Direct exposure serves on the same authenticated listener under the ADR-0013 invariants. Rotating the room on a direct-exposed server now retires the startup token there too.
- openspec/adr/0120-every-server-host-serves-runtime-exposure-control-over-the-application-protocol.md - A client can expose a not-yet-exposed standalone server, which rotates the startup room. This change makes that rotation retire the startup token, consistent with "a replaced link grants nothing".

## Repository-Level ADRs Created

- None: no durable architectural decision is introduced. The change wires an existing, documented hook to the existing pairing store.

## Notes

The room's state in the server's pairing store is the single authority for whether the startup pairing token is still live.
