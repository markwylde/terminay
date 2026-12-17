# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-17
- Reviewer: Claude
- Change: mcp-desktop-controls

## In-Force ADR Context Reviewed

- openspec/adr/0145-the-server-desktop-is-one-whole-screen-display-terminay-owns-reachable-only-through-a-private-socket.md - decision 7 (no listening helper) is kept: the control program runs once per call over stdin and stdout.
- openspec/adr/0146-the-server-desktop-is-a-server-wide-trust-domain-with-one-controlling-client.md - decision 2 superseded in part by ADR-0216; decision 5 (same-account X11 access) is the ground for it; decisions 4 and 7 unchanged.
- openspec/adr/0147-bot-and-server-desktops-share-one-remote-desktop-package-and-differ-only-in-connector-and-authority.md - the shared control program follows the same sharing, shipped with the session assets.
- openspec/adr/0161-an-agent-opens-a-server-desktop-tab-through-its-client-and-learns-only-its-state.md - decision 2 superseded in part for the three tools; decision 4 (refuse before the prompt where there is no desktop) is applied to them.
- openspec/adr/0072-mcp-reach-is-the-authority-line-and-workspace-reach-controls-the-app.md - in force for authority (scope times policy, per-op group and reach); decision 2 superseded in part so project reach may use the desktop tools.
- openspec/adr/0098-project-reach-may-curate-workflow-templates-behind-an-asking-group.md - its "only server-wide state project reach may write" is superseded in part for the server desktop.
- openspec/adr/0102-an-opted-in-bot-has-pixels-full-terminay-control.md - superseded in part: an opted-in bot does not get these three tools.
- openspec/adr/0148-host-packages-are-installed-only-by-a-root-helper-with-a-fixed-command-line.md - the control packages join the CLI's fixed package list; the server only compares against it.
- openspec/adr/0100-a-bot-may-hold-workspace-mcp-reach-when-its-owner-opts-it-in.md - decision 1 superseded in part: even with workspace reach, a bot execution is refused the new tools.
- openspec/adr/0134-a-bots-terminay-actions-are-recorded-by-the-server-in-its-message-log.md - the tools are not recorded, as bots cannot call them.

## Repository-Level ADRs Created

- openspec/adr/0216-an-mcp-agent-sees-and-drives-the-server-desktop-through-its-own-permission-group.md - MCP agents other than bot executions, at either reach, get screenshot, window and input tools for the running server desktop, under an ask-by-default Server desktop group, through the bot's control program run once per call. Supersedes ADR-0161, 0146, 0072, 0098, 0100 and 0102 in part.

## Notes

Every superseded ADR is left unedited; ADR-0216 names the parts it supersedes.
