# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-20
- Reviewer: Claude (agent)
- Change: diagnostics-follow-the-server

## In-Force ADR Context Reviewed

- openspec/adr/0028-no-polling-without-owner-approval.md - no poll without the owner's approval; this change is event-driven.
- openspec/adr/0047-a-window-is-one-server-running-the-host-bundle.md - Desktop main is protocol-blind, so windows report one boolean.
- openspec/adr/0072-mcp-reach-is-the-authority-line-and-workspace-reach-controls-the-app.md - MCP settings are an allow-list; diagnostics is left out.
- openspec/adr/0115-settings-are-organised-by-the-place-that-stores-them.md - a server setting appears only under its server.
- openspec/adr/0211-a-server-measures-its-own-performance-on-request.md - the measurement is reused; it still holds no timer.

## Repository-Level ADRs Created

- openspec/adr/0224-diagnostics-belong-to-the-server-and-desktop-follows-it.md - one switch per server, and Desktop follows it.
