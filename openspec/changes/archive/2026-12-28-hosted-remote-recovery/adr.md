# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-28
- Reviewer: Claude (for Mark Wylde)
- Change: hosted-remote-recovery

## In-Force ADR Context Reviewed

- openspec/adr/0028-no-polling-without-owner-approval.md - engaged: no ping or new timer poll; the retry without an attempt limit is put to the owner.
- openspec/adr/0011-security-trust-boundary-model.md - engaged: the relay stays untrusted and diagnostics carry a class only.
- openspec/adr/0015-self-hosted-direct-signaling-exposure.md - engaged: its relay refuses by close 1008.
- openspec/adr/0120-every-server-host-serves-runtime-exposure-control-over-the-application-protocol.md - engaged: startup alone tolerates unreachable signaling.
- openspec/adr/0041-liveness-deadlines-count-only-time-the-measurer-was-running.md - engaged: the silence deadline does not count time the server was asleep.
- openspec/adr/0048-a-connection-belongs-to-a-window-and-authority-to-a-device.md - engaged: releasing a finished peer frees only that window.
- openspec/adr/0167-the-direct-signaling-host-is-the-server-itself-reached-over-loopback.md - not affected: the direct host gets the same retry behaviour and never arms the deadline.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.
