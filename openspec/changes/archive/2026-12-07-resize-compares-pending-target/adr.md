# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-06
- Reviewer: DeepSeek V4.1 Flash (DeepSeek OpenSpec workflow)
- Change: resize-compares-pending-target

## In-Force ADR Context Reviewed

- openspec/adr/0077-linux-artifacts-are-built-and-verified-at-a-declared-glibc-floor.md - in force; supersedes ADR-0035 and inherits the detached-session-holder ownership of PTYs, which is where the PTY resize call is delivered. This change does not alter that ownership.
- openspec/adr/0095-session-holders-retain-bounded-terminal-presentation-in-memory.md - presentation checkpoints observe resize transitions in order; this change keeps the latest requested grid as the checkpoint grid.
- openspec/adr/0043-a-terminal-changes-project-by-retiring-its-identity.md - a moved terminal retires its identity, including its resize ownership; unaffected by this change.

Superseded context, not in force: openspec/adr/0035-detached-session-holder-owns-ptys.md (superseded by ADR-0077). Its detached-session-holder decision stands; this change leaves it intact.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change. The fix is a bounded correction to the requested-versus-applied size bookkeeping inside `TerminalService.resize`; it establishes no new pattern, technology, boundary, or contract that later changes must follow.

## Notes

This change is the server-side mirror of the existing `terminal-workspace`
requirement "Coalesced resize submission", which coalesces a burst of viewport
sizes in the controlling renderer before submitting the authoritative PTY
resize. The server-side suppression and its comparison point are a local
implementation choice, not a durable cross-cutting decision, so they stay in the
design document rather than a repository-level ADR.
