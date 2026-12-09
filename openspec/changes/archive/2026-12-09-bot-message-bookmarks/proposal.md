## Why

Long-running bot conversations bury the messages and threads a user means to come back to, such as a thread about one bug, under days of chat history. Today there is no way to mark a message or thread and find it again later: the user scrolls, or searches for words they hope they remember (issue #999).

## What Changes

- Any chat post in a bot's log, top-level or a thread reply, can be bookmarked from its message menu, with an optional name. A bookmark can be renamed or removed later. Bookmarking a thread root bookmarks the thread.
- Bookmarked messages show a bookmark mark in Chat and in the thread panel.
- Bookmarks are kept by the server, per bot, beside that bot's message log, so they reach every client (Desktop, browser and remote) and survive restarts. Deleting a message, deleting a thread root, clearing the log and deleting the bot remove the bookmarks they take with them.
- New server operations `bots.bookmarks.list`, `bots.bookmarks.set` and `bots.bookmarks.remove` behind a new `bots.bookmarks.v1` capability, plus a `bots.bookmarks.changed` event. They are held to bot authority, so bots, MCP clients and executions cannot read or change bookmarks.
- Opening a bookmark brings the bot's tab forward, opens the thread when needed, and scrolls to and highlights the message. That includes a reply inside the thread panel, which the existing focus path only opened.
- Bookmarks can be found in three places:
  - the Command Bar, as a **Bookmarks** group of places matched by name and excerpt;
  - a **Bookmarks** shortcut in the bot tab's context rail, which opens a new **Bookmarks** place in the bot's settings tab listing that bot's bookmarks with open, rename and remove;
  - a **Bookmarks** widget on the Home overview listing recent bookmarks across bots.

## Capabilities

### New Capabilities

- `bot-bookmarks`: bookmarking bot chat messages and threads. Covers what can be bookmarked, names and excerpts, server storage and limits, what removes a bookmark, authority, the message menu and the bookmarked mark, the per-bot Bookmarks list, and opening a bookmark.

### Modified Capabilities

- `terminay-bots`: the bot settings tab gains a Bookmarks place, reached from a Bookmarks shortcut in the context rail.
- `workspace-dashboard`: the Home overview catalogue gains a Bookmarks widget.
- `settings-shortcuts-and-desktop-integration`: the Command Bar finds bookmarks as places in their own Bookmarks group.

## Impact

- `packages/protocol`: bookmark types, operations, event, capability and validation.
- `packages/server-core/src/botService`: bookmark state in `BotMessageStore` (`messages.ts`), service methods, the protocol handlers (`messageProtocol.ts`), event publication and capability advertising.
- `packages/client-core`: a `BotBookmarksClient`, or methods on `BotMessagesClient`, with a watch on the new event.
- `src/workspace/bots`:
  - the message menu and the bookmark dialog in `BotChat.tsx`;
  - the bookmarked mark in `BotTranscript.tsx`;
  - reply focus in `BotThreadPanel.tsx`;
  - the context rail shortcut;
  - the new `BotBookmarksPanel` place in `BotTab.tsx`.
- `src/workspace/CommandBar.tsx`, `homeSearchModel.ts` and `App.tsx`: a separate `bookmark` place kind and group. These are additive, so they merge cleanly with #998's message search.
- `src/workspace/homeDashboardLayout.ts`, `HomeOverview.tsx`, `homeOverviewWidgets.tsx` and `homeOverviewModel.ts`: the Bookmarks widget.
- Tests: server-core unit and protocol tests, renderer model tests, and E2E in `e2e/bots.spec.ts` with screenshots.
