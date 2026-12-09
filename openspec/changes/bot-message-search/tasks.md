## 1. Protocol and server

- [x] 1.1 Add `BOT_MESSAGE_OPERATIONS.search = 'bots.messages.search'`, `FEATURE_CAPABILITIES.botMessageSearch = 'bots.messages.search.v1'` (also in the client's optional capabilities), `BOT_MESSAGE_SEARCH_SNIPPET_CHARS` and the `BotMessageSearchResult`/`BotMessageSearchPage` types to `packages/protocol`; verified by `npx turbo run build --filter=@terminay/protocol`.
- [x] 1.2 Implement `BotMessageStore.searchAll(botIds, {search, limit, cursor})` and `searchSnippet`: read-only log access that skips bots without a log and unreadable logs, current non-deleted non-action rows, trimmed case-insensitive substring match, `(createdAt desc, botId asc, sequence desc)` order, page and byte bounds, snippet with match offsets, `{q, asOf, last}` cursor signed with an in-memory key (`conflict` for another search, `validation` for a bad one); verified by `packages/server-core/test/bot-message-search.test.mjs` (matching, replies, every bot, `authorBotId`, actions/deleted/cleared excluded, no log created, unreadable log skipped, long-message snippet, whitespace collapse, paging without duplicates after a new post, foreign and forged cursors, blank search, limit).
- [x] 1.3 Register the `bots.messages.search` query in `messageProtocol.ts` behind `assertBotAuthority`, map it in `capabilityOf`, and advertise the capability with `bots.v1` (and strip it without bots) in `composition.ts`; verified by a `bot-composition.test.mjs` test over a connected client that the capability is advertised, results come back through `BotMessagesClient`, and read-scoped, capability-bound and project-bound clients are refused as forbidden.

## 2. Client

- [x] 2.1 Add `BotMessagesClient.search(search, {cursor, limit})` with page and result validation in `packages/client-core`; verified by a `packages/client-core/test/bots.test.mjs` test (payload, malformed results and pages rejected) and the connected-client test in 1.3, which is the path a browser client takes.
- [x] 2.2 Expose `messageSearchSupported` on `ServerBots` from the connection's capabilities in `useServerBots.ts`; verified by typecheck and the E2E in 4.2.

## 3. Command Bar

- [x] 3.1 Add `Messages` last in `GROUP_ORDER`, an optional `titleContent` on `CommandBarItem` drawn instead of `title`, and an optional searching message for the dialog's empty state; verified by `scripts/command-bar-messages.test.mjs` (Messages after every place group).
- [x] 3.2 Create `src/workspace/commandBarMessages.tsx`: the context provider, the pure item builder (highlighted snippet, "You in Ada · 3h · In a thread" detail with `formatAgo`, server label with two servers, More messages, retry row), and `useCommandBarMessages(query, isOpen, onLeave)` (open-only, 2 trimmed characters and at most 256 bytes, 200 ms pause, stale answers dropped, More restarts the search when the cursor is refused, reports whether a search is outstanding); style the match with `--tds-link`; verified by `scripts/command-bar-messages.test.mjs`, registered in `npm run smoke`.
- [x] 3.3 Provide the servers in `App.tsx` and append the hook's items in the project Command Bar and `ViewCommandBar`; choosing a message closes the bar, selects Home and opens the bot's chat with `messageId`; verified by the E2E in 4.2 (over a project and over Home).

## 4. Revealing the message

- [x] 4.1 Hand a reply's ID from `BotChat` to `BotThreadPanel`, which loads older replies until it holds it, unpins, scrolls to it, highlights it and clears the focus; verified by the E2E in 4.2 (reply opened twice).
- [ ] 4.2 Extend `e2e/bots.spec.ts`: seed messages and a thread reply, search from the Command Bar over a project and over Home, check the Messages group, its detail and highlight, open a top-level result and a reply result (twice), and capture screenshots of the results list and each revealed message; verified by `npm run test:e2e -- e2e/bots.spec.ts -g "Command Bar finds"` passing.

## 5. Design system and docs

- [x] 5.1 Add rule 64 "Search from the Command Bar" (Checked by: review, pointing to rules 29 and 36) to `packages/design-system/rules/6-long-content.md`, its section in the visual guide, the Checked-by table and checklist, and update every rule count and chapter range (AGENTS.md, README, both terminay-ui skills, which also point a new search to rule 64, `rules.test.mjs`); verified by `node --test --test-force-exit --test-timeout=120000 packages/design-system/test/rules.test.mjs`.

## 6. Validation

- [ ] 6.1 `openspec validate bot-message-search`, `npx tsc --noEmit`, `npm run lint`, `npm run check:ui`, and the affected package suites (`npx turbo run build` first) pass; verified by their exit status.
