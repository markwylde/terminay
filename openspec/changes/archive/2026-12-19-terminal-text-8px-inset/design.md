## Context

`TerminalPanel` renders `.terminal-panel` (the pane, which paints the terminal surface edge to edge as a flex column) and inside it, after any note or control bar and before any approval strip, `.terminal-panel-root`, the element xterm opens into. `.terminal-panel .xterm` is absolutely positioned at `inset: 0` of the root, so `.xterm-screen` starts exactly where the root starts. A `ResizeObserver` on the root calls `fitAndResize()`, and `FitAddon` sizes the grid from the root's box, less xterm's 14px scrollbar gutter on the right. The root's margin is `2px 2px 8px`, so the text sits 2px in from the top and left; `.terminal-panel--has-note` drops even that top margin so the grid sits flush under the terminal note. Rule 48 (`packages/design-system/rules/5-terminals-and-workspace.md`) asks for 8px.

## Goals / Non-Goals

**Goals:**

- Text starts 8px from the pane's left edge and 8px below the pane's top or the row above it (terminal note, control bar); the terminal's box ends 8px from the right and bottom, at desktop and phone widths and in split panes.
- Fit and resize keep working: the grid is fitted to the inset box.

**Non-Goals:**

- xterm views outside a terminal pane: the bot shell view (`BotShellView`) and the exited automation terminal (`ExitedAutomationTerminalView`) keep their own framing; bringing them under rule 48 is separate work.
- Changing font, cell size or content zoom. The inset is fixed chrome spacing in pixels.
- Changing the centred layout of a read-only observer's scaled grid; it now centres in the inset box instead of the 2px one.

## Decisions

- **Inset with 8px padding on `.terminal-panel .xterm`, take the root's `2px 2px 8px` margin away, and drop the `.terminal-panel--has-note` top-margin override and its class.** The pane still paints edge to edge, so the terminal stays edge to edge while its text is inset, as rule 48 asks. Because the gutter is the terminal element's own padding, a click, tap, drag or wheel in it lands on the terminal and on the root's pointer listeners, so a tap beside the prompt on a phone still focuses the terminal. `FitAddon` subtracts the element's padding from the root's box, and so does `terminalFitOverhead`, which the workflow-panel geometry uses, so the fit needs no change. The note override only existed to remove the old 2px top margin; with the margin gone, the grid sits 8px below the note just as it does below the pane top or the control bar. Alternative considered: an 8px margin on `.terminal-panel-root`. Rejected in code review: the gutter would sit outside the root and the xterm element, so taps and clicks there would miss the terminal, and two split panes would have a 16px dead strip between them.
- **The scrollbar is not part of the contract.** xterm lays its scrollbar out inside its own element; the requirement covers the text grid and the content box only.
- **Measure the right and bottom on the terminal's content box, not on the text grid.** The grid is a whole number of cells and xterm reserves a 14px scrollbar gutter, so `.xterm-screen` ends well inside the content box whatever the inset is; asserting on it would pass even with no inset. The test asserts the `.xterm` content box (its box less its padding) ends exactly 8px from the pane, the `.xterm-screen` starts exactly 8px in from the left and top, and the outermost pixel at each edge of the pane belongs to the terminal.
- **Raw `8px` in `src/App.css`.** The design system has no spacing token (`packages/design-system/src/styles.css`), and the rule names the number; `npm run check:ui` does not count spacing. Raw pixel spacing is the existing convention in that file.
- **Verify with a Docker E2E test** that reads the `.terminal-panel`, `.xterm` and `.xterm-screen` boxes at 1280px and 390px, in a three-pane split made through the MCP `split_terminal` operation (the same path other split tests use), and under a note set through `update_terminal`. It also reads the pane's border, radii and shadow, checks the grid refits to fewer columns at 390px, and clicks the gutter to check the terminal takes focus.

No security or architectural boundary is crossed: the change is renderer CSS inside a terminal pane.

## Risks / Trade-offs

- [A terminal loses 12px of width and 8px of height, which can cost a column or row] → It is the trade rule 48 makes deliberately; fit recomputes the grid so nothing is clipped.
- [The workflow panel's geometry reads `root.clientWidth` plus `terminalFitOverhead`] → The overhead already includes the element's padding, so the column count beside the rail stays right; the workflow-panel and approval E2E specs run locally and in CI.
- [Existing E2E tests that assume a column count at a given window size could shift] → Run the full sharded E2E suite in CI and fix any test that relied on the 2px inset.
