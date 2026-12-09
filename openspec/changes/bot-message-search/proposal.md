## Why

A bot's chat cannot be searched from the Terminay UI. Finding an old message means scrolling the chat back and opening threads one by one until it turns up (issue #998). The Command Bar is where every search in Terminay belongs, but it only finds commands, macros, workflows and places, not what was said to or by a bot.

The server can already search one bot's log for its runtime (`chat_list search`), but a client has no bounded way to search every bot at once, and a renderer must never pull whole histories to search them itself.

## What Changes

- Terminay Server answers a new query, `bots.messages.search`, that searches the message logs of every bot it serves in one bounded, paginated call, newest first. It matches top-level messages and thread replies, leaves out action entries and deleted or cleared messages, and returns for each match the bot, author, time, thread and a short snippet with the match's position. It is gated by a new capability, `bots.messages.search.v1`.
- `@terminay/client-core` gains `BotMessagesClient.search`, which validates the page it gets back.
- The Command Bar, over a project and over Home, adds a **Messages** group after every place group once two or more characters are typed. It searches every attached server that offers the capability, debounced, and shows each match's bot, author, time and highlighted snippet. **More messages** loads the next page. A server whose search fails says so with a row that retries.
- Choosing a message selects Home, opens that bot's chat tab, scrolls to the message and highlights it. A reply opens its thread and is scrolled to and highlighted there.
- A new design-system rule, 64 "Search from the Command Bar", says that searching belongs in the Command Bar and a screen does not grow a search box of its own for content it could find there.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-message-log`: adds the cross-bot message search a client uses.
- `settings-shortcuts-and-desktop-integration`: the Command Bar searches bot messages in its own Messages group, and opening a result reveals the message.
- `design-system`: rule 64, searching belongs in the Command Bar.

## Impact

- `packages/protocol` (operation name, capability, result types), `packages/server-core` (`BotMessageStore.searchAll`, `bots.messages.search` handler, capability gate and advertisement), `packages/client-core` (`BotMessagesClient.search`).
- `src/workspace/CommandBar.tsx` (a Messages group and optional rich title, additive), a new `src/workspace/commandBarMessages.tsx`, `src/App.tsx` wiring, `src/workspace/bots/BotChat.tsx` and `BotThreadPanel.tsx` (reveal a reply inside its thread).
- `packages/design-system` rules, visual guide and rule-count references.
- Tests: server-core, client-core, command-bar unit tests, bots UI harness, and an Electron E2E with screenshots.
- No change for older servers: a client sends the query only to a server that advertises the capability.
