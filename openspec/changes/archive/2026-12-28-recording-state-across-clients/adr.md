# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-28
- Reviewer: Codex
- Change: recording-state-across-clients

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md — scope recording metadata by server, project and terminal session.
- openspec/adr/0017-one-server-type-every-project-executes-on-its-server.md — keep capture and state on the server that owns the terminal.
- openspec/adr/0043-a-terminal-changes-project-by-retiring-its-identity.md — active capture follows the authorized session on project moves.
- openspec/adr/0044-output-path-work-is-proportional-to-the-output-event.md — exclude capture progress from workspace updates.
- openspec/adr/0095-session-holders-retain-bounded-terminal-presentation-in-memory.md — a reattached PTY may outlive the recorder process.
- openspec/adr/0058-a-fact-taken-from-terminal-output-is-live-server-state-and-never-a-workspace-commit.md — a burst of terminal output does not drive recording presentation updates.
- openspec/adr/0059-a-workspace-change-reaches-every-layer-as-the-change.md — use scoped change records with durable revision ordering.
- openspec/adr/0210-a-recording-cast-is-flushed-when-it-ends-not-per-event.md — preserve independent capture persistence and output-path cost.

## Repository-Level ADRs Created

- None. The change applies the existing recording authority and workspace delivery contracts.
