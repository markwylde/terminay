## Why

A workflow template save can appear successful while discarding the edit. Two clients can reuse a command ID, and the second client can receive the first client's saved result. A new connection from the same device can hit the same collision. Automation, macro, server settings, and shell profile writes have the same failure mode. A shell profile create can also collide with an existing profile whose ID was derived from that command ID.

## What Changes

- Evaluate each connection's mutations against the current revision, even when another connection used the same command ID.
- Replay the retained result when the same connection retries the same request. Reject reuse with different contents on that connection.
- Give separate shell profile creates separate persistent profile IDs.

## Capabilities

### Modified Capabilities

- `server-runtime-and-protocol`. Specify that independent connections can reuse a command ID for revisioned saves and that a stale save reports the current revision.

- `macros` and `server-owned-workspace-state`. Clarify the connection scope of protocol retries for macros and settings.
- `shell-profiles-and-terminal-launch`. Specify that the server assigns opaque IDs to independent creates and returns the original ID on a retained retry.

## Impact

The change covers the server-core protocol adapters for workflow templates, automation definitions, macros, settings, and shell profiles. Existing wire envelopes and persisted data formats support the change. Issue #1731 addresses workflow template loading independently.
