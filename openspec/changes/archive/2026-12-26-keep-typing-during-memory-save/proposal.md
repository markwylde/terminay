## Why

Words typed into a bot memory while it is saving vanish when the save answers,
without a message (#1480). The field stays editable during the save, and the
editor then replaces its text with what was sent.

## What Changes

- A save's answer records what was saved. It does not replace text typed since
  Save was pressed, which stays in the field and shows as unsaved.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminay-bots`: saving an existing memory or the index keeps what the user
  types while it saves.

## Impact

- `src/workspace/bots/BotMemoriesPanel.tsx` (`MemoryEditor` save).
- `scripts/bots-ui-harness.tsx` and one test in `scripts/bots-ui.test.mjs`.
