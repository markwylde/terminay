## Why

After Stop reports success, an automation can still press Enter and submit text
the user just canceled. A command can also start after Stop reports success
while its launch is being prepared.

## What Changes

- Stop prevents a pending command launch and any further Write text input,
  including a separate Enter. Text already delivered stays in the terminal.
- A Macro still being looked up is canceled before it starts.
- A run canceled while preparing a launch or writing text finishes as stopped.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `automations` gets a guarantee for successful Stop during pending execution.

## Impact

The server-core automation executor, terminal input queue and process-backed
regression tests implement and exercise the existing public Stop command.
