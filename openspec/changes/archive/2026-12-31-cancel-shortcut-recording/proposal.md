## Why

In Settings › This device › Shortcuts, pressing Record a second time on Desktop or in a browser leaves capture active. A person using touch has no visible way to cancel, and the listener continues to intercept key presses.

## What Changes

- Highlight the recording row and show a quiet Cancel button in place of Record.
- Show “Press a key combination, or Esc to cancel.” with a mouse and “Press keys on a connected keyboard.” with touch, as shown in #1754.
- Let Cancel or Escape end capture, preserve the binding, and return focus to Record. Keep valid replacement recording available.

## Capabilities

### New Capabilities

### Modified Capabilities

- `settings-shortcuts-and-desktop-integration` gains a cancellable shortcut recording state.

## Impact

The shared Shortcuts UI and its browser and Desktop E2E coverage change. The recording state belongs to the Settings renderer.
