# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-05
- Reviewer: DeepSeek (agent)
- Change: cli-provider-utf8-chunks

## In-Force ADR Context Reviewed

- Highest ADR sequence number: 0181.
- `openspec/adr/0014-declared-provider-capabilities-proven-against-real-clis.md`
  - provider CLIs are exercised as real processes; this change keeps that
  execution path and only fixes how its output bytes are decoded.
- `openspec/adr/0011-security-trust-boundary-model.md` - no trust boundary is
  crossed; the change stays inside Terminay Server's provider-subprocess
  handling.
- No in-force ADR covers provider output decoding.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this
  change.

## Notes

A one-line stream-decoding fix with a regression test; the spec delta records
the behaviour.
