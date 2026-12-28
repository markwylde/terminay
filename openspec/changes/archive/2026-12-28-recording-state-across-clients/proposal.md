## Why

A person who opens the same terminal from another device or reloads their workspace can type into an actively recorded session without seeing the recording indicator. The terminal menu also offers Start recording while capture is already running. This is reported in issue #1724.

## What Changes

- Show the active recording indicator and Stop recording action in every view of the recorded session.
- Restore the active indicator and action when a client joins or reloads during capture.
- Update every open view when capture stops, including when another view stops it.

## Capabilities

### New Capabilities

### Modified Capabilities

- `recording` requires terminal views to reflect the server's capture state for their exact session.

## Impact

The server recording service and workspace projection supply the state used by the shared terminal tab. The existing recording commands and terminal tab controls serve desktop and browser views.
