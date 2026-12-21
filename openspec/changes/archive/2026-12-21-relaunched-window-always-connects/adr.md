# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-21
- Reviewer: Claude (Opus 5.5)
- Change: relaunched-window-always-connects

## In-Force ADR Context Reviewed

- openspec/adr/0005-sandboxed-origin-bound-client-hosts.md - the milestone call is accepted only from the window's bound top-level document.
- openspec/adr/0011-security-trust-boundary-model.md - the renderer stays untrusted: main validates the closed set and records nothing else from it.
- openspec/adr/0008-server-bundled-clients-and-protocol-blind-hosts.md - the host still moves opaque frames; the handshake observer carries no frame content.
- openspec/adr/0018-one-workspace-bundle-many-server-connections.md - attached connections keep their own endpoints and are unchanged.
- openspec/adr/0047-a-window-is-one-server-running-the-host-bundle.md - the remote lane's replacement rules are unchanged.
- openspec/adr/0224-diagnostics-belong-to-the-server-and-desktop-follows-it.md - Local's records stay in Desktop's own history.

## Repository-Level ADRs Created

- openspec/adr/0227-a-window-reports-connection-milestones-from-a-closed-set.md - a renderer may name connection milestones from a closed set that main validates.

## Notes

The endpoint fix restores the documented behaviour of an existing fallback and needs no ADR.
