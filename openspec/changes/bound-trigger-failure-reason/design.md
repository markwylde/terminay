## Context

`BotTriggers.syncFirings` copies each linked session's state and `reason` into its firing with `BotStore.putFiring`. It runs from the `BotSessionStore` `changed` listener and from the `finally` of `BotTriggers.drain`. A session reason may be up to 8 KiB, blank, or otherwise unchecked on write; `storedFiring` (used by `putFiring` and when loading `bots.json`) refuses a firing reason that is over 1 KiB, blank or contains NUL, by throwing `BotError('validation', 'invalid firing reason')`. `EventEmitter.emit` runs listeners synchronously, so the throw escapes from `sessions.commit`, inside `sessions.patch`, inside the failure branch of the execution runner. The runner treats it as a cleanup failure, the queue blocks the bot, and `recordFinishFailure` overwrites the session's reason with "session cleanup failed; bot remains blocked", which the next sync copies into the firing. From `drain`'s `finally`, the same throw becomes an unhandled rejection and skips the re-drain. The adapter check builds its reason from a prefix plus up to 1 KiB of stderr, so one long traceback is enough.

## Goals / Non-Goals

**Goals:**
- No reason, from any source, can make a firing write fail.
- Firing bookkeeping cannot fail an execution, the session store, or the trigger queue.

**Non-Goals:**
- Changing the 8 KiB session reason limit or the 1 KiB firing limit.
- Changing how the adapter check builds its message, or which reasons are redacted before they reach a firing.
- Relaxing validation of firings loaded from `bots.json`.

## Decisions

1. **Bound in `BotStore.putFiring`, not at each caller.** `triggerState.ts` exports `BOT_FIRING_REASON_BYTES` (1024, also used by `storedFiring`) and `firingReason(value)`: a string loses NUL characters and is cut with `utf8Head` from `gate.ts` (character boundary, no imports, so no new import cycle); a blank result becomes `null`; any other value is returned unchanged so `storedFiring` still rejects it. `putFiring` applies it before validation, covering every caller (sync, restart skips, source failures, run now). Alternative: truncate only in `syncFirings`, as the issue suggests; rejected because other firing writes take reasons from errors too. Alternative: make `storedFiring` truncate; rejected because it also validates what is loaded from disk, where an oversized reason means a corrupt or foreign file and is still refused. Alternative: `utf8` from `messages.ts`; rejected because `messages.ts` imports `store.ts`.
2. **`syncFirings` compares the bounded reason.** Otherwise a long session reason never equals the stored firing reason and every session change rewrites the firing, which emits store `changed` and re-runs source reconciliation.
3. **`syncFirings` guards each firing itself.** Each firing's read-and-write is wrapped in `try/catch`; a failure is logged as `[terminay] bot trigger firing update failed: bot=<id> firing=<id>: <message>` with `console.error`, as the service's other background failures are, and the loop continues. Listing bots and firings is guarded the same way. Guarding inside `syncFirings` covers both the `changed` listener and `drain`'s `finally`. An execution that has ended does not change again, so a failure also schedules one retry of that bot's sync after `BOT_FIRING_RESYNC_MS` (30 s, unref'd, cleared by `stop`); the firing is otherwise caught up on the bot's next session change or by the drain at the next start. Listing a bot's sessions clones them, so it is done only when the bot has a pending or running firing that follows an execution. Alternative: catch only in the listener; rejected because `drain`'s `finally` would still throw. Alternative: defer the sync with `queueMicrotask`; rejected because it changes ordering that existing tests rely on and still leaves a throw on an unhandled path.

Boundaries: the change stays inside the server-side bot service. It changes only the length and blank handling of text already written to the firing record; what is redacted before it reaches a firing is unchanged. Nothing crosses the renderer, preload or remote-access boundary.

## Risks / Trade-offs

- [A firing shows a shortened reason] → The full reason stays on the execution and in its runner output; the firing links to the execution.
- [Catching hides a real defect in `syncFirings`] → It is logged with the bot and firing ids, and a test covers the failure path.
- [A firing write keeps failing] → One retry is pending per bot at a time, so a persistent failure logs every 30 s rather than in a loop.

## Migration Plan

None. Stored data is unchanged; firings already on disk are within the limit, as they could not have been written otherwise.

## Open Questions

None.
