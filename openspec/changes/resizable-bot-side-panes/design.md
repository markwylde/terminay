## Context

`useBotsRailWidth` measures a row, bounds a chosen width, and drives
`PaneEdgeSeparator`. The thread panel, `.bots-slist` (Sessions, Memories) and
`.bots-files__preview` still have fixed CSS widths. The thread panel covers the
chat when the bot tab is 860 pixels wide or less (container query). The other
two change at a window width of 860 pixels or less: the list becomes 44% wide,
the preview is hidden.

Boundary: none crossed. Widths are device presentation state in `localStorage`
(ADR-0040 and `shared-sidebar-widths`), never sent to a server.

## Goals / Non-Goals

**Goals:** every side pane in a bot tab that is a fixed-width column is
resizable, with one model, one hook and one separator.

**Non-Goals:** form-page side cards (Profile, Environment), which are grid
columns of the page rather than sidebars; collapsing; double-click reset; phone
layouts; changing the context rail's width or bounds.

## Decisions

1. **One model, `botPaneWidth.ts`.** A limits record per pane (min, max, beside,
   and the gap between the columns) with pure bounds, drawn and resizable
   functions. The rail's functions become its instance, keeping its values.

   | Pane | Default | Min | Max |
   | --- | --- | --- | --- |
   | Rail (existing) | 300 | 240 | 560 |
   | Thread panel | 400 | 300 | 720 |
   | Sessions/Memories list | 340 | 240 | 560 |
   | Files preview | 360 | 260 | 720 |

   Every pane keeps 420 pixels beside it. Files has a 12-pixel gap, so its room
   is the row less 432.
2. **Two hooks.** `useBotPaneRow()` measures a row and its window once;
   `useBotPaneWidth(pane, row)` gives one pane's drawn width, bounds, whether it
   is resizable, preview and commit. Chat's row hosts both the rail and the
   thread panel, so neither pane's remembered width touches the other's.
3. **Separate columns per pane**, not one shared width: a thread needs reading
   room, a list does not. Alternative: share `botsRail` with the thread.
   Rejected: opening a thread would resize a rail the user sized for a
   thumbnail, and the panel's present default would shrink to 300.
4. **When the separator is offered.** The thread panel: while its row is wider
   than 860 pixels, whatever the window width. The Chat row fills the bot tab,
   so this is the container query's width, measured with its fraction. The
   separator is unmounted, not hidden, so a live drag is cancelled, and a
   focused one hands focus to the thread panel. The list and the preview: while the window is wider than 860
   pixels and the row leaves more than one possible width.
   In a row too narrow for both minimums the pane takes its minimum.
5. **The thread separator is the panel's last child**, positioned on its left
   edge. Escape on it then reaches the panel's handler, and Tab from the opened
   panel still reaches its header first. Alternative: a sibling before the
   panel, as the rail does. Rejected: Escape would not close the thread.
6. **`PaneEdgeSeparator` takes `paneSide?: 'left' | 'right'`**, default right.
   On the left, dragging right widens and Arrow Right widens. Existing users
   pass nothing and behave the same.
7. **Widths reach CSS as custom properties** on the row; the overlay, hidden and
   44% rules still override them.

## Risks / Trade-offs

- [Refactoring the rail's hook regresses it] → its unit tests and E2E test keep
  their expectations.
- [The overlay would keep a separator if JS and CSS disagree] → both use
  860 pixels of bot tab; E2E checks either side of it.
- [A list in a 700-pixel row draws at 280, not 340] → it returns to the chosen
  width when there is room, and the detail gains it.

## Migration Plan

None. A device with nothing stored draws today's widths where there is room.

## Open Questions

None.
