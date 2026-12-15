## Why

`AutomationScheduler` keeps its own `inFlight` map to tell whether a scheduled
automation's previous run is still going. That map is cleared only by a run-log
`'run'` change event, and the run log announces a change only after its write
commits. When the write that finishes a scheduled run fails — a full disk, for
example — the commit throws, no observer runs, and the map keeps naming the
finished run. Every later occurrence is then logged as skipped because "the
previous run was still running", and the automation never runs again until the
server restarts (issue #1061).

## What Changes

- The scheduler no longer keeps its own `inFlight` map, and no longer subscribes
  to the run log to clear it. Whether the same automation's previous run is
  still in progress is the run controller's decision, which the executor makes
  from its live run state. That state is cleared before the finishing write
  commits and so cannot be stranded by a failed write.
- The run controller (the executor) is recorded as the owner of the
  no-overlap rule: any controller supplied through
  `options.automations.controller` must enforce it. A new ADR states this.
- The scheduler's own `previousRunStillRunning` record is dropped; the executor
  already logs that skip. The logged reason becomes the executor's "the
  previous run was still running", matching the run log's display contract.
- A regression test records a scheduled run whose finishing write fails and
  asserts the next occurrence still runs. It fails on the unchanged code first.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `automations`: the `Schedule trigger` requirement is corrected from "previous
  *scheduled* run" to "previous run" (the rule counts any run in progress) and
  gains a scenario: a failed write of a finished run's outcome does not cause a
  later occurrence to be skipped.

## Impact

- `packages/server-core/src/automationService/scheduler.ts` — drop `inFlight`,
  `observeRun`, the run-log subscription, and the scheduler's own
  `previousRunStillRunning` record.
- `packages/server-core/src/automationService/types.ts` and
  `packages/server-core/src/automationService/executor.ts` — document that
  `AutomationRunController.start` refuses a schedule-triggered run while a run
  of the same automation is in progress.
- `openspec/adr/0207-the-run-controller-owns-the-schedule-no-overlap-rule.md` —
  new durable decision.
- `packages/server-core/test/automation-scheduler.test.mjs` — new regression
  test, tagged `// @covers automations: Schedule trigger`; the old scheduler
  overlap test is removed because the rule no longer lives there.
- `packages/server-core/test/automation-executor.test.mjs` — a dedicated
  scheduled-overlap test and a test that a run ends before its failing finishing
  write, so the next scheduled run starts, both tagged
  `// @covers automations: Schedule trigger`.
- No protocol, persistence, or permission change. The only user-visible change
  is the skip reason text, which now matches the run log's display contract.
