## Context

ADR 0156 puts shared UI in `packages/design-system` and measures it against the 62 rules. The archived change `settings-on-design-system` rebuilt the Settings shell and the ordinary settings, and left the categories with their own bodies for this change.

## Goals / Non-Goals

**Goals:** one look for all of Settings, shared controls in every category, nothing on the bare page, the same behaviour as before.

**Non-Goals:** changing what is saved, when, or how it is validated; Undo after a change (rules 32 to 34, a later change); the inside of the macro script editor, the workflow step editor, the import and export matrix and the server install guide; the list column's width and the widths at which a list sits beside its item.

## Decisions

- **Cards everywhere.** A group is a `Section` holding a `Form card`. Content that is not a field, such as a table, a row of inputs or a note, goes in the new `CardPart` so it shares the card's ground and edge. The alternative, leaving such content on the page, is what the owner rejected.
- **Fields stack in a narrow pane.** A collection's item pane is about 320px wide in a 916px window, too narrow for a label beside its control. The card puts the control under the label while its pane is under 480px. This is a container query on the pane, not on the window.
- **The collection list is shared rows** with the shared status dot. Its column width and thresholds are unchanged, because the packaged startup check needs the list beside the item at 916px.
- **The shell profile editor stays a dialog drawn by Settings.** Its focus trap, Escape and focus return are specified and tested; its contents are shared sections, fields and buttons. Moving it to a shared overlay is left for a later change.
- **Rare and destructive row actions go in a More menu,** and an action that is off says why in the menu. This keeps one visible button per row.

## Risks / Trade-offs

- Specs that pressed a visible Delete now open a menu and answer a confirmation.
- The import and export matrix keeps native tick boxes inside a shared card, so it does not fully match the rest.
