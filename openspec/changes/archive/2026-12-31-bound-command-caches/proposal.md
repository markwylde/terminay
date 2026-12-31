## Why

Repeated macro and settings edits can make a long-running server retain every earlier version of those features. A direct caller that supplies command IDs needs recent retry outcomes while the server's memory stays bounded.

## What Changes

- Bound remembered successes and conflicts by total bytes and entry count in each repository.
- Preserve the exact recorded outcome for retained IDs. Evaluate commands again against the current revision once their outcomes are outside the window.
- Keep protocol retries in the existing connection-scoped dispatcher.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-owned-workspace-state`: Specify bounded macro and settings repository retries, including oversized outcomes.

## Impact

The server-core macro and settings repositories share an in-memory retention policy. Shell profiles continue to use settings outcomes for direct retries. The storage format and protocol payloads are unchanged.
