# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-20
- Reviewer: Claude (agent)
- Change: ban-max-width

## In-Force ADR Context Reviewed

- openspec/adr/0171-docs-only-changes-run-only-the-specification-checks.md - which jobs a docs-only change runs. Superseded in part: the width-cap check is one more.
- openspec/adr/0214-every-change-validates-every-active-openspec-change.md - the pattern for a small job that waits on nothing. Superseded in part: a docs-only change runs four jobs, not three.
- No in-force ADR sets a width cap. The caps came from design rules 20 and 23.

## Repository-Level ADRs Created

- openspec/adr/0225-nothing-caps-a-width.md - `max-width` is banned, with no exceptions, and CI enforces it. Supersedes ADR-0171 and ADR-0214 in part.
