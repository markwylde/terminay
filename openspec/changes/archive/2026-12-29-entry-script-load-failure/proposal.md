## Why

When the browser cannot fetch Terminay's entry script, the logo and loading dots stay on screen. The user has no explanation or way to retry from the page. [Issue #1751](https://git.i.wylde.net/markwylde/terminay/issues/1751) includes the desktop and mobile designs.

## What Changes

- Show “Terminay couldn’t load”, connection guidance, and a keyboard-accessible **Reload** button in place of the dots when the entry script fails to load.
- After ten seconds of waiting for the entry script, show what the page is waiting for. Continue loading so a slow request can still start the workspace normally.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `connections-and-client-hosts` gains entry loading progress and recovery in the shared workspace document.

## Impact

The initial server workspace document provides the recovery view independently of the workspace entry module. The production Chromium regression blocks only that module, then verifies recovery and successful reload.
