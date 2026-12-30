## Why

A bot can show progress in chat, but a reader who wants to see the terminal doing the work has to find the tab themselves. Two open projects can have terminal tabs with the same title, which makes a name alone ambiguous.

## What Changes

- Let a bot put a terminal reference among the words of a chat message or thread reply.
- Show the reference as a full-width, single-row card with the terminal's own icon, title and live activity indicator. The row opens the owning project and focuses that terminal.
- Show a quiet unavailable state if the reader cannot open the referenced terminal.

## Capabilities

### New Capabilities

### Modified Capabilities

- `bot-message-log` gains terminal references in bot-authored posts and replies, with live presentation and workspace navigation.

## Impact

Shared message parsing and excerpts, bot runtime guidance, the shared Chat and Thread renderer, and workspace terminal inventory and navigation. Issue #1886 is a new feature and has no existing failure to reproduce.

[Interactive UI mockup](mockup.html)
