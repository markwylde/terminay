## Why

Saving a trigger can switch it back on after it was switched off in the list, or overwrite a prompt the bot rewrote (issue #1529): reopening the sheet shows the form as first loaded, even when nothing was edited. The cause is that closing the sheet only hides it, and Save sends every field.

## What Changes

- A closed sheet keeps its form only when the form has unsaved edits.
- A sheet without unsaved edits is rebuilt from the current trigger when it is opened again.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-triggers`: adds what reopening a closed trigger sheet shows.

## Impact

`src/workspace/bots/BotTriggersPanel.tsx`, `src/workspace/bots/BotTriggerEditor.tsx`, and the bots UI tests and harness. No protocol, server or visual change.
