# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-14
- Reviewer: Terminay agent (DeepSeek)
- Change: automation-runs-newest-first

## In-Force ADR Context Reviewed

- openspec/adr/0031-mcp-authority-is-scope-times-user-permission-policy.md: the change stays inside the MCP operations layer this ADR places beside the client wire operations; it adds no route and changes no authority.
- openspec/adr/0030-automations-run-in-a-server-owned-space-with-workspace-scoped-mcp.md: automations and their run log stay server-owned; the change only fixes how the MCP layer reads the already-ordered log.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The ordering contract is product behaviour recorded in `mcp-server`; it is not an
architectural commitment.
