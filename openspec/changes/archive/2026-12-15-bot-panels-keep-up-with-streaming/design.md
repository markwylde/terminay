## Context

`ServerBots.revision` moves on every change the server's bot projection sees, including every transcript append of every bot. `BotMemoriesPanel` keyed its read effect on it: each move cleared a 150 ms timer and dropped the read in flight, so while any bot streamed faster than once per 150 ms the tab never read. `BotTriggersPanel` keyed `load()` on it: each move started three reads (`triggers`, `triggerFirings`, `upcomingTriggers`) with nothing ordering their answers, so a slow older answer could land after a newer one.

`BotSessionsPanel` already solves the same problem inline (Sessions list keeps up with streaming sessions): a sequence number, one live read in flight, a dirty flag, and a trailing timer that reads at most once a second.

## Goals / Non-Goals

**Goals:**

- Memories loads and stays current while bots stream.
- Triggers reads at most about once a second for server changes, and the newest read always wins.
- User-driven reads (search, pin, trigger action, bot change) stay immediate.

**Non-Goals:**

- Changing `BotSessionsPanel`, whose live reads also page and track the projection's recent sessions; it keeps its own logic.
- Making `ServerBots.revision` finer-grained (per bot or per kind). That is a protocol and projection change, larger than this fix.
- The bot tab's context rail. It reads upcoming firings from the projection (`server.upcoming`), which `useServerBots` already refetches per bot, and starts no read of its own.
- The Triggers tab on a server without trigger sources. It reads as before and then shows its notice; gating that read is unrelated to this fix.

## Decisions

1. **One live-read controller, `liveReads.ts`.** A plain function, not a hook, holding: a sequence number; whether the newest read is out; whether a change came while it was out; when it started; and one trailing timer. `now()` starts a read at once and supersedes any read out. `changed()` reads at once if the last read started more than the interval ago and none is out; otherwise it marks the change and reads when the interval is up and the read out has answered. Only the newest read's answer or error is delivered. A small `useLiveReads` hook wires it to React: a change of the read function (its inputs) calls `now()`, a change of the revision calls `changed()`, unmount disposes it. Alternative: copy the Sessions logic into both panels. Rejected: three copies of subtle timer code, none testable without a browser. Alternative: `useThrottledValue(server.revision, 1000)` as the effect key. Rejected: it throttles reads but neither orders answers nor waits for a read out, so a slow read is still overlapped and can still lose to an older one.
2. **Interval of 1 000 ms**, the same as Sessions, so the bot tab's panels keep one rhythm.
3. **Triggers reads its three lists as one read.** The controller's read is the `Promise.all` of the three; they are delivered together, so the tab never mixes lists from two reads.
4. **Memories keeps its 150 ms search debounce**, now only for the typed search: the settled search changes the read function, which reads at once.
5. **A read's inputs are compared by value.** While the viewed bot streams, `useServerBots` replaces its `BotProfile` every 120 ms, so `bot.pinnedMemories` is a new array each time. Memories keys its read on the pinned paths joined into a string, so a refreshed profile with the same pins does not read at once.
6. **What the user did reads at once.** Memories calls `now()` after a create or save (`onSaved`), a pin or unpin, and a delete's commit; Triggers after each action and after a save or resume in the editor. Otherwise a new memory would not be in the list for up to a second, and the editor would lose it.
7. **Controller semantics that are easy to get wrong**, each unit-tested: a superseded read's answer or error is dropped and does not end the newest read; a rejected or throwing newest read ends like an answer and still runs the trailing read; `now()` clears a pending trailing read and any marked change; repeated changes inside the interval never push the trailing read back; `dispose()` drops pending answers and timers. A read out for ten seconds (`STUCK_READ_MS`) no longer holds changes back: the next change supersedes it, so a request lost on the transport cannot freeze the panel, as the old cancel-on-every-move code could not either. The trailing wait is clamped to the interval, so a clock stepping back never holds it off.
8. **The hook absorbs a revision that comes with new inputs.** When the read function changes, the hook reads at once and records the current revision as seen, so a bot switch that also moves the revision reads once, not twice. The hook makes a new controller in its mount effect and disposes it in cleanup, so React's StrictMode remount gets a live one. `answer` and `fail` are held in refs, so inline callbacks never trigger reads.
9. **The bot tab's Memories and Triggers counts use the controller too.** `useTabCounts` re-read on a throttled value of the bot's sessions and cancelled its read each time; a read slower than a second never landed. It now reads through `useLiveReads` with the bot's sessions as its change signal.

The change stays in the renderer and uses only the existing `ServerBots.client` calls, so it crosses no process, preload or server boundary.

## Risks / Trade-offs

- [A change shows up to a second late] → The same bound Sessions has; the spec states "within about a second".
- [A slow server keeps a read out for long] → No other live read starts for up to ten seconds; when it answers, one more read picks up the latest state, as Sessions does. Past ten seconds the next change starts a fresh read.
- [The reproduction tests use real time in Chromium] → Their bounds leave wide margins (at most two reads where the old code made ten); the controller's exact timing is covered by fake-timer unit tests.

## Migration Plan

None. Renderer-only; ships with the next build.

## Open Questions

None.
