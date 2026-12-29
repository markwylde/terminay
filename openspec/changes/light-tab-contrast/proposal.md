## Why

Project and terminal tabs can become difficult to read when Terminay switches to Light appearance. An inactive terminal's close icon also stays faint after the switch.

## What Changes

- Apply the selected appearance's tab foregrounds and fills together so a light strip immediately has readable labels and close controls.
- Use the strongest dark foreground for active and inactive tab labels and enabled close icons in Light appearance. The existing fill and label weight identify the selected tab.
- Keep the project hue recognisable in the joined strip and terminal chips.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `workspace-and-project-tabs` gains a light tab readability requirement covering visible, usable workspace tabs.

## Impact

The shared workspace renderer supplies the tab colors to Electron and browser clients. The regression exercises the device appearance setting and live tab strips in Docker.
