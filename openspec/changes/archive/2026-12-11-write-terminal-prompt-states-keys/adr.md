# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-11
- Reviewer: Claude (for Mark Wylde)
- Change: write-terminal-prompt-states-keys

## In-Force ADR Context Reviewed

- openspec/adr/0072-mcp-reach-is-the-authority-line-and-workspace-reach-controls-the-app.md -
  in force (superseding ADR-0068, which superseded ADR-0031) for server-owned
  Ask approvals and reach. The prompt is computed server-side, and project
  names are resolved only within the caller's reach.
- openspec/adr/0100-a-bot-may-hold-workspace-mcp-reach-when-its-owner-opts-it-in.md -
  bot executions do not prompt, so the new details apply to terminal and chat
  callers only; unchanged.
- openspec/adr/0030-automations-run-in-a-server-owned-space-with-workspace-scoped-mcp.md -
  a workspace-reach `open_terminal` with no project opens in the automation
  space; the prompt names that space.
- openspec/adr/0011-security-trust-boundary-model.md - the client only renders
  the prompt; validation and description stay on the server.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

A defect fix: the existing contract already required full details. Parsing
before the gate is scoped to the two operations this change touches and follows
the existing practice of refusing an unappliable request in the describer
(`update_settings`).
