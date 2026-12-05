## Why

On a bot's Profile page the "Remember rules" switch looks cut off at the bottom and the Save button's bottom corners are tighter than its top ones (issue #885). Any control that is the first or last thing inside a part on a rounded settings card's top or bottom edge loses its own shape: a switch, button, choice box or field takes the card's 10px corners on one side and keeps its own on the other.

The cause is the rule added for #808, which gives a card's edge part the card's corners so its focus ring follows them. It reaches two levels further down by position alone, so it also rounds the controls nested inside that part.

## What Changes

- A part on a rounded card's top or bottom edge still takes the card's corners, so its focus ring follows them (the #808 behaviour is kept).
- Everything inside such a part keeps its own corners on every side: switches, buttons, choice boxes, inputs, row marks and code no longer get mismatched corners in any card on any screen (the Delete button on the bot Profile page and code on the Automations, trigger and Environment pages are bent the same way today).
- The design system's kitchen sink gets a card that ends in a switch row and a card that holds only actions, and an end-to-end check measures every control in every kitchen-sink card. The bot Profile page gets the same check on the real screen.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `design-system`: adds "A rounded card's corners belong to its edge parts": which parts take a rounded card's corners, and that what is inside a part keeps its own.

## Impact

- `packages/design-system/src/styles.css`: the card-corner rule.
- `packages/design-system/kitchen-sink/`: new card examples.
- `packages/design-system/rules/1-layout.md`: rule 16 names which parts take a card's corners.
- `e2e/design-system.spec.ts`, `e2e/bots.spec.ts`: corner checks.
- Every screen built on `Form card` (settings, bot Profile, launch pages) is affected visually; no API or behaviour changes.
