# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-03
- Reviewer: Claude
- Change: websocket-ping-floods-are-dropped

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md - bytes from an unauthenticated network peer are untrusted; this change stops them exhausting server memory through pings

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

A dependency upgrade that adopts the library's bounded automatic-pong behaviour, plus a regression test.
