## Context

`BotAgentRuntimeHost` (extension-api) runs inside the extension child and wraps
each registered bot agent's `models`, `status` and `launch` in a deadline
(120 s), validation and an abort signal. On any failure it set
`entry.unavailable = true`. After that every method returned unavailable
without calling the runtime, until the extension was reactivated. The bot
service checks `status` before every execution and fails it with
`BotBlockedError('agent', …)` when the agent is unavailable.

The built-in agents' runtimes describe a native CLI and do no work: `status`
returns ready. A failure can only come from the extension child being too busy
to answer within the deadline, or a transient IPC problem. Neither lasts, but
the latch made it permanent.

## Goals / Non-Goals

- Goal: one failure never disables an agent for the rest of an activation.
- Goal: after a failure, nothing launches until the runtime has answered again.
- Non-goal: changing the deadline, or retrying inside one execution.
- Non-goal: crashed-extension backoff, which the extension manager already
  handles.

## Decisions

1. **A failure fences; `status` probes.** Any failed call marks the agent
   fenced and drops the cached models. While fenced, `models` and `launch`
   return unavailable without calling the runtime. `status` always calls the
   runtime. A valid answer, ready or not signed in, lifts the fence.
   - Alternative: retry after a fixed delay. Rejected: it decides by elapsed
     time instead of by whether the runtime answers, and it still refuses
     executions that could have run.
   - Alternative: drop the fence entirely. Rejected: a runtime that just
     returned an invalid launch should not be launched again before anything
     shows it has recovered.
2. **A stale failure does not fence.** A call that fails after a later
   `status` answered, such as an abandoned call whose abort arrives late, does
   not fence the agent again. Only answers are cached in `models`: a failed
   models call is asked again next time.
3. **Status is the probe because the bot service already calls it first.**
   Every execution runs the agent check before launching, so recovery needs no
   new trigger. The bot settings view calls `status` as well.
4. **The message says what happened.** The agent check is reached only when the
   runtime did not answer (not signed in is an answer and passes). The reason
   now says so and says the next run asks again.

## Risks / Trade-offs

- A runtime that keeps hanging now costs each execution up to the deadline
  before failing, where the latch failed at once. Acceptable: an execution
  already waits for container preparation, and a permanent outage is worse.
