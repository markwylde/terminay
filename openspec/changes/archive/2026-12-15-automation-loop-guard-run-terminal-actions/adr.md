# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-14
- Reviewer: DeepSeek V4.1 Flash (OpenCode workflow agent)
- Change: automation-loop-guard-run-terminal-actions

## In-Force ADR Context Reviewed

- openspec/adr/0031-mcp-authority-is-scope-times-user-permission-policy.md - the in-force authority ADR: automations are created and changed only by authenticated clients under an MCP permission policy; this change adds no new authority and touches no MCP surface.
- openspec/adr/0030-automations-run-in-a-server-owned-space-with-workspace-scoped-mcp.md - historical (superseded by 0031): automations run in a server-owned terminal space; the run-terminal launch path this change guards already honours it.
- openspec/adr/0068-mcp-authority-belongs-to-a-terminal-or-a-chat.md - automation-space terminals get workspace scope; unaffected, no scope change.
- openspec/adr/0071-a-running-terminal-always-has-a-place-someone-can-see.md - an automation-space terminal is visible where it runs; unaffected, the change starts no additional terminal it would not have started.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change. The decision is where to arm the existing loop guard in one executor method, a tactical correction that keeps the action-kind semantics already encoded in `guard()` and the requirement.

## Notes

The loop-guard cooldown itself is a product requirement, not an architecture
boundary, and no in-force ADR records it. No existing ADR was superseded.
