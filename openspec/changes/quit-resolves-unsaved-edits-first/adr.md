# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-12
- Reviewer: Claude Code
- Change: quit-resolves-unsaved-edits-first

## In-Force ADR Context Reviewed

- openspec/adr/0035-detached-session-holder-owns-ptys.md - unaffected; the holder still decides whether shells outlive the quit, and shutdown runs only once the quit is certain.
- openspec/adr/0100-a-bot-may-hold-workspace-mcp-reach-when-its-owner-opts-it-in.md - MCP reach is revoked by the same shutdown, which this change only reorders after unsaved-edit prompts.
- openspec/adr/0159-management-windows-are-not-modal-and-dialogs-are.md - Settings and Performance Log stay non-modal native windows; the gate closes them as an ordinary close would.
- openspec/adr/0027-desktop-updates-in-place-from-github-release-metadata.md - a Restart to update quit goes through the same gate; cancelling it leaves the downloaded update in place to choose again.

## Repository-Level ADRs Created

- None: the change orders an existing sequence and introduces no durable architectural decision.

## Notes

Highest number in use before this change: 0199.
