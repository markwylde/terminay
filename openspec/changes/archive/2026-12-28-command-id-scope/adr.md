# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-28
- Reviewer: Codex
- Change: command-id-scope
- Highest ADR sequence reviewed: 0244

## In-Force ADR Context Reviewed

- `openspec/adr/0011-security-trust-boundary-model.md` defines revision checks at the server mutation boundary.
- `openspec/adr/0048-a-connection-belongs-to-a-window-and-authority-to-a-device.md` defines the live connection as a scope distinct from the device.
- `openspec/adr/0059-a-workspace-change-reaches-every-layer-as-the-change.md` governs the workspace's bounded change-record cache.
- `openspec/adr/0098-project-reach-may-curate-workflow-templates-behind-an-asking-group.md` applies to the MCP workflow template boundary.
- `openspec/adr/0111-cross-server-copy-is-client-mediated-through-each-servers-own-client.md` keeps client-mediated copies on each server's own protocol.
- `openspec/adr/0150-storage-failures-are-classified-at-the-dispatcher-from-the-error-cause-chain.md` keeps storage error handling at the dispatcher.

## Repository-Level ADRs Created

No major durable architecture decision was introduced. The adapters implement the connection-scoped retention required by the existing protocol.
