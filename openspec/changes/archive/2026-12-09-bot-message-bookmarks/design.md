## Context

**The message log.** Each bot has a durable message log, `BotMessageStore` in `packages/server-core/src/botService/messages.ts`. It keeps one `messages.json` per bot under `messages/<botId>/` (ADR-0093). The log is append-only:

- a delete appends a `deleted` row;
- deleting a thread root deletes its replies in the same save (ADR-0135);
- `clear()` replaces the rows and rotates the epoch;
- `removeBot()` removes the bot's directory.

The log never drops old messages; it refuses new posts past 10,000. So a message leaves only by delete, clear or bot deletion. `parse` passes unknown top-level fields through.

**How clients reach it.** Clients use `bots.messages.*` operations, registered in `messageProtocol.ts` behind `assertBotAuthority`, through `BotMessagesClient` in `packages/client-core`. They follow changes through the transient `bots.messages.changed` event, which tells a client to read the event page. Bot executions read the same runtime events. Large query results are carried in the frame body automatically by `connection.ts` (`carryResultInBody`, up to about 7.9 MiB). The remote and browser clients run the same `App` and bot components as Desktop.

**Focusing a message.** The renderer already does this through `BotTabTarget.messageId`, `requestBotFocus` and `BotChat`'s focus effect. That effect scrolls and highlights a top-level message, loading older pages as needed. For a reply it only opens the thread. `BotThreadPanel` loads the latest 25 replies and keeps its scroll pinned to the bottom.

**Command Bar and Home.** The Command Bar's places come from `searchHome` in `homeSearchModel.ts`. Home widgets are listed in `homeDashboardLayout.ts`, registered in `HomeOverview.tsx` and fed from `buildHomeOverview`. `HomeWorkspace.tsx` sits between `App.tsx` and `BotTab.tsx`.

Issue #998, Command Bar search of bot messages, is being built in parallel and touches the same Command Bar files.

## Goals / Non-Goals

**Goals:**

- Bookmarks kept by the server, per bot, with an optional name. They survive restarts and reach every client.
- No bookmark outlives its message.
- One way to open a bookmark, shared by the Command Bar, the Bookmarks place and the widget. It reaches replies inside the thread panel, however old.
- Command Bar changes that only add: a new place kind and group.

**Non-Goals:**

- Bookmarks shared between users.
- Bookmarks of action entries, sessions or files.
- Bots reading or setting bookmarks.
- Sorting or filtering the Bookmarks list beyond most recent first.

## Decisions

### 1. Bookmarks live in the bot's message state file

`State` gains an optional `bookmarks: Bookmark[]`, saved in `messages.json`. A `Bookmark` is `{messageId, threadId?, name, createdAt, updatedAt}`. Making a bookmark sets `updatedAt = createdAt`. Renaming changes `name` and `updatedAt` only.

The write paths keep bookmarks consistent with the log in the same durable save:

- `edit(…, null)` drops the deleted message's bookmark, and its replies' bookmarks when it is a root.
- `clear()` writes `bookmarks: []`.
- `removeBot()` removes the file.

`parse` validates the field when it is present. Loading prunes any bookmark whose message is not live. It then writes the pruned state with `writeFileDurablySync` directly, not `save()`, so a read path emits no `'changed'`. This covers a downgrade to a build without bookmarks that deleted or cleared messages, followed by an upgrade again.

*Alternative:* a separate `bookmarks.json`, as banners use. Rejected: every delete and clear would need a second write, and a crash between the two leaves bookmarks naming gone messages.

*Alternative:* a field on the message row. Rejected: bot runtime tools and briefings read rows, and every bookmark change would bump the message's revision and event.

**Boundary:** the server's ownership of bot state. Bookmarks stay on the server that owns the bot, under that bot's own directory, written by the store's existing durable path.

### 2. Bookmark changes stay out of the runtime event log

A bookmark change saves the state without calling `change()`. It records no runtime event and bumps no sequence. The store emits a separate `'bookmarks'` event with `{botId}`. `BotService` re-emits it as `bookmarks-changed`, and server `composition.ts` publishes the transient `bots.bookmarks.changed` event. Composition detaches that listener on dispose, like the others.

`'bookmarks'` is also emitted when something outside a bookmark change alters what the list shows. After every `'changed'` save of a bot that has bookmarks, the store compares a small signature of the derived view (excerpt, thread and author per bookmark) against the signature it last emitted, and emits `'bookmarks'` when it differs. That covers:

