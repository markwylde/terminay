## Why

Pressing Run now just before a scheduled minute can execute a command twice, including commands that publish or send messages. The executor admits the scheduled copy while the manual start is waiting for its first history write (issue #1717).

## What Changes

- Treat an admitted start as in progress for its automation while its initial history commit is pending.
- Skip a scheduled occurrence during that interval with `previousRunStillRunning`, even when the pending start came from Run now.
- Release the pending start on failure so a later scheduled occurrence can run.
- Add deterministic process-backed regression coverage and retain the existing server-wide concurrency bound.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `automations`: clarify the Schedule trigger no-overlap interval and recovery after an initial history write fails.

## Impact

The server-owned `AutomationExecutor` admission bookkeeping and its tests change. The scheduler continues delegating overlap decisions to the run controller under ADR-0207. No protocol, persistence schema, dependencies, or visual changes are required.
