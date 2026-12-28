## Why

Saving a trigger can switch it back on after it was switched off in the list, or overwrite a prompt the bot rewrote (issue #1529): reopening the sheet shows the form as first loaded, even when nothing was edited. The cause is that closing the sheet only hides it, and Save sends every field.

## What Changes

- A trigger sheet whose form has no unsaved edits follows the current trigger, so reopening it shows the trigger as it is.
- A sheet with unsaved edits keeps them.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-triggers`: adds what a reopened trigger sheet shows.

## Impact

`src/workspace/bots/BotTriggerEditor.tsx`, and the bots UI tests and harness. No protocol, server or visual change.
