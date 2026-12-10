## Context

`DiffViewer` renders a virtualized list: an absolutely positioned wrapper per
visible row, placed at `index * 30px`. Each wrapper had `min-width:
max-content`, so it took its own text's width, and the side-by-side grid inside
it (`minmax(440px, 1fr)` twice) split that width between the sides. Rows were
never the same width as each other.

## Goals / Non-Goals

**Goals:**

- Every row spans the pane; side-by-side columns stay aligned.
- Long lines stay readable without sideways scrolling (rule 61).
- Rendering stays bounded to visible rows plus overscan.

**Non-Goals:**

- Changing the diff contract, the layout preference or highlighting.
- Word-aware wrapping. Code wraps at the column edge.

## Decisions

**Wrap, don't scroll.** Rule 61 asks for wrapping with a hanging indent. A
shared horizontal scroll would also fix the alignment, but it hides the end of
the line and, side by side, scrolls both sides together even when only one is
long.

**Estimate heights from the monospace cell, correct from the DOM.** A hidden
probe measures one cell of the diff font. With the pane width and the fixed
gutters, that gives how many cells fit in a code column. Code wraps with
`white-space: break-spaces; word-break: break-all`, so a line of N cells takes
`ceil(N / cells)` lines, which is exact for ASCII. Tabs count to their stop and
East Asian wide characters and emoji count as two. Where the browser still
draws a row taller (a tab after a wrap, an unusual glyph), a layout effect
records that height for the row and it is used from then on, until the width or
the diff changes. Heights only ever grow from the estimate, so the correction
cannot loop.

Measuring every row in the DOM up front was rejected: it defeats
virtualization on large diffs.

**One source for the geometry.** Line height, padding and gutter widths are
constants in `DiffViewer.tsx`; the line height, padding and header height are
passed to CSS as custom properties. The gutter widths are written in both
places with a comment tying them together.

## Risks / Trade-offs

- A glyph wider than its counted cells could make a row's estimate short until
  it renders. The DOM correction fixes it on first render; until then a
  far-off row's offset is a few pixels off, which only moves the scrollbar.
- Wrapped code can be copied with the wrap invisible: selection copies the
  original text, as `break-spaces` inserts no characters.
