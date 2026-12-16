# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-03
- Reviewer: Claude Code
- Change: quit-ends-terminals-despite-failures

## In-Force ADR Context Reviewed

- openspec/adr/0035-detached-session-holder-owns-ptys.md - the holder owns PTYs, so the server's shutdown detaches rather than ends them; ending is the separate step this change guards.
- openspec/adr/0076-app-window-records-are-server-data-that-last-as-long-as-their-session.md - unaffected; windows still end with their sessions.
- openspec/adr/0100-a-bot-may-hold-workspace-mcp-reach-when-its-owner-opts-it-in.md - MCP reach is revoked by stopping the endpoint and forgetting saved capabilities, which this change makes unconditional on the end-terminals path.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Highest number in use before this change: 0161.
