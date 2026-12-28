# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-28
- Reviewer: Codex
- Change: automation-stop-history

## In-Force ADR Context Reviewed

- `openspec/adr/0011-security-trust-boundary-model.md` governs the server trust boundary.
- `openspec/adr/0028-no-polling-without-owner-approval.md` constrains when retention may run.
- `openspec/adr/0072-mcp-reach-is-the-authority-line-and-workspace-reach-controls-the-app.md` governs MCP authority.
- `openspec/adr/0088-terminay-state-files-are-replaced-durably-and-recovered-by-kind.md` governs durable state writes.
- `openspec/adr/0173-a-failed-read-is-not-corrupt-state.md` governs state read failures.
- `openspec/adr/0207-the-run-controller-owns-the-schedule-no-overlap-rule.md` gives the controller ownership of schedule overlap decisions.

## Repository-Level ADRs Created

- None. The eviction rule is local to the existing server-owned run log.
