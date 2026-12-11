# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-11
- Reviewer: Claude (Opus 5.5)
- Change: mcp-close-terminal-removes-tab

## In-Force ADR Context Reviewed

- openspec/adr/0059-a-workspace-change-reaches-every-layer-as-the-change.md - the panel is removed through `applyHostCommand`, which publishes the change, never by writing state directly.
- openspec/adr/0070-an-agents-view-operations-are-applied-by-the-client-it-is-talking-from.md - covers view state only. A panel's existence is server workspace state, as `rename_terminal`'s panel update already is, so `close_terminal` stays server-side.
- openspec/adr/0071-a-running-terminal-always-has-a-place-someone-can-see.md - the panel is removed only after `kill` succeeds. A process still exiting at that moment is released when it exits, as when a person closes a busy tab, and is not given a new panel.
- openspec/adr/0072-mcp-reach-is-the-authority-line-and-workspace-reach-controls-the-app.md - scope resolution and write authorization are unchanged.
- openspec/adr/0103-mcp-never-moves-the-users-view-implicitly.md - removing the tab is the tool's explicit purpose, and nothing else in anyone's view changes.
- openspec/adr/0108-every-server-host-composes-one-mcp-host-with-no-opt-outs.md - the change is made in the composed host (`host.ts`) and mirrored in `terminalAdapter.ts`.
- openspec/adr/0134-a-bots-terminay-actions-are-recorded-by-the-server-in-its-message-log.md (decision 3 partly superseded by ADR-0152) - the recorded "close <terminal>" wording stays accurate.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

This follows the precedent set by the automation executor's `keepTerminalAfterRun`: a server host `panel.close` after the session ends, with no `expectedRevision`.
