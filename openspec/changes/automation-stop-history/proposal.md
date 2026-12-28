## Why

When finished runs fill the history, a long-running automation can disappear from it. Stop then rejects its run ID while the command is still running. Issue #1718 reproduces this with 100 skips on a minutely schedule and a two-hour maximum duration.

## What Changes

- Keep in-progress entries visible and available to Stop when the run log fills.
- Evict the oldest finished entries first, so the log stays bounded and the live entry can record its outcome when the process exits.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `automations` retains in-progress runs in the bounded run log.

## Impact

This changes the server-core run log and adds coverage in the executor, run log, and MCP test suites. The existing protocol and MCP Stop operations continue to use the server-owned run entry.
