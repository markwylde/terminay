## Why

When a bot's agent fails mid-turn and ending its process group is not confirmed once, the bot is blocked straight away: waiting messages are cancelled, new work is refused, and the turn's real failure reason is replaced by "session cleanup failed; bot remains blocked". The contract says a single cleanup failure counts toward a limit of 3 consecutive failures and keeps the turn's recorded outcome (issue #1050).

The cause is in `runNow`: its failure path closes the agent with `await this.closeLive(record.id, 'failure')` inside the `catch` block. A `BotCleanupError` thrown there escapes the `catch` before the `finally` can turn it into a counted cleanup failure, so the queue treats it as "any other failure while finishing an execution" and blocks the bot at once.

## What Changes

- A cleanup failure while closing the agent of a failed turn is recorded as that execution's cleanup failure, exactly like one after a completed, stopped or timed-out turn: it counts toward the consecutive-failure limit, keeps the turn failed with its own reason, and leaves waiting work queued.
- The agent of a failed turn is closed once, in the same place as every other turn's, with the failed outcome kept; any other error from that close still blocks the bot at once, as the spec requires.
- The `Stopping a turn and closing an agent` requirement gains two scenarios: a failed turn's single cleanup failure, and failed turns reaching the limit; its text already requires this.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminay-bots`: `Stopping a turn and closing an agent` adds scenarios that a failed turn's single cleanup failure counts toward the limit and keeps the failure reason, and that failed turns block the bot only at the limit.

## Impact

- `packages/server-core/src/botService/service.ts` (`runNow` failure path).
- New test `packages/server-core/test/bot-failed-turn-cleanup.test.mjs`.
- No API, storage or UI change.
