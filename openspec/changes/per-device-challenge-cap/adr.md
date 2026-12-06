# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-06
- Reviewer: DeepSeek (OpenCode)
- Change: per-device-challenge-cap

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md — the `Server ↔ remote device/WebRTC` row requires bounded channels and closed revoked peers. Bounding one device's pending challenges is admission control inside that boundary; it changes no key, transcript, credential path, or admission rule.
- openspec/adr/0013-device-bound-host-approval-and-channel-only-credentials.md — challenges and tickets stay server-owned and cross only transport-authenticated channels. The per-device bound and the single-use-on-attempt rule keep that contract; they add no new credential path.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Highest sequence number in use before this change: 0186.
