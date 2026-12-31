## Why

A temporary storage error can leave a running terminal unable to record even after its recording folder is writable again. The server returns the previous failure on every attempt, and the terminal tab disables **Start recording**.

## What Changes

- Keep the recording failure visible while the terminal is idle after a failed attempt.
- Let an explicit **Start recording** open a new recording for the same running terminal once storage is available.
- Keep capture stopped until the user starts it again.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `recording` gains explicit recovery after a recording failure and an enabled terminal tab action.

## Impact

The server-core recording lifecycle and the terminal tab context menu change. The existing recording commands, events, and cast format carry the recovery.
