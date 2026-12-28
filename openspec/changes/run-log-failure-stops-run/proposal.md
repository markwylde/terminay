## Why

A Run command automation that hits a full disk is logged as failed while its
command keeps running: it has no time limit, Stop does nothing, and the next
schedule starts a second copy beside it (#1470).

The run log is written after the terminal starts and before the maximum-duration
timer is set. When that write throws, the run is completed as failed and its
terminal session is never killed.

## What Changes

- A run whose start fails after its terminal was created has that terminal
  closed, and stays in progress until the process exits, then ends as failed.
- The maximum-duration timer is set before the run log write, so a slow write
  cannot leave the command without a limit.
- This covers both run-terminal actions, run command and prompt agent.
- The failed run's terminal is kept or closed by the automation's "keep terminal
  after run" setting.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `automations`: Run command action states that a failed start leaves no
  command running, and that the limit holds while the log is being written.

## Impact

`packages/server-core/src/automationService/executor.ts` and its tests. No
protocol, storage, or UI change.
