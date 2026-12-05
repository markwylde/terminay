# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-05
- Reviewer: Claude Code
- Change: graceful-quit-has-a-deadline

## In-Force ADR Context Reviewed

- openspec/adr/0035-detached-session-holder-owns-ptys.md - the holder outlives the desktop process, so quitting at the deadline cannot orphan a PTY it owns; a hung holder RPC is one of the steps the deadline bounds.
- openspec/adr/0100-a-bot-may-hold-workspace-mcp-reach-when-its-owner-opts-it-in.md - MCP capabilities are revoked by stopping the endpoint; exiting the process at the deadline closes the endpoint, and the deadline hook forgets saved capabilities on an End quit so they are not restored on the next start.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The deadline is a tactical bound on one handler; it does not change any boundary or contract between processes.
