## Context

`AutomationScheduler` adapts the shared `ScheduleEngine` to automations. To stop
one automation's scheduled runs overlapping, it keeps `inFlight`, a map from
automation id to the run currently admitted. It is set synchronously before
`controller.start` is awaited and cleared in `observeRun` when a run-log
`'run'` change announces a run that is no longer `running`.

`AutomationRunLog.mutate` changes its in-memory state first and then commits; it
notifies listeners only after the commit resolves. So a failing finish commit
throws before any listener runs, and `inFlight` keeps naming a run that has
already ended. The executor's own `running` map does not have this problem: in
`complete()` it deletes the run from `running` before awaiting the run-log write.
`AutomationExecutor.fire()` already refuses to start a schedule-triggered run
while `isRunning(automation.id)` and logs `previousRunStillRunning`, so the
scheduler's map is a second, staler copy of state the executor owns.

`composition.ts` uses `options.automations.controller` as the run controller in
place of the executor when an embedder supplies one, so a controller is the only
place the no-overlap rule can live for such a server.

Boundary crossed: none. The change stays inside the server-owned automation
scheduler and the executor's existing no-overlap rule; no protocol, persistence,
permission, or Electron-privilege boundary is touched. It does fix in place the
contract an embedder-supplied controller is expected to honor, which is the
durable decision recorded in ADR-0207.

## Goals / Non-Goals

**Goals:**
- A scheduled occurrence runs after the previous run has ended, even when the
  write that recorded that run's outcome failed.
- The no-overlap rule and its `previousRunStillRunning` skip are unchanged, and
  now have a single owner (the run controller).

**Non-Goals:**
- Changing the executor's no-overlap check, its concurrency bound, or its run
  log.
- Making a failed run-log write not fail, or retrying it. A failed finish write
  means subscribers never hear the finish, so a client can still show that run
  as working until the next write; repairing that is its own change.

## Decisions

**Delete the scheduler's `inFlight` map and rely on the run controller's live
run state.** `runOccurrence` resolves the controller and calls `start`; the
executor's `fire()` already refuses and logs `previousRunStillRunning` when the
automation's previous run is in progress. This removes the second copy of the
truth instead of patching how it is cleared.

**The run controller owns the rule.** Because a supplied controller replaces the
executor, `AutomationRunController.start` is documented to refuse a
schedule-triggered run of an automation already running, and a new ADR
(ADR-0207) fixes that as the durable boundary. Alternative considered: keep the
scheduler's map and treat it as stale when `runLog.get(inFlightRunId).status`
is not `running` (the scheduler already reads that after `start` resolves).
Rejected because it keeps a second copy of the truth and needs its own
staleness rule; the executor's live state is already authoritative. It would
also have been wrong to read a record whose write just failed as if it were
current.

**Drop the run-log subscription with the map.** The scheduler subscribed to the
run log only to clear `inFlight`; with no map there is nothing to observe. The
executor remains the single writer whose live state the rule reads.

**No synchronous reservation is lost for schedules.** The engine's `fire()`
awaits `source.onDue` and runs one firing at a time, and the executor records a
run as in progress before `start` resolves. Two occurrences of one automation
are therefore never in flight together, so the scheduler does not need its own
synchronous reservation. The executor's burst reservation (`reservedSlots`)
continues to bound runs across automations.

## Risks / Trade-offs

- [A controller injected through `options.automations.controller` does not
  enforce no-overlap] → it is now a documented contract on
  `AutomationRunController` and an accepted ADR; the executor, the only built-in
  controller, enforces it, and a dedicated executor test asserts it.
- [The scheduler no longer logs `previousRunStillRunning` itself] → the executor
  logs the same reason, and the reason text now matches the run log's display
  contract ("the previous run was still running").
- [A failed finish write leaves a run recorded as finished in memory but stale
  on disk, and no subscriber hears the finish, so a client can show the run as
  working until the next write] → out of scope for this change; the executor's
  live state is still the authority for whether a run is in progress. Call for a
  follow-up issue on announcing or repairing a failed finish write.

## Open Questions

None.
