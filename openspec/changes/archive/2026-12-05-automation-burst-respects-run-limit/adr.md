# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-05
- Reviewer: Claude (agent)
- Change: automation-burst-respects-run-limit

## In-Force ADR Context Reviewed

- openspec/adr/0030-automations-run-in-a-server-owned-space-with-workspace-scoped-mcp.md - runs execute in the server-owned automation space; the fix stays inside that executor.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

- The fix is a tactical concurrency correction to an existing bound; it adds no pattern, boundary, or contract beyond the spec scenario.
