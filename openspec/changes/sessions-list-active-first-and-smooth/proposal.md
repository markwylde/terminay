## Why

On a phone, the bot Sessions list is too laggy to scroll while any session is running (#955), and a session that is still working sits among finished ones, so the user has to hunt for it (#957: a Working session showed fifth, below four Done ones).

Both come from the same list. Every transcript update of a running session re-reads the bot. The Sessions tab answers each re-read by fetching the whole session list again and redrawing every row, about eight times a second. On a phone-class CPU that leaves a third of scroll frames over 50 ms. The list is also sorted by start time only, so an older active session falls below newer ended ones.

## What Changes

- The Sessions tab lists active sessions (queued, running, needs you) above the rest, each group newest first. This is the order the context rail already uses. A session that ends moves into the ended group without a reload.
- With no session chosen, the first listed session is selected, so applying a trigger filter selects its newest active session, or its newest session when none is active. The shown session stays selected when it ends and moves down the list.
- While sessions stream, the Sessions tab re-reads its list at most about once a second, not once per update. A change of filter, search or bot still re-reads at once. A stale answer never replaces a newer one.
- A row is redrawn only when what it shows changes: its title, status, origin, duration, age or selection.
- The session being read follows the bot's latest state of that session, so Stop, permission prompts and its transcript are not slowed by the list's throttle.
- A live re-read never starts while an earlier read is unanswered. It waits for that answer, then reads once, so a slow connection cannot starve the list.
- The bot tab's Memories and Triggers counts are re-read at most about once a second as the bot changes, not on every transcript update.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminay-bots`: the Sessions requirement orders the list active first and selects the first listed session. A new requirement keeps the Sessions list responsive while sessions stream.

## Impact

- `src/workspace/bots/BotSessionsPanel.tsx`: list ordering, sticky default selection, a throttled re-read with a stale-answer guard, memoised rows, and a live detail record.
- `src/workspace/bots/BotTab.tsx` and a new `useThrottledValue.ts`: `useTabCounts` re-reads at most about once a second.
- `src/workspace/bots/botsModel.ts`: one shared active-first ordering, used by the rail's recent sessions and the Sessions list, and `newerCopy`, which picks the later of two copies of a session.
- `scripts/bots-ui-harness.tsx` and `scripts/bots-ui.test.mjs`: a React profiler and controllable session reads in the harness; ordering, selection, filter-race and streaming-and-scrolling tests at phone size. `src/workspace/bots/botsModel.test.ts`: the ordering rule, which CI runs.
- No protocol, server or preload change. The bot change events and the projection's own re-read are unchanged.
