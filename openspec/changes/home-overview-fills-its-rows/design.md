## Context

`.home-overview__grid` is a CSS grid of `repeat(auto-fill, minmax(260px, 1fr))` columns with `grid-auto-flow: row`. Wide widgets span two columns and tall ones two rows. Home is about 1050px wide in a 1280px window, so the grid has three columns. Quick actions (wide) is followed by Needs you (wide), and Run history (wide) by Pull requests (wide), so each leaves one empty cell. The last row, Automations and Recordings, leaves one too.

The stored order is the visual order and the focus order (`workspace-dashboard`: Home overview grid order), so `grid-auto-flow: dense` is ruled out.

Quick actions' five buttons need about 752px and a two-column card holds about 655px, so Settings wraps alone.

## Goals / Non-Goals

**Goals:**

- No empty cell in the overview at any width, for any arrangement the user can make.
- Order, focus order and the stored layout unchanged.
- Quick actions on one line when they fit, and on lines of even width when they do not.

**Non-Goals:**

- Changing the default layout, the widget sizes on offer, or the 150px row height.
- Moving other grids (`CardGrid`, the dashboard) to the new part. Their cards are all one size, so they have no holes between cards, and `design-system` (One trailing edge at every width) says a short last row of cards does not stretch.
- The two columns of edge-to-edge bands a pane between 532px and 600px already shows.

## Decisions

- **Widgets grow; they do not move.** A new pure function, `placeTiles(sizes, columns)`, walks the cells as the browser's sparse row flow does, and gives a row's skipped cells to a neighbour as it leaves that row, before anything is placed below. Filling afterwards would not do: a tall tile widened over both its rows could land on a tile already placed on the second. A run of empty cells goes to the tile on its left when that tile starts on the same row: it gets wider, and a tall one does so over both its rows. Otherwise the run lies beside a tall tile from the row above, and the tiles directly above the run each grow down one row. Those tiles cover the run exactly, because only tall tiles reach into the row and the run stops at them, so no cell is left over and no tile overlaps another. A grown tile never passes a later one, so reading order holds. A tile can end up more than two rows tall or three columns wide. Alternatives: `dense` flow breaks the order; new default sizes fix one width and one layout only; a flex row cannot hold a tile two rows tall.
- **The last row fills too.** One rule, with no exception to explain. A lone last widget is as wide as the grid. Alternative: leave the last row short, rejected because Recordings would keep the same hole #1341 reports elsewhere.
- **The size the user chose is a minimum.** Small, Wide and Tall are still stored and shown as chosen. The grid can draw a widget larger to fill a row, in edit mode as well, so what is arranged is what is seen.
- **The column count is measured.** CSS cannot say "span what is left", so `TileGrid` observes its own width (rule 26: the pane, not the window), works out how many 260px columns fit, and sets that count and each tile's explicit place. The count is `floor((content width + gap) / (260 + gap))`, at least one, and the tracks are `minmax(0, 1fr)`, so a pane under 260px does not scroll sideways. It measures as the element mounts, so the first paint is already placed. Losing a column can also lose the page's scrollbar, whose room would bring the column back, so a column is added only with 20px to spare; the browser's own `auto-fill` settles this itself, and measuring has to as well. A hidden Home tab has no width; it is not measured and keeps its columns. Alternative: container queries for each column count, rejected because placement also depends on the tiles. Count is derived from width and never from the drawn tracks, which earlier placements could have widened.
- **`TileGrid` takes sizes and gives back places.** `children` is a function that receives one style per tile, so the caller's own element stays the grid item with its drag handlers, label and data attributes. No wrapper element is added, and Home's empty state stays a child that spans the grid.
- **Buttons balance with `text-wrap: balance`.** `TileActions` lays its buttons out as inline boxes on balanced lines: five on one line at 1004px, 3 and 2 at 655px, and three lines at 358px with two on the last, measured in Chromium. It evens out widths, not counts, so the contract is stated in widths. Browsers without it wrap greedily, which is only less even. The buttons are aligned to the top of their line and keep an 8px gap through margins that the row's own negative margin takes back, so the first still starts on the content edge. Alternative: equal-width grid columns, rejected because the labels differ in length and one column count cannot suit every width.

- **They live in the design system though only Home uses them now.** The issue asks for a shared layout fix and rule 23 has to name a part that follows it. 260px stays because it is what Home's widgets are drawn for.

No security or architectural boundary is crossed: this is renderer presentation.

## Risks / Trade-offs

- [A small widget can be drawn much wider than its size name, up to the whole row] → Only when the row would otherwise be empty there; its content already reflows because the same widgets can be set wide.
- [Crossing a column boundary while resizing re-renders the overview] → The state is the column count, so it changes only at a boundary.
- [The placement could differ from the browser's] → Every tile gets an explicit row and column, so the browser does not place anything itself. A unit test checks every arrangement of up to six tiles in one to five columns for holes, overlaps and order.
