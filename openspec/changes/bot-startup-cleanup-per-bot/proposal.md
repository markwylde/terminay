## Why

After a server restart, if ending the leftover processes in one bot's container fails (its pids limit is reached, or the exec outlives its deadline), every other bot is refused too: each message and trigger firing fails with "bot restart reconciliation is not complete" until that one container recovers. Worse, each refused attempt re-runs startup cleanup in every running bot container, so a Shell or sign-in session the user opened in a healthy bot's container in the meantime is ended (#1052).

The cause is that startup reconciliation keeps one server-wide "reconciled" flag. Any one bot's failed cleanup leaves it false, and the only retry is the whole reconciliation again.

## What Changes

- Startup cleanup is confirmed per bot. A bot whose cleanup failed is refused on its own; every other bot admits work as soon as reconciliation finishes.
- A refused bot's message or trigger firing retries only that bot's startup cleanup, reading its container's current state and failing closed as the existing cleanup retry does. Concurrent dispatches share one retry.
- A bot whose cleanup is confirmed never has its container swept again until the next server start, including through a server-wide retry.
- Startup sweeps of the bots' containers run concurrently, so one hanging exec does not hold up the others for its deadline.
- The refusal for a bot with unconfirmed startup cleanup names the unconfirmed cleanup and the container engine, as any other unconfirmed cleanup does. The failure is logged.
- The server-wide gate stays only for what is not one bot's: the container engine being unavailable at startup, or leftover helper containers not being removed.
- A bot's pending failure follow-ups resume when its own cleanup is confirmed, not only when every bot's is.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminay-bots`: adds a requirement that startup cleanup is confirmed, refused and retried per bot.

## Impact

- `packages/server-core/src/botService/service.ts`: `reconcile`, `reconcileNow`, `dispatchExecution`, `retryCleanup` (shared container-state check), bot removal.
- `packages/server-core/test/bot-restart-per-bot.test.mjs` (new) and `packages/server-core/test/fixtures/bot-test-runtime.mjs` (the exec-failure hook also receives the container name).
- No protocol, storage or UI change.
