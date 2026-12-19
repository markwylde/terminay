## Context

An item's `name` does two jobs. It is half of the key that matches an item
between servers, and it is the text on screen. For a macro those are the same.
For a settings category the name is its category id, so the id reaches the
screen. The sidebar draws `label` from `terminalSettingsCategories` in
`src/terminalSettings.ts`, which `src/importExport/kinds.ts` already shares a
module with.

A cell's state is `present` when its column holds the item once and there is no
source copy to compare: the source column itself, and any column for a row the
source lacks or holds twice.

## Goals / Non-Goals

**Goals:**

- One source for category names, shared with the sidebar.
- A cell that says where the item is.

**Non-Goals:**

- Changing item keys, the bundle format, or which categories are portable.
- Changing the words for the other states, or the matrix layout.

## Decisions

**Add a display name and leave the portable name alone.** `itemDisplayName(kind,
name)` returns the label from `terminalSettingsCategories` for a settings
category and the name itself for every other kind. Matrix rows carry it as
`label`, and so do plan nodes, which review and results draw. An id with no label falls
back to the id. Renaming the portable item instead would break existing bundle
files and make a wording change alter what matches between servers.

**Filter and sort by the display name.** Someone who sees Shortcuts must find
it by typing "shortcuts", and lists must read in order, in the matrix and in the
plan that review and results draw. Matching the id as well was rejected: typing
"keyboard" would show a row with no "keyboard" in it. Keys, test ids and React
keys keep using the portable name.

**Word the cell from its state and its column.** `cellText(state, column)`
returns the glyph and words, and `CELL_STATE_TEXT` becomes private to it with
no entry for `present`, so the bare word cannot be drawn again. `present` reads
"On <label>", or "In <label>" when the column is `readOnly`, which
`MatrixColumn` already defines as a bundle column; a second field for the same
fact was rejected. The state keeps its internal name, since filtering and
comparison use it. The screen-reader prefix "<column>: " is left out of these
cells, whose words already name the column.

**Cut a long name inside its track.** Tracks are 132 to 160px wide. The words sit
in their own span with `min-width: 0` up the chain and an ellipsis, and a cell
that names its column gives its full words in its title (rule 47).

**Boundary.** None is crossed. This is renderer presentation; every read and
write still goes through each server's own client (ADR-0111).

## Risks / Trade-offs

- The server's name appears in both the header and the cell. → Wanted: the
  issue asks for it, and the header can be scrolled away from at phone width.
- A category id added without a label would show raw. → A test holds every
  portable category to a sidebar label.
- The Appearance item holds the tab indicator settings, which the sidebar draws
  under Interaction for a server (`SECTION_PLACEMENT`). → Left as it is: the
  issue names the row Appearance, and moving fields between items would change
  what existing bundle files hold and which of them are accepted. Regrouping is
  a separate change.
