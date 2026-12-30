# ADR Review Manifest

## ADR Review Completed

- Date 2026-12-30
- Change `keep-current-ansi-screen`

## In-Force ADR Context Reviewed

- `openspec/adr/0044-output-path-work-is-proportional-to-the-output-event.md` keeps output-path work bounded. Serialization runs on demand for a read.
- `openspec/adr/0095-session-holders-retain-bounded-terminal-presentation-in-memory.md` establishes bounded canonical presentation and recovery.
- `openspec/adr/0245-unattached-terminal-query-replies-belong-to-the-server.md` scopes server replies to the owning terminal. Presentation reads are observational.

## Repository-Level ADRs Created

No durable architectural decision was needed for ANSI read truncation.
