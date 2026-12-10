## Why

In Diff mode a long line breaks the layout. In side by side, the row holding
the line grows wider than the pane and pushes its right column past every other
row's, so the two columns no longer line up. In both layouts, scrolling
sideways shows the other rows ending at the pane's original width, so their
backgrounds stop short.

Each virtual row sized itself to its own text (`min-width: max-content`), and
the grid inside it split that width between the two sides. A row with a long
line was simply wider than its neighbours. Unified rows were also 28px tall in
a 30px slot, leaving a gap between added or removed lines.

The design rules already say how diffs should behave (rule 61): signs as well
as colour, and long lines wrap with a hanging indent.

## What Changes

- Every Diff row is the width of the pane, and the two sides of a side-by-side
  row are always equal width. Diff never scrolls sideways.
- A long line wraps inside its code column, under its line number and sign. A
  side-by-side row is as tall as its taller side.
- Virtualization keeps its bounded rendering with rows of different heights: it
  estimates each row's wrapped height from the measured monospace cell width,
  and grows a row the browser draws taller than estimated.
- Diff styles use design tokens for its colours, font and sizes, and lose
  three conflicting rule sets and a dead narrow-width override.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `file-viewer`: Diff mode rows span the pane and long lines wrap in their
  column instead of widening their row.

## Impact

- `src/components/file-viewer/modes/DiffViewer.tsx`: variable-height
  virtualization, cell-width measurement.
- `src/components/file-viewer/modes/diffRows.ts`: line width, wrap count, row
  offsets and the range lookup over them.
- `src/components/file-viewer/fileViewer.css`: one set of Diff rules.
- Tests: `scripts/file-viewer-diff.test.mjs` and a new case in
  `e2e/file-viewer-modes.spec.ts`.
