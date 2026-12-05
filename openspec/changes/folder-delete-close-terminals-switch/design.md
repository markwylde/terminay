## Context

`FolderDeleteDialog` rendered a shared `Choice` inside the shared `Confirm`.
The answer it returns to `folderDeleteFlow` is `'move' | 'close' | 'cancel'`.

## Decisions

- **A switch, not a checkbox.** The design system has no checkbox; rule 3
  says on/off is a switch. `SwitchRow` is already used for the same kind of
  "and also…" option in the bot delete form.
- **Off by default.** Closing stops running processes, so it is the choice
  the user opts into.
- **The flow is unchanged.** The switch maps to the same `'move' | 'close'`
  answer, so `folderDeleteFlow` and the controller are untouched.
- **Label counts terminals.** The count is the folder's panels, as before; the
  wording names terminals because that is what the user thinks of closing.

## Risks

- A folder holding a file panel is counted as a terminal in the label. The
  outcome is still right: every panel closes.
