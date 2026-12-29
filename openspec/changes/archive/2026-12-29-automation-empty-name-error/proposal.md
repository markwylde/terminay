## Why

Creating an automation with an empty name can leave the user at the bottom of the form while the refusal appears above the viewport. The user needs to see which field needs attention and be able to correct it immediately. [Issue #1749 and mockups](https://git.i.wylde.net/markwylde/terminay/issues/1749)

## What Changes

- Show “Enter a name for this automation.” inline on Name when a save is attempted with an empty or whitespace-only name.
- Bring Name and its error into view together, focus Name, and associate the error with the input.
- Keep the rest of the draft so the user can supply a name and save it.

## Capabilities

### New Capabilities

### Modified Capabilities

- `automations` gains an explicit missing-name scenario under “The editor's Save always answers”.

## Impact

The automation editor, its form validation, and its desktop and narrow-layout E2E coverage.
