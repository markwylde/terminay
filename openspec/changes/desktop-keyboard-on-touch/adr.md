# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-17
- Reviewer: Claude Opus 5.5 (workflow agent)
- Change: desktop-keyboard-on-touch

## In-Force ADR Context Reviewed

Depth of review: ADR titles up to 0217 were screened by scope, and the ones below were read.

- openspec/adr/0129-a-bot-desktop-shares-the-clipboard-only-while-the-user-controls-it.md and openspec/adr/0132-desktop-pastes-into-a-bot-desktop-through-the-terminal-paste-bridge.md - a paste made while the keyboard is raised keeps using that path.
- openspec/adr/0146-the-server-desktop-is-a-server-wide-trust-domain-with-one-controlling-client.md - keys go only over a control stream, and the server still enforces that.
- openspec/adr/0147-bot-and-server-desktops-share-one-remote-desktop-package-and-differ-only-in-connector-and-authority.md - the text field lives in the shared viewer, not in the server desktop's screen, as a named option that is off for the bot desktop.
- openspec/adr/0214-every-change-validates-every-active-openspec-change.md - this change adds requirements to a capability other active changes also extend, and all must keep validating.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change. It adds one control and one input path to an existing viewer.

## Notes

The highest ADR sequence number in use is 0217.
