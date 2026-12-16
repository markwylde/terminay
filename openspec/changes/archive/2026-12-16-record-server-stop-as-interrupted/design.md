## Context

`BotService.shutdown()` calls `stopBot()` for each bot. That closes every execution with the `bot-stop` reason, which `closeLive` records as *stopped* with no reason. `reconcileNow()` marks executions left running by a killed server as *interrupted*, also with no reason. Neither posts anything to the chat. `failureFollowUps` only acts on *failed* and *timed-out*.

On 2026-11-29 both paths ran within 17 minutes. An out-of-memory kill of an unrelated Chrome made systemd (`OOMPolicy=stop`) stop the unit. The 21:27 shutdown was orderly, so the session was recorded *stopped*. The 21:44 one exceeded the 15 second stop timeout and was killed, so the session was recorded *interrupted*. Same cause, two outcomes.

## Goals / Non-Goals

**Goals:**

- One recorded outcome, with a reason, however the server stops. The only exception is a cleanup failure that blocks the bot, which keeps its existing outcome.
- The user learns of it without asking, and the bot can read it in its message log.

**Non-Goals:**

- Preventing out-of-memory stops, or changing the systemd unit.
- Resuming or retrying work after a restart. Side effects such as uploads could repeat (ADR-0109, and the terminay-bots contract).
- Treating an interruption as a failure.
- Reporting queued messages that never started. They keep their existing handling.

## Decisions

### Interrupted, not failed

The agent and its task did nothing wrong, and *failed* would wake the bot through failure follow-up, which is a form of automatic resume. *Interrupted* is already in the record format and the Sessions view. Alternative considered: *failed* with a cause. Rejected for those reasons.

### A shutdown flag on the service, read where the outcome is recorded

`shutdown()` sets `shuttingDown`. `closeLive` gains a `shutdown` reason, mapped to *interrupted* with a fixed exported reason. Its no-live branch, for an execution still starting or waiting to retry, records the same. `stopBot()` takes that reason from `shutdown()` only; `save`, `delete`, the bot stop and the engine paths keep `bot-stop`. A close already in progress (`live.stop`) keeps the outcome it was recording, so a user Stop stays *stopped*. Shutdown does not wait for a start in progress, because preparing a container can take minutes. The existing `cancelledStarts` checks, made after each asynchronous startup stage and in the startup error path, already end a cancelled start without handing over or recording failure. Cancellation is also checked after asynchronous error redaction, before scheduling a retry or recording a startup failure. Tests cover preparation that succeeds or rejects after shutdown and shutdown during temporary or permanent error redaction. The queue's `block()` takes a cancellation reason, so shutdown records `server restarted`, including for a disabled bot whose queue was paused.

Alternative considered: leave records *running* at shutdown and let the next start mark them. Rejected: the record would stay wrong while the server is down, and the record of when it ended would be lost.

### The reason marks a record as needing a notice

Reconciliation posts for sessions that are *interrupted* with the fixed reason, the same way it replays the background-stopped notice. The message key `server-stopped:<session>` makes the post happen once across reconciliations and restarts. Records interrupted before this reason existed have none, so they get no notice. Clearing the chat stops the bot's executions first, so an execution that is interrupted later always began after the last clear, and `endedAt` is a sound cutoff against `clearedAt`.

Retention keeps the newest 200 sessions and any started in the last 30 days. An older execution would lose its record before its notice, so a shutting-down server skips retention and startup posts notices before it retains. A failed post is retried while the record is kept; that limit is accepted.

One notice per execution matches the existing notice and needs no extra durable state. A bot runs few executions at once, so the count is small.

The notice is posted at the next start rather than during shutdown, because shutdown may be cut short.

### Who gets a notice

Executions that had been handed their task, and any started by a chat message, where the user is waiting for an answer. A trigger execution that had not started work runs again at its next firing, and ADR-0109 keeps Terminay quiet about trouble before hand-over. Remember executions and check-ins are background work.

### Boundaries

No authority changes. The notice is fixed text and a session ID, posted by the server into that bot's own log. It carries no agent output. Capability revocation and process-group cleanup run exactly as they do now, before the outcome is recorded.

## Risks / Trade-offs

- [A planned upgrade also posts notices] → Intended: the work was cut off all the same.
- [Notice arrives while the engine is unavailable] → Posting needs only local storage, so it does not wait for a confirmed cleanup.
- [A shutdown cut short leaves some records running] → Startup reconciliation records the same outcome and reason.

## Open Questions

None.
