# ADR-0207: The run controller owns the schedule no-overlap rule

Status: accepted
Date: 2026-12-14
Supersedes: none

## Context

A scheduled automation must not start a run while its previous run is still in
progress; the occurrence is logged as skipped with `previousRunStillRunning`.
Two places decided this: `AutomationExecutor.fire()` from its live `running`
map, and `AutomationScheduler.runOccurrence` from an `inFlight` map of its own.
The scheduler's copy was cleared only by a run-log change event, which is
published only after the write commits. A failed write of a run's finish
stranded the map, so the automation was skipped as "previous run still running"
on every later occurrence until restart (issue #1061).

`composition.ts` builds the executor *unless* `options.automations.controller`
is supplied, in which case that supplied controller is the run controller in
place of the executor. So for such a server the supplied controller is the only
place the rule can live.

## Decision

The no-overlap rule belongs to the run controller, not the scheduler:

1. `AutomationRunController.start` refuses a schedule-triggered run while a run
   of the same automation is in progress, returning a finished `skipped` entry
   with reason `previousRunStillRunning`.
2. The scheduler holds no copy of run-in-progress state. It resolves the
   controller at fire time and delegates; it never decides overlap itself.
3. Any controller supplied through `options.automations.controller` must enforce
   the rule. The contract is documented on `AutomationRunController`.

## Consequences

- Run-in-progress truth is the controller's live state. The executor clears it
  before the run-log finish write commits, so a failed write cannot strand it,
  and no run-log event is needed to learn a run ended.
- The reason text for the skip is the controller's ("the previous run was still
  running"), which the run log's display contract already expects.
- An embedder that supplies its own controller must implement the rule; one that
  does not will silently allow overlapping scheduled runs. This is the price of
  allowing a controller to replace the executor, and is why the contract is
  explicit.
- The scheduler no longer subscribes to the run log.
