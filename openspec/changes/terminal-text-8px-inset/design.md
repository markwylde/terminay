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

- **Set `.terminal-panel-root` margin to 8px on every side, and drop the `.terminal-panel--has-note` top-margin override.** The pane still paints edge to edge, so the terminal stays edge to edge while its text is inset, as rule 48 asks. The note override only existed to remove the old 2px top margin; with it gone, the grid sits 8px below the note just as it does below the pane top or the control bar. Alternative considered: padding on `.xterm`. Rejected because the root's box is what the resize observer, the workflow-panel geometry (`root.clientWidth`) and the approval strip measure; one margin on the root keeps a single source of the inset and needs no fit change.
- **The scrollbar moves 8px in with the grid.** xterm's scrollbar lives inside `.xterm`, so it now sits 8px from the pane's right edge rather than 2px. That keeps the 8px gutter consistent on all four sides; the cost is 6px more than before on the right, which on a 390px phone is at most one column.
- **Measure the right and bottom on the terminal's box, not on the text grid.** The grid is a whole number of cells and xterm reserves a 14px scrollbar gutter, so `.xterm-screen` ends well inside the root whatever the margin is; asserting on it would pass even with no right margin. The test asserts the `.xterm` box ends exactly 8px from the pane, and the `.xterm-screen` starts exactly 8px in from the left and top.
- **Raw `8px` in `src/App.css`.** The design system has no spacing token (`packages/design-system/src/styles.css`), and the rule names the number; `npm run check:ui` does not count spacing. Raw pixel spacing is the existing convention in that file.
- **Verify with a Docker E2E test** that reads the `.terminal-panel`, `.xterm` and `.xterm-screen` boxes at 1280px and 390px and in a three-pane split made through the MCP `split_terminal` operation, the same path other split tests use. It also reads the pane's border, radius and shadow and checks the grid refits to fewer columns at 390px.

No security or architectural boundary is crossed: the change is renderer CSS inside a terminal pane.

## Risks / Trade-offs

- [A terminal loses 12px of width and 6px of height, which can cost a column or row] → It is the trade rule 48 makes deliberately; fit recomputes the grid so nothing is clipped.
- [The workflow panel and approval strip measure `root.clientWidth`; it shrinks by 12px] → Their geometry is derived from that measurement, so they follow it; the workflow-panel and approval E2E specs run in CI.
- [Existing E2E tests that assume a column count at a given window size could shift] → Run the full sharded E2E suite in CI and fix any test that relied on the 2px inset.
