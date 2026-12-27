## Why

A user who opens a trigger that needs them, rewrites it and presses Resume in
the sheet loses everything they typed: the sheet closes without asking (issue
#1530). The editor passes its saved handler, on which the panel unmounts it, as the
Resume handler.

## What Changes

- Resume in the trigger editor reads the triggers again at once and leaves the sheet open
  with the unsaved draft. It saves nothing.
- No layout or styling change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-triggers`: Resume in the editor sheet keeps the sheet and its draft.

## Impact

- `src/workspace/bots/BotTriggerEditor.tsx`, `src/workspace/bots/BotTriggersPanel.tsx`.
- Tests: `scripts/bots-ui.test.mjs`, `scripts/bots-ui-harness.tsx`.
- No protocol, server or stored data changes.
