## Why

Opening a dropdown inside a dialog makes the whole dialog change shape: in the delete-worktree question, opening **Its panel** grows the dialog by the height of its options and, because the dialog is centred, jumps it upwards (issue #804). The control the user just pressed moves away from the pointer. Every other dropdown in Terminay floats over what is behind it; only the one inside a dialog pushes its container around.

The cause is a design-system rule: a `Choice` inside a `Confirm` renders its options in the dialog's own flow ("in place", rule 18's "one at a time, never stacked"), so nothing is ever drawn over a dialog. That rule is what produces the jump.

## What Changes

- A `Choice` inside a dialog opens the same shared popup as a choice anywhere else: from 600px a menu joined to its box, drawn over the dialog; under 600px a titled sheet with Close, drawn over the dialog. The dialog keeps its size and position while the options are open.
- The popup opened from inside a dialog stacks on that dialog instead of closing it. Escape, Tab, a press outside and picking an option close only the options; the dialog stays open and focus returns to the box.
- The in-place option list inside dialogs (`InPlaceList`, its CSS) is removed.
- Design rules 18 and 31 and the visual guide say it: a choice opened inside a dialog floats over the dialog, joined to its box, and never resizes or moves the dialog.
- E2E coverage: a reproduction test in the app (delete-worktree dialog, desktop and phone width) and in the kitchen sink (light and dark, desktop and phone) asserts the dialog's box does not change when its choice opens. Existing tests that asserted the in-place list are updated.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `design-system`: adds "A choice in a dialog opens over the dialog" (the dialog keeps its size and place) and "A popup opened from a dialog stacks on it" (closing it leaves the dialog; a press outside never answers the dialog).
- `project-folders`: the delete question's panels choice opens over the dialog instead of inside it.

## Impact

- `packages/design-system/src/fields.tsx` (`Choice`/`OptionPopup`, `InPlaceList` removed), `overlays.tsx` (stacking from inside a dialog), `root.tsx` (`InDialog` comment), `styles.css` (in-place styles removed; the box's join look in a dialog).
- `packages/design-system/rules/1-layout.md` rule 18 and `kitchen-sink/public/guide.html`.
- Every `Confirm` with a `Choice`: the folder/worktree delete question in the app and the kitchen-sink entry. No other dialog in the app renders an in-flow dropdown (survey in design.md).
- E2E: `e2e/dropdown-in-dialog.spec.ts` (new), `e2e/design-system.spec.ts`, `e2e/folder-delete-dialog-visual.spec.ts`, any folder-delete helper that looks for options inside the dialog.
- No protocol, server, or privileged-boundary change.
