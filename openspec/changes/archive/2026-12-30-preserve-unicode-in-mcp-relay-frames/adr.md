# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-30
- Change: `preserve-unicode-in-mcp-relay-frames`

## In-Force ADR Context Reviewed

- [ADR-0093](../../../adr/0093-bots-communicate-through-a-durable-message-log.md) for scoped bot runtime tools.
- [ADR-0100](../../../adr/0100-a-bot-may-hold-workspace-mcp-reach-when-its-owner-opts-it-in.md) for separate authenticated relays and per-connection MCP sessions.
- [ADR-0216](../../../adr/0216-an-mcp-agent-sees-and-drives-the-server-desktop-through-its-own-permission-group.md) for the current bot MCP reach.

## Repository-Level ADRs Created

- None. UTF-8 serialization and bounded error handling use the existing relay boundary.
