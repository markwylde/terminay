# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-22
- Reviewer: Claude
- Change: refuse-prototype-setting-paths

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md: agent input is untrusted at this boundary
- openspec/adr/0100-a-bot-may-hold-workspace-mcp-reach-when-its-owner-opts-it-in.md: a bot may reach the tool without a prompt, so the handler refuses too
- openspec/adr/0072-mcp-reach-is-the-authority-line-and-workspace-reach-controls-the-app.md: the settings tools' allow-list and whole-or-nothing application are unchanged; this change tightens which paths they accept

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Only the ADRs that bear on the settings tools are listed.
