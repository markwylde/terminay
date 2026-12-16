# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-05
- Reviewer: Claude (agent)
- Change: resume-refused-when-reply-cannot-carry-it

## In-Force ADR Context Reviewed

- openspec/adr/0095-session-holders-retain-bounded-terminal-presentation-in-memory.md - the fresh presentation a refused resume falls back to is the existing bounded checkpoint; unchanged.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Applying the existing initial-replay bound to resumes is a tactical fix inside
the existing refusal contract; the spec delta records the behaviour.
