## Context

ADR 0156 puts shared UI in `packages/design-system` and measures it against the 62 rules. Settings and the bots screens were rebuilt from it. Home, the compact switcher, Automations, Workflows and Recordings were the rest of the workspace still drawn by hand. `workspace-dashboard`, `automations`, `recording` and `terminal-workflows` pin much of their behaviour and some layouts.

## Goals / Non-Goals

**Goals:** the Settings look on these screens, shared controls and status words, nothing on the bare page, the same behaviour as before.

**Non-Goals:** changing what is stored, when it is saved, or how it is validated; Undo, saving as you type and drafts (rules 32 and 33); offline and lost-connection behaviour (rules 44 and 57); the inside of the workflow canvas and the recording player; the project tab list and its peek (rule 51); a light theme for the workspace.

## Decisions

- **Grids stay grids.** The overview's tiles, the Board's columns, the Projects tiles and the workflow tiles keep their layout and are drawn as cards with the shared tokens. Flattening tiles into rows was rejected on the bots dashboard.
- **The screens are held dark** with `Dark`, as the bots screens are, and each area's old palette variables read the shared tokens so parts that are not rebuilt match. This is renderer styling only; no security or protocol boundary is crossed.
- **Statuses use the eight words** where no spec pins others. A run is Working, Done, Failed or Stopped, with the exit code, "timed out" or the reason it was skipped as detail. The dashboard keeps its specified vocabulary and its own status indicator, which the phone page and the terminal tab share.
- **The dashboard's filter is the first row of its first card,** because rule 36 puts search at the top of what it searches. Group by project stays in the header, as specified, as a switch with its words beside it.
- **A row can end in a switch.** The Automations list turns an automation on and off from its row, which also opens it. `Switch` is that control; `SwitchRow` stays the control for a row that only switches.
- **Deleting an automation asks; deleting a run does not.** The first cannot be undone and takes history with it; the spec says a run is removed at once.
- **The editor's Save always answers (rule 34).** What the form cannot send is said on its field, which takes focus. The server's refusal is a banner above the form.
- **Closing a tab with unsaved edits asks through the shared confirmation.** Its second button reads Cancel and keeps the tab open.
- **Specified compact anatomy is kept:** the compact section pages, their tabs and sheets, the switcher's rail, rows, long-press editing and reordering. Their controls are shared ones where the gesture allows.
- **Left hand-made, restyled:** the workflow panel's chevrons, More and Skip, and its options menu with the removal question inside it; the switcher's filter, tree rows and sheet menu; the replay's zoom box and scrubber; the dashboard's tab cards and Untracked toggle; the title-bar notifications popover. Open specs and tests pin their size, focus or layering.
- **What's New stays a frame that fills the tab,** as specified; only its loading and failure states are shared parts.
- **Not done, because they change behaviour:** Undo in place of asking and drafts (rules 32 and 33), and the offline and lost-connection rules (44 and 57).

## Risks / Trade-offs

- Tests that read status text, class names or native selects changed with the wording and markup. They now use roles, names and data attributes.
- A confirmation opened from these screens is dark while one opened from the rest of the workspace follows the system.
- In the Tabs list a project's name is on its card's first row only, with its colour and counts, because that row is what activates the project. The filter card has no name above it either: the search says what it is.
- Needs you on the Home overview is the failed red, on the tile's border, its marks, the legend and a workflow's segment, because the Workflows section draws it so and blue reads as selected or working.
- A phone's Automations list says a run's outcome in the same words as the wide list.
