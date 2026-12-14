## Context

`BotService.runNow` runs one execution and returns `{ cleanup: 'ok' }` or `{ cleanup: 'failed', error }` to the queue. The queue counts `cleanup: 'failed'` toward `BOT_CLEANUP_FAILURE_LIMIT` (3) and only blocks on the third consecutive one. A rejected `run()` is "any other failure while finishing an execution" and blocks the lane at once, cancelling waiting work, and the failure report then overwrites the turn's reason with "session cleanup failed; bot remains blocked".

`runNow` closes a live agent in two places:

- in `finally`, `closeLive(record.id, 'end')`, wrapped so a `BotCleanupError` becomes `cleanupFailure` and anything else rethrows;
- at the end of the `catch` for a failed turn, `await this.closeLive(record.id, 'failure')`, unwrapped.

`closeLive` rejects with `BotCleanupError` when the runner close (the agent's `--kill`) is not confirmed. Thrown from `catch`, that error is already propagating when the `finally` runs. The `finally` sees `live.closing`, awaits `live.stop`, and converts the same rejection into `cleanupFailure`, but finishing the `finally` normally does not cancel the exception in flight, so `runNow` still rejects and the queue blocks the bot.

## Goals / Non-Goals

**Goals:**

- A failed turn's unconfirmed agent cleanup counts toward the consecutive limit like every other execution's.
- The failed turn keeps the reason its agent failure produced.
- Waiting work stays queued unless the limit is reached.

**Non-Goals:**

- Changing the limit, the blocking threshold, the retry or reconciliation paths.
- Changing how non-cleanup errors from finishing an execution block the bot.
- The adjacent issues listed under Risks.

## Decisions

1. **Close the agent once, in `finally`, with the reason the turn ended.** `runNow` keeps a `closeReason` of `'end'`, and the failure path sets it to `'failure'` instead of closing the agent itself. The `finally` calls `closeLive(record.id, closeReason)` inside its existing handler, so a `BotCleanupError` becomes `cleanupFailure` and is returned to the queue as `{ cleanup: 'failed' }`, and any other error still escapes and blocks the bot at once. Because the `finally` releases the startup permit and clears the remember timer before it closes the agent, a failed launch no longer holds a machine-wide startup slot while its kill is retried for up to 5 minutes.
   - Alternative: keep the close in `catch` and catch `BotCleanupError` there (the issue's suggestion). Rejected: it leaves two handlers to keep in step, awaits the rejected `live.stop` twice, and closes before the startup slot is released.
   - Alternative: drop the failure close and let `finally` close with `'end'`. Rejected: `closeLive` records `'end'` as `completed`, which would overwrite the failed outcome.
   - Alternative: make the queue tolerate a `BotCleanupError` rejection. Rejected: the queue's contract is that `run()` reports cleanup as a value; fixing the producer keeps one place that decides what counts.

No security or architectural boundary is crossed: the execution capability is still revoked in `finally` before the result is returned, and a blocked bot still retries the failed turn's unconfirmed process group before it admits new work.

## Risks / Trade-offs

- [A failed turn's close now runs after the `finally`'s permit release and remember-timer clear] → Both are independent of the agent's process; the spec requires the startup slot to be released at failure.
- [Adjacent issues in the same block stay as they are] → Out of scope and tracked separately: when a failed turn is itself the third consecutive cleanup failure, its failure follow-up is accepted when the turn is first marked failed, before the block; a launch failure inside `runner.open()` already tries one kill of its own before `runNow` closes; Stop arriving during the failure path's diagnostic awaits can be overwritten by the failed outcome.

## Migration Plan

None. Behaviour change only; no stored data changes.

## Open Questions

None.
