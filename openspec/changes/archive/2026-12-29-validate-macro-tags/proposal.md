## Why

A user can launch a macro that types text and presses Enter before failing on an unsupported tag in a later step. The terminal has already received the earlier input when the macro reports `invalid_macro`. Issue #1492 reproduces this mismatch with the macro contract.

## What Changes

- Validate the server-side template syntax of every type and wait step before the macro starts executing.
- Reject unsupported tags in any branch before sending text or keys to the PTY.
- Render each type step using the run's field values just before its write and render each wait duration when scheduling the wait.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `macros` requires syntax validation across the full run, including templates in waits and inactive branches, before the first step.

## Impact

Terminay Server's macro runner and data-only template parser change. A macro with an unsupported interpolation in an inactive branch now fails when launched. The regression uses a fake PTY.
