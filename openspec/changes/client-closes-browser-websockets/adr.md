# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-03
- Reviewer: Claude
- Change: client-closes-browser-websockets

## In-Force ADR Context Reviewed

- openspec/adr/0008-server-bundled-clients-and-protocol-blind-hosts.md - the web and renderer clients run the shared client-core transport in a browser, which is why the browser WebSocket rules apply
- openspec/adr/0011-security-trust-boundary-model.md - no trust boundary changes; only the wire close code and reason of a client close change

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

A correctness fix to the client transport's close-code mapping and close-reason length, with a regression test against a real browser-rules WebSocket.
