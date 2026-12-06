## Context

`BotSessionsPanel` reads a bot's sessions with `server.client.sessions(botId, filter)` and keeps them in local state. That read runs again whenever `server.sessions.get(botId)` changes. `server.sessions.get(botId)` is the projection's recent sessions (`useServerBots`).

The server's session store emits `changed` for a bot on every transcript append (`sessions.ts` `append`). `useServerBots` answers each change with `loadBot`, throttled to one per 120 ms. `loadBot` publishes a new recent-sessions array every time. So, while any session of the bot streams, the Sessions tab:

1. fetches the whole filtered session list again, about eight times a second. Each record carries up to 256 KiB of runner output, and a bot keeps at least 200 sessions, or every session from the last 30 days if that is more.
2. renders every row again. `Row`s are not memoised, and each fetch returns fresh objects.
3. re-reads the Memories and Triggers counts (`useTabCounts` in `BotTab.tsx`, keyed on the same array) and sets a fresh counts object. That is two more requests and one more commit per update.

Measured in the Chromium harness at phone size (390×844, CPU throttled 6×), with 200 ended sessions and one streaming session: 24 list reads for 24 updates. Each commit re-rendered 102% of the tree, 2.6 s of render work in a 3 s window. While scrolling, 25 of 75 frames ran over 50 ms, the worst at 133 ms. That matches #955.

The list is sorted by `startedAt` only (#957). The context rail already pins active sessions first through `recentSessions` in `botsModel.ts` ("Active sessions pinned in recent sessions").

## Goals / Non-Goals

**Goals:**

- List active sessions (queued, running, needs you) first in the Sessions tab, each group newest first, using the rail's definition and code.
- Keep the session the user is reading selected when the order changes.
- A streaming session costs the Sessions tab about one list read a second and redraws only the rows that changed. The detail pane stays as live as before.
- The list still converges on the latest state, filter changes stay immediate, and a stale answer never wins.

**Non-Goals:**

- Changing the bot change event cadence, `useServerBots`' `loadBot` re-read, or the protocol. That includes leaving runner output out of list reads, which would change the `bots.sessions` contract for every reader. Noted as follow-up work.
- Virtualising the list. With memoised rows, a static list scrolls without main-thread work. The cost left is the initial render of a very long list, which this change does not make worse.

## Decisions

1. **One active-first ordering in `botsModel.ts`.** Add `activeFirst(sessions)`: it returns a new array, newest first, with the active group before the rest, and never mutates or filters its input. `recentSessions` keeps its `foregroundSessions` filter and orders with `activeFirst` before slicing. The Sessions panel uses `activeFirst` in place of its `startedAt` sort, so remember sessions under the Remember filter are ordered the same way. *Alternative:* sort on the server. Rejected: the `bots.sessions` read is newest first for its other readers (projection retention, check-ins, failure follow-ups), and the ordering is a presentation choice.

2. **Sticky default selection.** The panel keeps the explicit `selected` id (set by a click or a request) and adds `shown`, the id it showed by default. The record shown is `selected`'s record if `selected` is set. Otherwise it is `shown`'s record while that session is still listed, and the first listed session when it is not. Each read's answer records the default it shows. So a running session shown first stays shown when it completes and moves down, and a filter that removes it falls back to the new first row. Applying a trigger filter clears both, so it selects the first listed match. *Alternative:* re-pick `list[0]` on every render. Rejected: the detail would jump to another session the moment the one being read ends.

3. **Throttled live re-reads, immediate filter re-reads, latest answer wins, no overlap.** One `read()` function takes a sequence number, and only the newest started read may set the list or error. A filter effect (client, bot, origin, outcome, settled query, trigger, opened) cancels any pending trailing read and reads at once. A live effect, keyed on the projection's recent sessions, does one of three things. While a read is unanswered, it marks the list dirty, and the answer then schedules one read a second after that read began. Otherwise it reads at once when no read started in the last second, or keeps one trailing read pending until a second has passed. A later update never pushes that read back, so streaming cannot starve it. Never overlapping matters on a slow link. A read that takes longer than a second would otherwise be superseded, and its answer thrown away, every time. *Alternative:* re-read only when a list-visible field of the recent sessions changes. Rejected: the recent sessions hold only the newest 20 plus active ones, so changes to older rows and transcript-based search matches would be missed.

4. **The detail reads the later copy.** `SessionDetail` gets `newerCopy(recent.find(id), listRecord)`. An ended copy beats an active one, then the copy with more transcript wins, and a tie keeps the projection's. The projection's copy is usually the later one, but it keeps its old array when one of its reads fails. The projection refreshes about eight times a second, so Stop, permission prompts, runner output and transcript re-reads (`useBotSession` keys on `transcriptBytes`, `segments`, `state` and `permission`) are no slower than before. Remember sessions are not in the projection and use the list record, which is unchanged behaviour for them.

5. **Memoised rows with primitive props.** A `SessionRow` wrapped in `memo` takes `id`, `state`, `title`, `detail`, `selected` and a stable `onOpen(id)`. The parent builds the row props in a `useMemo` keyed on the list and the 30-second `now`, so a parent render caused by something else does not rebuild them. Rows whose words did not change skip rendering even though every read returns fresh records.

6. **Tab counts throttled.** `useTabCounts` still re-reads memories and triggers on every bot change. Remember passes, trigger edits and memory edits all arrive that way, and none of them changes the sessions' ids or states. But it keys on `useThrottledValue(projection sessions, 1 s)`, so a streaming session costs at most one count read a second. It only sets counts that differ from the ones held. *Alternative:* key on session ids and states. Rejected in review: it missed those edits.

No security or process boundary is crossed. All of this is renderer code using the existing `BotsClient` reads through the preload transport. The server's per-bot authority checks on `bots.sessions`, `bots.memories` and `bots.triggers` are unchanged.

## Risks / Trade-offs

- [A list row's state can lag up to about a second during streaming] → The leading read makes the first change after a quiet second immediate, and the trailing read guarantees the last change lands. The detail pane is not throttled (Decision 4).
- [Each list read still carries every session's runner output] → Now about one read a second, not eight. Leaving runner output out of list reads is a protocol change, left as follow-up work.
- [`useServerBots` still re-reads the bot eight times a second while streaming] → Its consumers (rail, cards) are small, and changing that cadence affects every bots view. Out of scope.
- [The harness bots UI tests are not part of CI] → The ordering rule is also covered by `botsModel.test.ts`, which CI runs in `test:workspace-models`. The panel tests run with `npm run test:bots-ui`.

## Open Questions

- Should `bots.sessions` gain a summary form without runner output for list readers? Leaving that for a separate change if one read a second still proves heavy on large bots.
