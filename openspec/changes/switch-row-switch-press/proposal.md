## Why

In a settings row that ends in a switch, such as **Track activity** in the Edit terminal tab dialog, pressing the switch itself does nothing: only the row's words change it (issue #1005). The switch is the part people aim at, so the control looks broken.

The cause is in the shared `SwitchRow`: the row's button stretches an invisible press area over the whole row, but the switch drawn at the end of the row is positioned and painted above that area, so it takes the press and nothing handles it.

## What Changes

- Pressing the switch drawn at the end of a switch row changes the setting, exactly once, like pressing anywhere else on the row.
- Pressing the row's words or its detail text still changes it exactly once; a row that cannot be used still does not change.
- The pointer over a switch row that cannot be used is the plain arrow, on its switch as on its words.
- The standalone switch at the end of a row that opens a page keeps working as it does.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `design-system`: adds the requirement that a switch row changes from a press anywhere on it, its drawn switch included.

## Impact

- `packages/design-system/src/styles.css`: the `.tds-switch` drawing lets presses through; a switch row that cannot be used shows the default pointer.
- Every `SwitchRow` in the app (Edit tab dialogs, Settings, bots, automations, workflows) and the standalone `Switch`, which already worked, through the shared stylesheet.
- Kitchen sink: the unavailable `Sync` row in the Fields entry keeps real state, so a test can see it does not change.
- Tests: `e2e/design-system.spec.ts` (kitchen sink) and `e2e/terminal.spec.ts` (the Edit terminal tab dialog from the issue).
