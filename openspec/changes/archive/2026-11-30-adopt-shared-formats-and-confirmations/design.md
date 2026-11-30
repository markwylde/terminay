## Context

`@terminay/design-system` exists but no product screen imports it. Sizes were formatted in ten places, ages in eight, durations in ten. Eleven call sites used `confirm` or `alert`.

## Goals / Non-Goals

**Goals:** one wording for sizes and times; one confirmation; the package usable from any screen without restyling the screens that do not use it yet.

**Non-Goals:** converting selects, menus, buttons or layouts (later changes). Undo in place of confirmation (rule 32) comes with the saving work.

## Decisions

- **The root wraps the window at mount.** `mountSessionWorkspace` renders `DesignRoot` and `ConfirmProvider` around the app. The package's own element rules now start at a page, the overlay layer or a part with a `tds-` class, never at the root, so unconverted screens inherit nothing. The app's global `button` rule passes `tds-` parts by. A browser test fails if a native control in the package lacks the class.
- **Overlays sit above every older layer.** The overlay layer's z-index is above the highest in `src/`, so a confirmation is never under an in-page window.
- **`askConfirm` for code outside React.** Close protection and the file explorer controller ask from plain functions. The provider registers itself while mounted; with none mounted the call falls back to the browser's confirm so unit tests and bare windows still get an answer.
- **Wrappers only for absence.** A local formatter survives only where it turns null, undefined or a negative into "—", "Unknown" or nothing, and delegates the words. Live clocks, millisecond latencies, fractional macro waits, limit readouts and schedule sentences are not sizes, ages or durations of this kind and stay.
- **E2E answers the real dialog.** The dialog stub keeps its queue and record, and an observer in the page presses the dialog's button. Specs keep asserting what was asked and what each answer does.
- **Boundary:** no privileged boundary is crossed; this is renderer presentation only.

## Risks / Trade-offs

- A run under a second reads "0s" where it read "350 ms" → accepted; durations have whole-second units everywhere.
- Wording changes in specs and screenshots → unit and E2E expectations are updated in this change.

## Open Questions

None.
