## Why

The Command Bar's empty search prompt and help are hard to read. On touch devices, shortcut keycaps and keyboard guidance take up space while command descriptions are clipped.

## What Changes

- Use the theme's secondary text colour for the search prompt and supporting labels. The prompt reaches at least 4.5:1 contrast in light and dark appearance.
- Show a **Close** button with a 44 px touch target when the primary pointer is coarse. Hide the keyboard-only hints and let result descriptions wrap.
- Keep the desktop Esc keycap and keyboard hints. Arrow keys, Enter and Escape remain available with a hardware keyboard.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `settings-shortcuts-and-desktop-integration` covers the Command Bar's contrast and pointer-specific presentation.

## Impact

This is a change to the shared workspace renderer. The desktop and mobile mockups in #1753 are the visual reference. The existing dialog fills the available space on a phone, with its existing insets. The Docker browser test covers Home in both themes and captures desktop and mobile screenshots.
