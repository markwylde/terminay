## Why

On a phone a bot's Triggers page is hard to read and partly unusable (issue
#700). Row controls fall off the right edge of the list, so Sessions and Delete
cannot be reached; the status, last firing, switch and buttons are stranded in
columns that differ from row to row; reasons and conditions are cut off; and
the Coming up list is squeezed beside its heading. The list keeps its table
layout under rows that have become grids, so one long unbroken line sets the
width of every row.

## What Changes

- When the Triggers page is 520px wide or narrower, each trigger is a closed
  card: name, one summary line with the next firing, the enable switch, and a
  control that opens its details. A short mark appears only when the trigger
  needs attention.
- Opening a card shows status, problems, times, Run now, Sessions and Delete.
  One card is open at a time.
- The introduction is omitted there, New trigger sits beside the heading, and
  Coming up shows its next firing with Show all.
- Nothing is clipped, and card controls have touch-sized targets.
- Wider Triggers pages keep the table.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-triggers`: adds the narrow Triggers page, card and Coming up layouts, and lets
  the trigger list be cards.

## Impact

- `src/workspace/bots/BotTriggersPanel.tsx`, `src/workspace/bots/botPanels.css`.
- Tests: `scripts/bots-ui.test.mjs`, `e2e/bots.spec.ts`.
- No protocol, server or stored data changes.