- a bookmarked message being edited;
- a bookmarked root gaining its first reply or losing its last;
- a delete or clear dropping bookmarks.

`removeBot` emits `'bookmarks'` too.

**Boundary:** bot authority. Runtime events are readable by the bot's own executions (bot-message-log, Incremental events). Keeping bookmarks out of them keeps bookmarks private to the user. `bots.bookmarks.changed` is a `bots.` event, so the existing `canReadBotEvents` filter applies to it.

### 3. Three operations in their own module, behind their own capability

`packages/protocol/src/botBookmarks.ts` defines `BOT_BOOKMARK_OPERATIONS`, the types, the limits and `normalizeBotBookmarkName`. These sit apart from `BOT_MESSAGE_OPERATIONS`, which #998 may extend. `packages/server-core/src/botService/bookmarkProtocol.ts` registers the operations next to the message operations in `botService/composition.ts`. Every operation is wrapped by `assertBotAuthority` with `{scope:'write'}`.

**`bots.bookmarks.list {botId?}`**

- With `botId`, it returns that bot's bookmarks. Without it, it returns the bookmarks of every bot whose message state exists on disk, as `{items, truncated}`. It never creates state for a bot that has never chatted, and loads only bots that have a `messages.json`.
- Each item is `{botId, messageId, threadId?, name, excerpt, author, authorBotId?, thread, postedAt, createdAt, updatedAt}`. `excerpt` and `thread` are derived from the live message when the list is read.
- Items come most recently made first. The cross-bot list is capped at 2,000 items, about 1 MiB. Past that, `truncated` is true, and the client shows what it got.
- The result travels through the connection's automatic body carriage; no extra chunk protocol is needed.

**`bots.bookmarks.set {botId, messageId, name}`**

- Creates the bookmark, or renames it if it exists.
- Refuses a missing bot or message (`not_found`), an action entry or an invalid name (`validation`), and a 501st bookmark (`resource`). The limit is checked only when adding.

**`bots.bookmarks.remove {botId, messageId}`**

- Refuses a missing bot. A missing bookmark succeeds and changes nothing.

Mutations run through `BotService`'s `serialize(botId, …)`, so they are ordered with message edits and deletes.

The new capability `FEATURE_CAPABILITIES.botBookmarks = 'bots.bookmarks.v1'` is declared in `compatibility.ts`. `capabilityOf()` in `capabilities.ts` maps `bots.bookmarks.*` to it. Server `composition.ts` advertises it whenever bots are served, so `capability-coverage.test.mjs` stays green.

**Boundary:** the client–server trust boundary. Every field is validated on the server: bot id, message id (24 hex), name bytes and code points. The client is never trusted to say what is a reply, a thread or an action entry; the server derives all three.

### 4. Client: one hook feeds every surface

`packages/client-core` gains `BotBookmarksClient`, with `list`, `set`, `remove` and `watch(listener)`. It validates every response item and drops malformed ones.

`useBotBookmarks(connections)` in `src/workspace/bots/` keeps one state per connection, either `{status:'ready', items}` or `{status:'unavailable'}`, for connections that advertise `bots.bookmarks.v1`. It refetches on `bots.bookmarks.changed` and on resync or reconnect, with one fetch in flight per connection and a trailing re-run.

`searchHome` and `buildHomeOverview` receive every connection's items, less any whose removal waits on its Undo. `BotTab` does not take them from there: the cross-bot list is capped at 2000, so `useBotBookmarkList(server, botId)` reads the bot's own list (`list(botId)`, at most 500, never cut) and refetches on that bot's change event. That list feeds the marks, the menu state, the Bookmarks place and the tab count. Chat and the Bookmarks place hold removals in separate Undo scopes, so each toast shows where it was asked. Mutations call the client and rely on the event to refresh; they don't update locally in the meantime.

**Boundary:** multiple connections. Every item is keyed by `(serverId, botId, messageId)`, so equal ids on two servers are never confused. Each connection's capability gates only that connection's UI.

### 5. Opening a bookmark reuses bot focus, extended to threads and replies

`BotTabTarget` gains `openThread?: boolean` and `focusNonce?: number`. Opening a bookmark goes through `App`'s existing `openInHome({kind:'bot', serverId, botId, messageId, openThread})`, then `HomeWorkspace.openBot`, then `requestBotFocus`. A fresh nonce lets the same bookmark be opened twice.

`BotChat`'s focus effect then works by case:

