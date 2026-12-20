## Context

The check run on unchanged `main` (`eb859a9d0`) finds 270 places: caps, resets of caps, and breakpoints written with `max-width`. Some caps are visible stops (640, 688, 960, 984px). Many are `max-width: 100%`, there to make text cut or a picture shrink inside its parent.

## Goals / Non-Goals

**Goals:** nothing in Terminay stops short of its pane; the ban is one sentence an agent cannot read an exception into; a cap cannot be merged.

**Non-Goals:** heights; the protocol's limits on a remote screen or a native drag image, which are not layout; pages written by a user or a bot and shown in a sandbox.

## Decisions

1. **The ban is a property, not a judgement.** The check fails on every `max-width`, `100%` and `none` included. A check that allowed "harmless" values would need someone to judge each one, which is how the caps came back. Rejected: a falling count like `check:ui`, which would keep today's caps.
2. **Breakpoints become ranges.** `(max-width: 599px)` is a condition, not a cap, but leaving it would force the check to tell the two apart. `(width <= 599px)` means exactly the same and every engine Terminay runs in has it, as it already needs container queries.
3. **`width: min(640px, 100%)` is the same cap** and fails too.
4. **Text is cut by its box, not by a cap.** A part that must cut its text is a block, or a flex or grid item with `min-width: 0`. A table cell that must not grow with its text holds a block with `contain: inline-size`.
5. **A picture shrinks as a flex item**, centred across its line so that it is never stretched, and its height limit (a share of the chat) stays. A picture on its own line sits in a flex box that is as wide as the pane. One inside a line of text sits in an `inline-grid` box whose one column is `minmax(0, max-content)`, which is as wide as the picture or the line, whichever is less. Either way the picture has `min-width: 0`. An `inline-flex` box does neither: it stays as wide as the picture and runs off the pane. A small picture keeps its size and a large one fits its pane. Rejected: `width: 100%`, which would blow up a badge.
6. **A dialog, menu, toast or drawer has a width and shrinks when the window is smaller.** It is a pane of its own, floating over another; its content fills it. Where its parent lays it out it is a flex item with a `width` and the default shrink. Where it is placed by its edges, both edges are set. A wide dialog stays centred by its margins, with no transform, so a menu joined to it shows no seam.
7. **A tab is as wide as its name**, app-window tabs included. Many tabs already move into the switcher when they do not fit; when the strip runs out of room its tabs shrink together, the longest giving way most, down to a smallest width, so a name is cut before its tab's close button. Programs can set a title, so this cannot rest on somebody renaming it.
8. **A resizable pane is limited by its neighbour's minimum only.** The minimums (60 columns, 420px, 320px) stay: they protect the content beside it and are not caps on it. A sidebar keeps its share rule (the content keeps a fifth of the window, the folders half of the layout) and loses its pixel maximum. Before the row is measured there is no maximum, and the separator then states none.
9. **The CI job stands alone**, like `openspec-all`: no install, no build, five-minute limit. It also runs on docs-only changes, which makes four always-run jobs. That supersedes ADR-0171 and ADR-0214 in part.
10. **A choice, an input and a switch fill the place they are in.** In a settings card the label and the control take half each. A video fills its message until it is 70% of the window tall; from there its width follows its height, so its shape is kept and it has no bars.
11. **`check:ui` counts a range query as a window breakpoint**, so rewriting the 18 existing ones neither hides them nor lets a new one in.

No security or architectural boundary is crossed: this is presentation and CI.

## Risks / Trade-offs

- Long lines of prose on a very wide window. This is the owner's decision; the reader narrows the pane.
- A stretched row puts a value far from its name. Hover, dividers and columns from 560px tie them together.
- One very long tab name narrows its neighbours to their smallest width before any moves into the switcher.
- A missed `min-width: 0` could let content push a pane sideways. The design-system suite measures sideways overflow from 320 to 1440px, and the E2E suite covers each screen.
- A width over the old maximum stored on this device is ignored by an older build, which then uses its default.

## Open Questions

None.
