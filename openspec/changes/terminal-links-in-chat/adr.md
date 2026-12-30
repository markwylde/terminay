# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-30
- Reviewer: Issue #1886 proposal review
- Change: terminal-links-in-chat

## In-Force ADR Context Reviewed

- openspec/adr/0043-a-terminal-changes-project-by-retiring-its-identity.md — the session persists and the current project comes from the workspace projection.
- openspec/adr/0047-a-window-is-one-server-running-the-host-bundle.md — resolve against the message server's workspace and use its existing navigation.
- openspec/adr/0058-a-fact-taken-from-terminal-output-is-live-server-state-and-never-a-workspace-commit.md — tab activity and program titles are live presentation.
- openspec/adr/0065-an-untracked-terminal-is-silenced-where-activity-is-read-never-where-it-is-detected.md — use the inventory's activity gate.
- openspec/adr/0093-bots-communicate-through-a-durable-message-log.md — references travel in posted message text with its normal retention.
- openspec/adr/0100-a-bot-may-hold-workspace-mcp-reach-when-its-owner-opts-it-in.md — terminal discovery stays behind the existing control opt-in.
- openspec/adr/0134-a-bots-terminay-actions-are-recorded-by-the-server-in-its-message-log.md — reuse navigation for exact terminals while keeping action-log targets server-authored.
- openspec/adr/0135-bot-message-threads-live-in-the-message-log.md — both top-level posts and replies use the same message-text contract.
- openspec/adr/0169-content-zoom-is-one-root-scale-that-content-text-opts-into.md — the row follows the transcript's text scale.
- openspec/adr/0225-nothing-caps-a-width.md — the card fills its message pane.
- openspec/adr/0226-one-appearance-chosen-by-data-tds-theme.md — card and indicator colors come from the workspace theme.
- openspec/adr/0229-a-bot-messages-mdx-runs-in-the-banners-sandbox.md — the workspace draws the terminal reference from text, outside the MDX sandbox.

## Repository-Level ADRs Created

- None. The change uses the existing message text, workspace projection and navigation boundaries.
