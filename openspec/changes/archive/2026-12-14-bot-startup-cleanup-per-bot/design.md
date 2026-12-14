## Context

`BotService.reconcileNow` (`packages/server-core/src/botService/service.ts`) runs at startup. For each bot it rewrites unfinished session records and, when the engine is reachable and the bot's container is running, runs `terminay-run --kill-all` in that container. It then removes leftover Files helper containers. Any failure along the way sets one local `cleaned = false`, and the result is stored in a single `initialized` flag.

`dispatchExecution` checks `initialized` before every message and trigger firing. When it is false it calls `reconcile()` again, which repeats the whole pass, including `--kill-all` in every running container, and refuses the dispatch if the flag is still false. One bot whose exec keeps failing therefore refuses every bot, and each refused attempt ends processes in every healthy container, including Shell and sign-in sessions opened after startup.

The runtime cleanup-failure block (`queue.blocked`, `retryCleanup`) is already per bot. Startup cleanup already clears it on success (`queue.unblock(botId, true)`), which the requirement "Reconciliation unblocks only after confirmed cleanup" relies on; that stays, and now happens per bot when that bot's startup cleanup is confirmed.

## Goals / Non-Goals

**Goals:**
- A bot's failed startup cleanup refuses only that bot.
- A retry re-sweeps only containers whose startup cleanup is not confirmed, and a confirmed bot is never un-confirmed.
- One slow container does not delay the others' startup cleanup.
- Keep a server-wide gate for conditions that are not one bot's.

**Non-Goals:**
- Changing what startup reconciliation does to session records, messages or trigger firings, or how often `remember.resume` and `handOvers.reconcile` run.
- Trigger gate commands and source runners, which run in a bot's container outside agent executions; they are not gated by startup cleanup today and stay so.
- A failed inspect of one container inside `environment.reconcileAll()` still reads as an unavailable engine. Narrowing it would need the environment to report per-bot failures; recorded as a follow-up, not done here.
- Sessions started in an *unconfirmed* bot's container after startup (a Shell, a sign-in, a trigger source runner) are ended by that bot's own `--kill-all` retry, as every retry did before this change. Sparing them needs `terminay-run` to tell startup leftovers from newer records, an image change left for a follow-up. A confirmed bot's container is never swept, so this cannot reach a healthy bot.
- A mention hand-over to a refused bot posts the existing "could not be reached" notice with the refusal reason; that is already per bot.

## Decisions

**Track unconfirmed startup cleanup as a set of bot ids.** `BotService` keeps `startupUncleaned: Set<string>`. A full reconciliation adds every bot, then removes each bot whose cleanup succeeds. Bot removal drops its id. Alternative: a set of *confirmed* bots. Rejected: a bot created after startup has nothing to clean, and with an "unconfirmed" set it is admitted without a special case.

**Only a full reconciliation adds bots to the set.** The public `reconcile()` (startup) marks every bot unconfirmed. Until a full run has marked them, a retry also runs in full, so a dispatch that arrives before the startup reconciliation still sweeps every container. A server-wide retry never adds a bot, even if it finds the engine unavailable, so a confirmed bot stays confirmed until the next start. Alternative: re-add every bot whenever no driver is available. Rejected: it would sweep a healthy container again after a transient outage, which is the harm #1052 reports.

**The server-wide retry is private and never downgrades a full run.** `dispatchExecution` calls a private `retryReconcile()`, which runs the pass with confirmed bots skipped. `reconcile()` keeps its public signature. A full `reconcile()` that arrives while a retry is in flight waits for it and then runs in full; two full calls still coalesce. A full run also waits out any per-bot cleanup retry in flight before it marks bots, so a retry finishing mid-pass cannot confirm a bot the pass has just marked. Alternative: a boolean on `reconcile()`. Rejected: it leaks retry semantics into the public API, and coalescing would let a full call silently become a partial one.

**`initialized` keeps only the server-wide conditions.** It is true when a driver was obtained, the environment reconciled, and leftover helpers were removed. Helper removal stays server-wide: helpers are not one bot's agent processes, and a failure to list or remove containers means the engine itself is misbehaving. Alternative: make helper removal non-blocking. Rejected for this change: it alters a separate contract and is not what #1052 reports.

**Startup sweeps run concurrently.** After the per-bot record pass, `reconcileNow` runs every unconfirmed bot's cleanup with `Promise.allSettled`. Each exec already has its own deadline (`BOT_KILL_DEADLINE_MS`). Alternative: keep them sequential. Rejected: one exec hanging to its deadline would hold every other bot's startup for that long. The number of bots on one server is small, so the burst of execs is bounded by the bot count.

**A refused bot retries only its own cleanup, reading the container live.** After the server-wide gate, `dispatchExecution` calls `retryStartupCleanup(botId)` when the bot is unconfirmed. It reuses the container check `retryCleanup` already applies (inspect by name, look up a running container by labels, require the container to be this server's and this bot's): no running container and a stopped or missing one confirms cleanup without an exec; a running managed container gets `--kill-all`; anything else (paused, unmanaged, unreadable) fails closed. On success it resets activity, calls `queue.unblock(botId, true)`, re-pauses a disabled bot, removes it from the set and resumes that bot's failure follow-ups. Concurrent dispatches for one bot share one in-flight retry. If the bot is still unconfirmed, the dispatch fails with `BotBlockedError('engine', BOT_CLEANUP_UNCONFIRMED)`, the same wording as any other unconfirmed cleanup, which the message log shows and the trigger path records as the firing's reason. Alternative: trust the cached `environment.state`. Rejected: it can be stale after an engine outage (reading `failed` and confirming without an exec) and does not detect a renamed container.

Startup itself keeps reading `environment.state` after `reconcileAll()` has just refreshed it, as today. A server-wide retry sweeping a still-unconfirmed bot uses the same live check as the per-bot retry. Cleanup re-reads the bot's profile after its exec, so a bot disabled meanwhile stays paused and a bot deleted meanwhile keeps no state.

**Failure follow-ups resume per bot.** `failureFollowUps.reconcile` runs at the end of reconciliation for the bots whose cleanup is confirmed (when the server-wide gate is open), and for one bot when its retry confirms (only while the server-wide gate is open and the server is not shutting down).

**Swallowed cleanup errors are logged once.** A failed startup or retry cleanup logs `[terminay] bot startup cleanup failed: bot=<id>: <error>` with `console.error`, as other bot cleanup failures are logged.

Boundary: this stays inside the server's bot service and the engine driver it already uses, and keeps the bot/container boundary of ADR-0170: it runs `terminay-run` only as root in a container the server manages for that bot. It runs nothing new and narrows which containers a retry touches.

## Risks / Trade-offs

- [Two dispatches race the retry] → one in-flight promise per bot serializes them.
- [A bot is deleted while its retry runs] → removal drops the id; after its exec the retry writes no activity, queue or follow-up state for a bot that no longer exists.
- [Concurrent startup execs load the engine] → bounded by the number of bots; each has its own deadline.

## Migration Plan

None. State is in memory and rebuilt at each start.

## Open Questions

None.
