## Context

Repeat derives its value and preset controls from the cron expression. Selecting Custom currently leaves the expression and the derived selection as they were. The cron field is already available below the preset controls.

## Goals

- Match the issue's desktop and compact mockups using the shared Choice and Field.
- Let people edit the existing expression immediately after choosing Custom.

## Decisions

- Keep Custom as local state for the lifetime of an editor. Enter it when Repeat selects Custom or when the expression first opened in an editor has no matching preset. Raw edits from a preset continue to display the inferred preset. Choosing a preset leaves Custom and uses the existing cron-to-preset conversion rules for compatible values.
- On entry through Repeat, preserve the expression and clear the preset-only input drafts so a refused draft stops blocking preview and saving. Focus the mounted cron field and select its text during the choice action. Reuse the shared popup's existing focus return behavior, which respects an intentional move outside the popup.
- Compute the description and runs from the current expression. The renderer owns editing state and the server owns the saved expression and schedule execution.

## Risks

- The shared picker has different desktop and touch overlay layouts. Exercise selection, focus and the full text selection through both.
- A raw edit can be incomplete or match a preset again. Exercise both and verify that only a choice in Repeat changes the editing mode back.
