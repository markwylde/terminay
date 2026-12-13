# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-13
- Reviewer: Claude Code
- Change: bots-browse-in-the-desktop-browser

## In-Force ADR Context Reviewed

- openspec/adr/0098-bot-desktop-owns-graphical-applications.md - the desktop still owns Chromium; this change only tells the bot to prefer it
- openspec/adr/0127-a-bots-executions-share-its-shell-and-desktop.md - the browser stays shared; the coordination rule in the briefing is unchanged
- openspec/adr/0096-bots-use-terminay-owned-native-cli-drivers.md - native launch arguments are unchanged; built-in tools stay enabled for work launches
- openspec/adr/0152-a-bots-standing-rules-are-recorded-by-a-separate-server-run-pass.md - remember passes get no context block; remember executions still receive no environment note

## Repository-Level ADRs Created

- None: prompt wording only; no durable architectural decision.

## Notes

Decided in issue #1179 by the owner: steer bots to the real browser, keep the
built-in web search and fetch tools enabled for edge cases.
