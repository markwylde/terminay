## Why

A Terminay dialog's buttons don't sit where people expect them. "Close this terminal?" puts a red Close at the dialog's left edge and Cancel after it. On macOS, iOS, Android and the web's main design systems, the buttons sit at the dialog's trailing edge with the action last, and Cancel just before it. People reach for the right-hand button to go ahead and the left-hand one to back out. Our order reverses that, so a quick press lands on the wrong answer.

The current order comes from rule 30's "The primary comes first. A button's fill sits on the ruler". That is web-form advice (GOV.UK, NHS): the button lines up with the fields above it. A question in a dialog has no fields to line up with. Research (Nielsen Norman Group) finds no speed difference between the two orders and says to follow the platform. Every platform we ship on puts the action last.

## What Changes

- Rule 30 gains the dialog case: **a dialog's buttons end on its verb**. They sit together at the dialog's trailing edge, Cancel first and the action last, at every width. Pages, forms, cards and rows keep "the primary comes first" on the ruler. Focus still starts on Cancel, and a destructive action keeps its filled red button. Folding this into rule 30 rather than adding rule 63 keeps every rule's number, which code comments and reviews cite.
- Rule 31's text and its "Do" picture change to show Cancel, then the verb, at the trailing edge.
- The shared `Confirm` renders Cancel and then the verb, and `.tds-dialog-actions` puts them at the trailing edge.
- Every product dialog that builds its own button row is changed to match: Cancel (or the other way back) first, the action last, at the trailing edge. Inline forms, page action rows, banners and cards are not changed.
- The kitchen sink, the visual guide (`guide.html`), the agent skill's pointers and any tests that assert the old order are updated.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `design-system`: "Confirmation starts on the safe answer" adds where the buttons sit and their order. A new requirement says every product dialog follows the same order. "Product confirmations use the shared dialog" scenarios name the order.

## Impact

- `packages/design-system/rules/3-controls-and-overlays.md` (rules 30 and 31), `kitchen-sink/public/guide.html`, `src/dialogs.tsx`, `src/styles.css`, the kitchen sink's Confirm entry.
- Product dialogs in `src/` that build their own button row (inventory in `design.md`).
- E2E specs that locate dialog buttons by position.
- A visible change to where every dialog's buttons sit and in what order. Each button keeps its wording, kind, focus and what it does. No server, protocol or Electron main-process change; native Electron message boxes are laid out by the operating system and are untouched.
