## Context

The compact chrome row is the `<header class="project-tabbar">` child of the
column-flex `.app-shell`, rendered first so it sits on top. Below it come the
workspace content and, when shown, the status bar. On a phone the workspace's
visual viewport shrinks when the software keyboard opens, and the bottom of
`.app-shell` is the top of the keyboard. The terminal's keyboard accessory row
is the last flex child of the terminal panel, which is why it lands directly
above the keyboard today.

`TerminalPanel` already decides when the keyboard is up: the visual
viewport's height has dropped more than 150px below the tallest height seen at
the current width. `useCompactChrome` decides the layout from the row's own
`clientWidth`, and a width of 0 reads as not compact.

## Goals / Non-Goals

**Goals:**
- A device-local setting moves the compact row to the bottom; default top.
- With the row at the bottom, the accessory row still meets the keyboard and
  nothing overlaps.
- Wide layouts, Desktop windows with native title-bar controls, and the
  default are untouched.

**Non-Goals:**
- Moving the compact switcher, notifications or drawers that the row opens;
  they are full-screen navigation surfaces (ADR-0125) and keep their placement.
- Changing what a top row or the compact status bar does under the keyboard
  when the header is at the top.
- A Command Bar command or menu entry for the setting.

## Decisions

- **One enumerated preference, `compactHeaderPosition: 'top' | 'bottom'`.**
  An enum names the choice the issue asks for; a boolean would read as
  "header at bottom: on". It is a connection-host setting (ADR-0115): it is
  not server-owned, is listed as `connection-host` in `SETTING_AUTHORITY`,
  and so lives under This device, and a phone's choice never moves a desktop's
  chrome. Anything unrecognised normalises to `top`.
- **Reorder with CSS, not the DOM.** `.app-shell--compact-header-bottom >
  .project-tabbar { order: 1 }` moves the row after the content and status bar
  without remounting it, so focus, refs and Pixel's dock survive a toggle. The
  cost is that the row stays first in tab and reading order, where it is at
  the top too; that keeps the row's controls reachable first by keyboard and
  screen reader, as today. The row pads itself by
  `env(safe-area-inset-bottom)`, as the compact drawers do, so a first-party
  Safari session keeps it clear of the home indicator.
- **Only where no native controls overlay the row.** A Desktop window on
  macOS or Windows draws its traffic lights or caption buttons over the row's
  top edge; moving the row away would leave them over the terminal. The
  bottom position applies only when the shell has neither of those insets.
- **Stow under a touch keyboard, never `display: none`.** Between the accessory
  and the keyboard the row would push the accessory away from the keyboard;
  above it, it would split the terminal from its keys. The row (and a compact
  status bar, which would sit in the same place) collapse to zero height with
  `visibility: hidden`, which also takes them out of touch, Tab and the
  accessibility tree, while the row keeps its width so `useCompactChrome`
  still reads the layout as compact. Stowing is gated on
  `(hover: none) and (pointer: coarse)`, the same gate the accessory row has,
  so a mouse user who shortens a narrow window never loses the row. This also
  matches rule 55: the header folds away while the keyboard is up.
- **One keyboard signal.** The visual-viewport detection moves from
  `TerminalPanel` into a module-level store read through
  `useSoftwareKeyboardVisible`, with one shared set of listeners, so a panel
  mounted while the keyboard is already up shares `App`'s baseline instead of
  starting a new one, and the row stows exactly when the accessory shows. A
  shorter viewport counts as a keyboard only while something editable has
  focus (a text field, a textarea, editable content, or a frame such as an
  app window), so a split-screen or a shortened window never stows the row.
  The row stows for any such keyboard, not only the terminal's, because one
  raised by another field would cover a bottom row anyway. `App` gates the
  stow on the same touch-screen query as the CSS, so what it tells Pixel
  matches what is drawn.
- **Pixel keeps clear of a bottom row.** Pixel's bottom inset adds the row's
  measured border-box height (which includes the safe-area inset) while a
  bottom row is shown, as it already adds the status bar's, and drops both
  while they are stowed.

No security or process boundary is crossed: this is renderer presentation
and a device-local setting.

## Risks / Trade-offs

- [The keyboard heuristic misfires on a touch device, e.g. a height-only
  resize] → It is the heuristic the accessory row already relies on; a misfire
  stows the row only while the viewport stays 150px shorter than its tallest
  height, and the row returns when it grows back.
- [Pixel docked in a stowed row] → The dock keeps its element; Pixel returns to
  it when the keyboard goes, as it returns to a hidden status bar slot.

## Open Questions

None.
