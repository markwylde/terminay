## Context

The Command Bar (`src/workspace/CommandBar.tsx`) is drawn twice: by a project (`App.tsx`, the macro launcher) and by the workspace view over Home or with no project (`ViewCommandBar`). Both list commands, then places from a synchronous, in-memory search (`searchHome`), already across every attached connection. Bot messages live on Terminay Server in `BotMessageStore` (`packages/server-core/src/botService/messages.ts`), one durable log per bot (ADR-0093), with threads in the same log (ADR-0135), Terminay actions recorded as entries in it (ADR-0134), and other bots' posts marked with `authorBotId` (ADR-0177). `bots.messages.list` with `search` already matches top-level messages and replies for one bot, bounded and paginated; it is what the runtime's `chat_list search` uses. A client that wanted every bot would need one call per bot per keystroke, its excerpt starts at the start of the message rather than at the match, and action entries are included.

A bot's chat tab already accepts a `messageId` target (`BotTabTarget`) and clears it once shown: `BotChat` scrolls to a top-level message, loading older pages until found, but for a reply it only opens the thread.

Issue #999 (bot bookmarks in the Command Bar) is being built in parallel, so the Command Bar change stays additive: a new module and group, one optional item field, and new requirements rather than a rewrite of "Command Bar contents".

## Goals / Non-Goals

**Goals:**
- One bounded server query searches every bot's log; the renderer never loads histories to search.
- Message results never push commands or places down.
- The same code path serves Desktop and browser clients.
- Opening a result reveals the message, including a reply inside its thread.

**Non-Goals:**
- Full-text indexing, relevance ranking or fuzzy matching. Substring match, newest first, as the runtime search does.
- Searching execution transcripts, attachments, memories or banners.
- A search box in the Bots tab (excluded by the issue).
- Capping how far back revealing an old result pages (existing reveal behaviour; see Risks).

## Decisions

1. **A new cross-bot query, not N per-bot lists.** `bots.messages.search {search, limit?, cursor?}` walks every served bot's current, non-deleted rows (Clear chat already empties a log), skips action entries, matches the trimmed search with the same case-insensitive substring test `listPage` uses, sorts by `(createdAt desc, botId asc, sequence desc)`, and returns a page bounded by the existing limits (default 10, cap 25, page bytes). Turned-off bots are searched, as they are places. *Alternative:* fan out `bots.messages.list` per bot from the client: N round trips per keystroke, per-bot cursors to merge, actions not excluded. Rejected. *Boundary (authority):* the query sits behind `assertBotAuthority`, like every user-facing bot operation, so read-scoped and project-bound clients, MCP principals and bot executions are refused; it grants nothing `bots.messages.list` does not already grant.

2. **Read-only log access.** The search reads a bot's log from memory, or loads it only if its file exists; it never creates a directory or file for a bot with no log, and a log that cannot be read is skipped instead of failing the search. *Boundary (durable state, ADR-0088):* a read never writes canonical state.

3. **Snippet around the match, not the leading excerpt.** Each result carries `snippet` (at most 160 UTF-16 code units, whitespace collapsed, ellipses where cut, never splitting a surrogate pair) and `matchStart`/`matchLength` inside it. Matching for the snippet runs on whitespace-collapsed text with a whitespace-collapsed query; the text is lower-cased one character at a time and each lower-cased unit is mapped back to the character it came from, so a character whose lower case is longer (İ) still yields the right match position and a highlight that covers whole characters. *Boundary (response size):* the full text and attachments never leave the server in a search.

4. **Small snapshot cursor bound to the search.** The cursor is `{q, asOf, last}` (the lower-cased search, the server time of the first page, and the last returned `(createdAt, botId, sequence)`), base64url JSON signed with an HMAC key the store holds in memory. Later pages skip rows created after `asOf`, so new posts never duplicate or shift results (a post stamped in the same millisecond as `asOf`, or under a clock stepped back, can still appear: an accepted limit of a time snapshot, which costs no per-bot state in the cursor); deleted messages drop out because pages read current rows. A cursor for another search is refused as `conflict`, a malformed or forged one as `validation`, matching the per-bot list. A restart refuses old cursors; the client then searches that server again. *Boundary:* the cursor carries no authority; it only positions a read the caller may already make. Its size does not grow with the number of bots.

5. **Capability-gated.** `FEATURE_CAPABILITIES.botMessageSearch = 'bots.messages.search.v1'`, advertised with `bots.v1` only when the server serves bots, listed among the client's optional capabilities, and mapped in `capabilityOf`. `useServerBots` exposes it as `messageSearchSupported`. *Boundary (client/server negotiation):* a client queries only servers that advertise it, so an older server yields no Messages group and no error.

6. **Command Bar: a separate provider, a separate group.** A new module, `commandBarMessages.tsx`, owns `useCommandBarMessages(query, isOpen, onLeave)` and a context that `App.tsx` provides with the attached servers that can search (search function, label, bot names) and an `open(target)` callback. Both Command Bars append its items after their places; `Messages` is last in `GROUP_ORDER`. `CommandBarItem` gains one optional field, `titleContent`, drawn instead of `title`, so the snippet can be highlighted. The hook searches only while the bar is open, after 2 trimmed characters (and at most 256 bytes) and a 200 ms pause; each search has a generation and answers to older generations are dropped. It reports whether a search is outstanding, so the dialog says "Searching messages…" instead of "Nothing matches your search." while only messages could match. Times use `formatAgo`; the highlight uses `--tds-link`. *Boundary (renderer/server):* the renderer holds at most the pages a person asked for, never a history. This keeps the change out of `searchHome` and the places code, so #999 can add its own group alongside.

7. **Reveal a reply in its thread.** `BotChat` already opens the thread for a reply; it now hands the reply's ID to `BotThreadPanel`, which loads older replies until it holds it, unpins from the bottom, scrolls it into view and applies the same `bots-msg--focus` highlight, then clears the focus so the same reply can be revealed again. The tab already clears a message focus once shown, so choosing the same result twice reveals it twice.

## Risks / Trade-offs

- [A server with many bots and long logs scans every row per query] → logs are already loaded into memory by the chat views; the scan is linear and queries are debounced. Revisit with an index if measurements show it matters.
- [Opening a very old result pages through history to reach it, as notification links already do] → accepted for now; a cap or jump-to-message read is a later change.
- [Results from several servers are listed per server, not merged by time] → merging across servers would need a cross-server cursor for little gain.
- [Rule 64 changes the rule count referenced in several docs] → update every reference and the count test together.
- [The Command Bar spans every attached connection, while ADR-0047 binds a window to one server] → this follows the existing Command Bar places contract; message search adds no new cross-server reach.

## Migration Plan

Additive. Old clients never send the query; new clients skip servers that do not advertise it. Rollback is removing the capability advertisement.

## Open Questions

None.
