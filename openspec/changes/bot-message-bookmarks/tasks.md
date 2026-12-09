## 1. Protocol and capability

- [x] 1.1 Add `packages/protocol/src/botBookmarks.ts`: `BotBookmark` / `BotBookmarkList` types, `BOT_BOOKMARK_NAME_MAX = 80`, `BOT_BOOKMARKS_PER_BOT = 500`, `BOT_BOOKMARK_LIST_MAX = 2000`, `BOT_BOOKMARK_EXCERPT_MAX = 140`, `normalizeBotBookmarkName`, `BOT_BOOKMARK_OPERATIONS` (`bots.bookmarks.list|set|remove`) and `BOT_BOOKMARK_EVENT = 'bots.bookmarks.changed'`. Export them, and add `FEATURE_CAPABILITIES.botBookmarks = 'bots.bookmarks.v1'` to `compatibility.ts` with its optional-capability entry. Verify: `npx turbo run build --filter=@terminay/protocol` passes. A protocol test covers name normalisation (whitespace, 80 vs 81 code points, astral characters, empty) and passes with `npm test --workspace @terminay/protocol`.
- [x] 1.2 Map `bots.bookmarks.*` to `botBookmarks` in `capabilityOf()` (`server-core/src/capabilities.ts`) and advertise it in server `composition.ts` whenever bots are served. Verify: `capability-coverage.test.mjs` passes.

## 2. Server store and service

- [x] 2.1 Add optional `bookmarks` to `BotMessageStore` state:
  - validate it in `parse`;
  - on load, prune bookmarks whose message is not live, writing directly with `writeFileDurablySync` and emitting nothing;
  - add `bookmarks(botId)`, `setBookmark(botId, messageId, name)` and `removeBookmark(botId, messageId)`, which save without a runtime event and emit `'bookmarks'`;
  - refuse action entries, missing messages, invalid names and a 501st bookmark (rename allowed at 500);
  - keep `createdAt` on rename.

  Verify: `packages/server-core/test/bot-bookmarks.test.mjs` covers create, rename, unname, idempotent set, remove, remove of a missing bookmark, the limit and rename at the limit, each refusal, persistence across a new store, and the prune on load. It also asserts that `sequence` and `events` are unchanged by a bookmark change.
