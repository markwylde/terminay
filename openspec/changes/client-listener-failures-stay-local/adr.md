# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-04
- Reviewer: Claude (agent)
- Change: client-listener-failures-stay-local

## In-Force ADR Context Reviewed

- openspec/adr/0008-server-bundled-clients-and-protocol-blind-hosts.md - the client stays server-bundled and the host stays protocol-blind; listener dispatch is inside the bundled client and unaffected.
- openspec/adr/0005-sandboxed-origin-bound-client-hosts.md - no host or origin change.

## Repository-Level ADRs Created

- None: isolating listener failures is a local robustness fix inside client-core, not a durable architectural decision.

## Notes

The error reporting default (`reportError`, else `console.error`) follows the host environment and adds no new host capability.
