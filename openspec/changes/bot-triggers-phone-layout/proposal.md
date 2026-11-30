## Why

On a phone a bot's Triggers page is hard to read and partly unusable (issue
#700). Row controls fall off the right edge of the list, so Sessions and Delete
cannot be reached; the status, last firing, switch and buttons are stranded in
columns that differ from row to row; reasons and conditions are cut off; and
the Coming up list is squeezed beside its heading. The list keeps its table
layout under rows that have become grids, so one long unbroken line sets the
width of every row.

## What Changes

- When the Triggers page is 520px wide or narrower, each trigger is a card:
  name and condition first; then status and the enable switch; then labelled
  Last fired, Last checked and Next lines; then Run now, Sessions and Delete in one
  row. Every card uses the same layout and nothing extends past the list.
- Names, conditions, reasons and problems wrap in cards. A reason is limited to
  three lines.
- Last checked and Next are shown in cards when they have a value.
- Card controls have touch-sized targets.
- The Coming up heading sits above its list, with times in one column and
  names truncated on one line.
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
