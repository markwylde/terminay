## Why

A terminal's text nearly touches the edge of its pane. At 1280px wide the first column starts 2px from the pane's left edge, and on a 390px phone the prompt almost meets the screen edge, so the first characters are hard to read and the terminal looks cramped against the sidebar or a neighbouring split. Design-system rule 48 says a terminal reaches every edge of its pane while its text sits 8px in (issue #1330). The cause is the terminal grid's container: `.terminal-panel-root` is inset `2px 2px 8px`, so only the bottom gets the 8px.

## What Changes

- The terminal grid sits 8px in from the top, left and right of its pane, and 8px from the bottom, and 8px below a note. The pane's background still reaches every edge, and the 8px gutter is part of the terminal, so a click or tap in it still reaches the terminal.
- The inset is the same at every width, on a phone and in each pane of a split.
- The terminal still fits its grid to the space left inside the inset, so resizing a window or a split still refits the terminal and never clips a column.
- An end-to-end test measures the `.xterm-screen` edges against the pane at 1280px and 390px wide, in a split, and under a note.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminal-workspace`: adds the requirement that a terminal's text sits 8px in from its pane's edges at every width and in every split pane.

## Impact

- `src/App.css`: the inset moves from the `.terminal-panel-root` margin to padding on the xterm element.
- `src/components/TerminalPanel.tsx`: drops the `terminal-panel--has-note` class, which no longer styles anything.
- `e2e/`: a new spec measuring the inset at desktop and phone widths and in a split.
- Each terminal loses a few pixels of grid on the top, left and right, which can cost one column or row at some sizes. No protocol, server or security boundary is affected.
