## Why

When another device controls a terminal, the observer's control bar takes far more room than it earns. On a phone its sentence wraps to two lines next to a large outlined button, so the bar is about 60px tall. That costs three or four terminal lines on a screen that has few. It reads as a heavy grey slab rather than a quiet note about who is typing, and its text starts 12px in, off the 16px edge every other band beside a terminal uses.

## What Changes

- The control bar becomes one compact line: a device mark in the 20px icon slot on the 16px edge, a short sentence in small secondary text, and a quiet **Take control** button ending on the right edge.
- Its height follows the pointer, not its wording or the width: the button's own target (32px with a mouse, 44px with touch) plus its 1px rule, with no vertical padding of its own.
- Shorter, sentence-case wording that fits on one line at 320px: "Another device has control." (a holder exists) and "No device has control." (none does). The action reads **Take control** in both cases; its accessible name is "Take control of this terminal".
- Unchanged: the bar is an opaque layout row above the viewport that reserves its own height, never covers output, the cursor or the input surface, looks the same in desktop and browser renderers, and is shown only to a write-authorized observer.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `terminal-workspace`: the "Control bar and takeover presentation" requirement changes the bar's wording and states the no-holder case; a new "Compact control bar" requirement states its one-line geometry.

## Impact

- `src/components/TerminalPanel.tsx` (bar markup and wording) and `src/App.css` (`.terminal-presentation-control`).
- An E2E-only seam on the embedded server that lets a synthetic client take and release a terminal's lease, and E2E coverage for the bar's text, single line and height with touch and mouse.
- No change to the presentation lease, takeover protocol or preload API; the server changes only by the test-build seam.