- **A top-level message:** unchanged. With `openThread`, it also opens that message's thread after revealing it.
- **A reply:** it first confirms the reply with `client.get`. A missing message gives the existing "That message no longer exists." It then opens the thread and passes `focusReplyId` (with the nonce) to `BotThreadPanel`.
- **In the panel:** `BotThreadPanel` unpins its scroll and loads older reply pages until the reply is loaded. It scrolls the reply to `block:'center'` and gives it `bots-msg--focus` for 2 s. If the reply is gone, it says so.

A deleted bot is resolved first in `App`: if the bot is not in the connection's bot list, nothing opens, as the dashboard spec requires.

### 6. Command Bar: a separate `bookmark` place kind

`HomeSearchResult` gains a `bookmark` member, and `HOME_SEARCH_KIND_LABELS` and `HOME_SEARCH_KIND_ORDER` gain `bookmark` ("Bookmarks", after `bot`). `searchHome` takes an optional `bookmarks` input and runs one more loop that ranks with `matchRank` over the name, then the excerpt. The rest is one icon and one `case` in `chooseHomeSearchResult`.

Nothing existing is restructured, so #998's message search can sit beside it. The spec delta is ADDED, not MODIFIED to *Command Bar contents*, so the two changes don't rewrite the same requirement.

### 7. UI pieces

All are built from `@terminay/design-system`, following the terminay-ui rules.

- **Dialog.** `BotBookmarkDialog` follows the `bots-modal` / `bots-dialog` pattern of the Edit message dialog: `Field` for the name, `DialogActions` with Cancel then Bookmark or Save (rule 31 order). It closes on Escape with `stopPropagation`. `BotChat` adds it to `escapeDisabled` and to the focus-return guard. `BotBookmarksPanel` shares it.
- **Message menu.** In `BotChat.tsx` the items are spliced in directly before Edit message. Remove bookmark holds the removal with the shared `useHeldRemovals` / `UndoToast` (rule 32, as Memories does): the bookmark is hidden at once and `remove` is sent when the toast goes, so Undo restores it unchanged.
- **Mark.** In `BotTranscript.tsx`, a non-interactive `Bookmark` icon after the time, with `role="img"`, `aria-label` and `title`. No bare icon button is added (rule 35).
- **Context rail.** A "Bookmarks" `Row` in Shortcuts, after Memories, calling `onConfigure('bookmarks')`. It is gated by the capability.
- **Settings place.** `BOT_CONFIG_TABS`, `CONFIG_LABELS`, `CONFIG_ICONS` and `useTabCounts` gain `bookmarks` after `memories`, filtered out when the connection lacks the capability.
- **Bookmarks panel.** `BotBookmarksPanel` is a `Section` with a `Form card` of `Row`s. Each row ends in a `MenuButton` with `icon="more"` offering Rename bookmark… and Remove bookmark. The empty state sits inside the card.
- **Widget.** The catalogue gains `widget('bookmarks', 'Bookmarks', 'small')` after `bot-sessions`. `BookmarksWidget` follows `BotSessionsWidget`, with `EmptyState` and the unavailable line. `HomeWidgetActions` gains `onOpenBookmark`.

**Boundary:** untrusted text. Bookmark names and excerpts are rendered as plain text, never as Markdown or HTML.

## Risks / Trade-offs

- **[Cross-bot list size]** Many bots with many bookmarks make `list` large. → The cap is 2,000 items, about 1 MiB, with `truncated`. Typical use is tens of bookmarks.
- **[Cold-start I/O]** A cross-bot list loads each bot's `messages.json`. → Only bots that have one are loaded, and the store keeps them in memory, as the notification feed already does at startup.
- **[Full refetch per change]** Every change refetches the connection's whole list. → Changes are user-made and rare. Signature-gated emission keeps the message traffic of a busy bot from triggering refetches.
- **[Signature cost]** Each `'changed'` save of a bot with bookmarks derives at most 500 excerpts. → This is linear, cheap beside the save's full-state serialisation, and skipped for bots without bookmarks.
- **[Parallel #998 conflicts]** Overlap is limited to added entries in `CommandBar.tsx`, `homeSearchModel.ts`, `App.tsx` and the `home-search-model` test. → Keep the edits additive, and merge main before the PR if #998 lands first.

## Migration Plan

No migration is needed. A missing `bookmarks` field reads as none. Rolling back keeps the field, which an older build passes through. On return, the load-time prune removes bookmarks that the older build's deletes or clears left behind.

## Open Questions

None.
