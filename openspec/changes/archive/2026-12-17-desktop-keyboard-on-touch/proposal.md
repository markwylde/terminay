## Why

On a phone or tablet a user can take control of the server desktop and tap in it, but cannot type (issue #1248). The viewer draws the desktop on a canvas, and a touch device raises its keyboard only for an editable element, so there is nothing to tap that brings the keyboard up.

## What Changes

- On a device whose primary pointer is touch, the desktop tab's bar gains a **Keyboard** button (icon and word, 44px) while this window controls the desktop. It sits at the end of the bar, before the clipboard state and More.
- Tapping it raises the device's keyboard, and the button shows pressed. Tapping it again lowers it. Dismissing the keyboard any other way does the same.
- Text, corrections the keyboard makes, Backspace, Enter, Tab, Escape and the arrow keys go to the desktop.
- Tapping the desktop keeps the keyboard up.
- Giving up control, losing it, or disconnecting lowers the keyboard, as does leaving the tab.
- With a mouse as the primary pointer nothing changes.

Not included: on-screen Ctrl, Alt, Super or function keys, the bot desktop, and any change to how the desktop is sized.

This is a new control. Typing with a hardware keyboard already works and is not changed.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-desktop`: adds requirements for a Keyboard button on touch devices and for typing with it. The capability's spec is introduced by the unarchived change `add-server-desktop`, so that change archives first and this one after it.

## Impact

- `packages/remote-desktop/src/ui/`: the viewer owns a hidden text field for the device's keyboard, and a module that turns edits of that field into key presses.
- `src/workspace/serverDesktop/`: the hub carries the keyboard's state, and the bar draws the button.
- Tests: unit tests beside both, and a browser E2E against a stand-in desktop.
- No protocol, server, authority or dependency change. The server already accepts key messages from a controlling stream and discards them from a view-only one.
