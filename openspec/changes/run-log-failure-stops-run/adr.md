# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-28
- Reviewer: Claude (for Mark Wylde)
- Change: run-log-failure-stops-run

## In-Force ADR Context Reviewed

- openspec/adr/0207 (run controller owns per-automation no-overlap) - engaged: the run stays counted until its process is told to stop.
- openspec/adr/0028 (no polling) - not affected: the limit is a one-off deadline.

- openspec/adr/0030 (automation space, workspace-scoped MCP token) - engaged: a failed run's terminal is stopped, which revokes its token.
- openspec/adr/0071 (a running terminal is always visible) - engaged: the panel closes only after exit.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.
