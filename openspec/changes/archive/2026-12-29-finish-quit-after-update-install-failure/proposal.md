## Why

Restart to update can leave Terminay open after its local server has shut down. On macOS the action can appear while Squirrel is still preparing a download that it may reject.

## What Changes

- Finish quitting normally when the installer fails or misses the final quit deadline.
- Wait for native macOS preparation to succeed before offering Restart to update or restarting for Install latest.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `settings-shortcuts-and-desktop-integration` defines when an update is ready on macOS and how Desktop quits when an installation fails.

## Impact

The Electron update coordinator and main process change, with regression coverage in the updater and graceful shutdown test suites. Issue #1483.