- [x] 2.2 Drop bookmarks in the same save when a message is deleted (a root also drops its replies' bookmarks) and when the log is cleared. Emit `'bookmarks'` on `removeBot`, and whenever a `'changed'` save alters the derived signature of a bot's bookmarks (excerpt, thread, author). Verify: unit tests for deleting a bookmarked message, deleting a root with a bookmarked reply, clearing, removing the bot, editing a bookmarked message, a bookmarked root gaining its first reply and losing its last; each asserts the list and that `'bookmarks'` fired. Unrelated posts emit no `'bookmarks'`.
- [x] 2.3 Derive list items (excerpt rules, `author`, `authorBotId`, `thread`, `threadId`, `postedAt`), most recently made first. Add a cross-bot list over bots whose `messages.json` exists, capped at 2,000 with `truncated`, that never creates state. Add `BotService` methods under `serialize(botId)`. Re-emit `bookmarks-changed`, and publish and detach `bots.bookmarks.changed` in server `composition.ts`. Verify: unit tests for the excerpt rules (140 code points with `…`, emoji, attachment-only wordings) and the cross-bot list (no state created for a silent bot). The composition test sees the event after `set`.
- [x] 2.4 Add `botService/bookmarkProtocol.ts` with the three operations behind `assertBotAuthority` and `{scope:'write'}`, and register it in `botService/composition.ts`. Verify: a protocol test where a user transport lists, sets and removes, and where a bot-execution claim and an MCP claim are refused. Then run `npx turbo run build --filter=@terminay/server-core...` and the server-core tests (`npm test --workspace @terminay/server-core`, whose script carries `--test-force-exit --test-timeout=120000`) under `timeout`.

## 3. Client core

- [x] 3.1 Add `BotBookmarksClient` (`list`, `set`, `remove`, `watch`) to `packages/client-core`, validating response items, and export it. Verify: `npx turbo run build --filter=@terminay/client-core`. The server-core protocol test drives it over the in-memory transport, the path remote and browser clients use, including a malformed item being dropped.

## 4. Renderer: data and chat

- [x] 4.1 Add `src/workspace/bots/bookmarksModel.ts` (title, detail, by-message map, per-bot filter, recent N, per-connection state) with `bookmarksModel.test.ts` added to `test:workspace-models`. Add `useBotBookmarks(connections)`: per connection, gated by `bots.bookmarks.v1`, refetching on the event and on resync. Feed it to the Command Bar and the Home widget from `App.tsx`; `BotTab` reads its own bot's list with `useBotBookmarkList`, so the cross-bot cap never hides one. Verify: `npm run test:workspace-models` passes.
- [x] 4.2 Add a shared `BotBookmarkDialog` (`Field`, `DialogActions`, Cancel then Bookmark or Save, Enter submits, Escape closes only the dialog, refusal shown inline). In `BotChat.tsx`, add Bookmark…, or Rename bookmark… and Remove bookmark, directly before Edit message, for posts only and only with the capability. Include the dialog in `escapeDisabled` and the focus-return guard. Remove with `useHeldRemovals` / `UndoToast`. Verify: update `scripts/bots-ui.test.mjs`'s menu-label assertion and pass `npm run test:bots-ui`. E2E creates, renames and removes (with Undo) through the menu in Chat and in the thread panel, and checks the menu order.
- [x] 4.3 Show the bookmark mark after the time in Chat and thread-panel rows (`role="img"`, `aria-label` and `title`). Verify: E2E reads the mark's accessible name and sees it go on removal.
- [x] 4.4 Extend `BotTabTarget` with `openThread` and `focusNonce`. `BotChat` confirms a reply exists, opens its thread and passes `focusReplyId`. A thread target reveals the root and opens its thread. `BotThreadPanel` unpins, loads older replies until the reply is found, scrolls it to centre and highlights it, or says it no longer exists. Verify: `botTabHost.test.ts` covers the new fields. E2E opens a reply older than the first 25 replies, a thread bookmark, and a bookmark deleted elsewhere.

## 5. Renderer: Bookmarks place, Command Bar, widget

- [x] 5.1 Add the Bookmarks `Row` to the context rail's Shortcuts, and the `bookmarks` place (`BOT_CONFIG_TABS`, `CONFIG_LABELS`, `CONFIG_ICONS`, the count in `useTabCounts`), both gated by the capability. Add `BotBookmarksPanel`: a `Section` with a `Form card` of rows showing title, excerpt, thread, author and time, with a `MenuButton icon="more"` per row for Rename and Remove, and the empty state in the card. Verify: E2E opens the place from the rail, renames, removes, opens a row, and sees the empty state. It also looks at the place at 390px, where it is listed with its count.
- [x] 5.2 Add the `bookmark` kind to `homeSearchModel.ts` (label "Bookmarks", after `bot`, matching name then excerpt, bounded), its icon in `CommandBar.tsx`, the input from `App.tsx`, and the `case` in `chooseHomeSearchResult` that opens the bookmark (nothing for a deleted bot). Verify: extend `scripts/home-search-model.test.mjs` (kind order, name and excerpt matching, empty query, server naming). E2E types into the Command Bar and opens a bookmark of a reply.
- [x] 5.3 Add the `bookmarks` widget: catalogue entry after `bot-sessions` (small, shown), the overview model input with per-connection unavailable state, `BookmarksWidget` with the empty state and unavailable line, and `onOpenBookmark` in `HomeWidgetActions`. Verify: `homeDashboardLayout.test.ts` and `scripts/home-overview-model.test.mjs` (`npm run test:home-overview`) are updated and pass. E2E sees the empty state, then a row that opens the bot.

## 6. Checks and evidence

- [ ] 6.1 Run the gating check: a connection without `bots.bookmarks.v1` shows no bookmark menu items, mark, shortcut, place or Command Bar results. Verify: a renderer test of the gating helpers in `bookmarksModel.test.ts`.
- [ ] 6.2 Build workspace dependencies, then run under `timeout`:
  - `npm run typecheck:workspaces` and the root TypeScript build;
  - `npm run lint`, `npm run check:ui` and `npm run check:boundaries`;
  - `npm run test:workspace-models`, `npm run test:home-overview`, `npm run test:bots-ui` and `node --test --test-force-exit --test-timeout=120000 scripts/home-search-model.test.mjs`;
  - the protocol and server-core tests.

  Verify: all pass.
- [ ] 6.3 Run the bot E2E through `npm run test:e2e -- e2e/bots.spec.ts` (Docker) with explicit screenshots of: the bookmark dialog, a marked message, the Bookmarks place (wide and 390px), the Command Bar Bookmarks group and the widget. Verify: the suite passes and the screenshots exist in the test output.
- [ ] 6.4 Run `openspec validate --all` and `openspec validate --all --archived`. Verify: this change reports no errors.
