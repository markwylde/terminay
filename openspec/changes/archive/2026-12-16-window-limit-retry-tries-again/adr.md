# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-16
- Reviewer: Claude
- Change: `window-limit-retry-tries-again`

## In-Force ADR Context Reviewed

- openspec/adr/0047-a-window-is-one-server-running-the-host-bundle.md - recovery stays scoped to the window's binding in Desktop main.
- openspec/adr/0048-a-connection-belongs-to-a-window-and-authority-to-a-device.md - the server's window identity and admission, including its window limit, are unchanged.
- openspec/adr/0028-no-polling-without-owner-approval.md - the refusal is not retried on a timer; only a user action makes an attempt.
- openspec/adr/0005-sandboxed-origin-bound-client-hosts.md - only the bound document can ask for recovery; that check is untouched.
- openspec/adr/0008-server-bundled-clients-and-protocol-blind-hosts.md - Desktop main stays protocol-blind; it only decides whether to make an attempt.
- openspec/adr/0013-device-bound-host-approval-and-channel-only-credentials.md - the fresh attempt uses the same device-bound reconnect.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.
