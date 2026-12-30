## Why

A rejected automation start can leave a running history entry that users cannot stop or remove. The next successful write can save that entry even though the command never launched.

## What Changes

- Remove the provisional entry from run history if its initial write rejects.
- Preserve existing history and ensure the next successful write contains only recorded runs.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `automations` covers rejected initial run-log writes under the Run log requirement.

## Impact

Server-core run-log insertion and the automation executor regression test.
