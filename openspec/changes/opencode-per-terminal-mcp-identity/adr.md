# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-06
- Reviewer: Claude (Opus 5.5), for the repository owner
- Change: opencode-per-terminal-mcp-identity

## In-Force ADR Context Reviewed

- openspec/adr/0124-a-command-default-may-set-environment-on-the-integrated-shell.md - in force for command defaults; its approved list and harness gating are extended by ADR-0183, everything else carries forward.
- openspec/adr/0051-terminay-observes-agents-and-does-not-instrument-them.md - adding a flag to opencode needs owner approval; granted in chat and recorded in ADR-0183.
- openspec/adr/0082-shell-integration-is-a-server-managed-launch-layer-fed-only-by-data.md - the default reaches the shell as data; no script changes.
- openspec/adr/0011-security-trust-boundary-model.md - MCP callers are identified by the inherited terminal token; this change restores that for opencode and keeps tokens out of agent configuration.

## Repository-Level ADRs Created

- openspec/adr/0183-opencode-runs-with-a-private-server-in-terminay-terminals.md - owner-approved: `opencode` → `--standalone` with no harness gate, and MCP install targets never persist a terminal control token.

## Notes

- Like `claude-runs-without-agent-view`, this change's deltas avoid depending on the unarchived `terminal-command-defaults` change: they add requirements to `builtin-agents-extension` and `mcp-server`.
