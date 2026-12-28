# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-28
- Reviewer: Codex
- Change: record-first-workspace-output

## In-Force ADR Context Reviewed

- openspec/adr/0017-one-server-type-every-project-executes-on-its-server.md - Project execution and recordings belong to the owning server.
- openspec/adr/0190-an-inserted-path-is-quoted-for-the-shell-its-server-launched.md - Terminal metadata comes from the launch the server resolves.
- openspec/adr/0210-a-recording-cast-is-flushed-when-it-ends-not-per-event.md - Capture uses the existing buffered writer and finalization.
- openspec/adr/0043-a-terminal-changes-project-by-retiring-its-identity.md - Recording state follows the canonical terminal panel when it moves.
- openspec/adr/0047-a-window-is-one-server-running-the-host-bundle.md - Desktop negotiates compatibility for the server it connects to.
- openspec/adr/0058-a-fact-taken-from-terminal-output-is-live-server-state-and-never-a-workspace-commit.md - Program output remains outside workspace commits.
- openspec/adr/0059-a-workspace-change-reaches-every-layer-as-the-change.md - Lifecycle transitions use the scoped workspace projection.
- openspec/adr/0081-a-registered-command-default-may-add-flags-to-an-agent-started-in-a-terminay-terminal.md - Workspace launcher commands follow terminal creation.
- openspec/adr/0182-the-server-answers-a-programs-terminal-status-query-and-the-reply-is-not-input.md - The existing boundary decides which replies count as input.

## Repository-Level ADRs Created

- None. Workspace terminal creation follows the existing privileged capture boundary without introducing a new architectural decision.
