# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-06
- Reviewer: Claude Opus (proposal review), recorded by the task agent
- Change: keep-approval-notifications-after-a-failed-rotate

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md - the remote-device boundary; approval notifications are a host-side projection of an event that already crossed the transport-authenticated boundary, not a new credential path.
- openspec/adr/0013-device-bound-host-approval-and-channel-only-credentials.md - the approval decision travels only on transport-authenticated data channels; this change does not move that decision, only which exposure object the host listens on.
- openspec/adr/0015-self-hosted-direct-signaling-exposure.md - direct and hosted exposure share one device registry, approval queue, and pairing policy; the fix is in the shared Desktop projection over both, with no mode split.
- openspec/adr/0048-a-connection-belongs-to-a-window-and-authority-to-a-device.md - authority belongs to the device; the replacement's devices are carried as before and this change does not alter revocation or admission.
- openspec/adr/0120-every-server-host-serves-runtime-exposure-control-over-the-application-protocol.md - Desktop drives exposure control for the server; the ordering fix keeps that control surface truthful after a failed rotate.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change. The fix binds existing host-side listeners to the correct exposure object after a start succeeds; it introduces no new boundary, contract, pattern, or dependency.

## Notes

The change moves the approval listener binding in
`DesktopServerOwnedExposure.register` to after `startHostedPairingHost`
resolves, and narrows when a replacement takes over the notifications: only a
replacement that starts does. It leaves the replacement, device-carry,
revocation, signaling, and new-session-origin behavior unchanged, so it does not
alter the trust-boundary contract those ADRs record.
