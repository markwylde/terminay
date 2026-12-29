# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-29
- Change: dictation-worker-recovery

## In-Force ADR Context Reviewed

- [ADR-0011](../../../adr/0011-security-trust-boundary-model.md) keeps privileged provider processing on the server.
- [ADR-0079](../../../adr/0079-desktop-macos-floor-follows-electron-to-macos-13.md) defines the supported Apple Silicon Desktop environment.
- [ADR-0142](../../../adr/0142-custom-dictation-tls-policy-is-request-local.md) keeps custom dictation network policy scoped to its provider request.

## Repository-Level ADRs Created

The change applies the existing server and provider boundaries to the worker lifecycle. The implementation decision is recorded in design.md.
