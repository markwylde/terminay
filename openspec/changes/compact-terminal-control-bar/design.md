## Context

`TerminalPanel` renders `.terminal-presentation-control` above `.terminal-panel-root` whenever the local attachment's presentation role is `read_only`. Today it is a flex row with 6px/12px padding, a 44px minimum height, body-size text and an outlined `Button` labelled "Take back control". At 390px the sentence wraps to two lines, so the bar is roughly 58px tall. Its text sits 12px in rather than on the 16px edge (rule 48 and the hard lines in `terminay-ui`), and the outlined button gives a passive state the weight of a call to action.

The design system's `LostStrip` (rule 57) already solves a similar problem: a slot mark, a sentence, and a quiet button in one dense band beside a terminal. This change gives the control bar the same visual language. It stays a layout row, not an overlay, because unlike the lost strip the observer's terminal is still live output that must not be covered.

## Goals / Non-Goals

**Goals:**

- One line from 320px, at the default text size, for both wordings.
- Height is the action's pointer target plus the 1px bottom rule: 33px with a mouse, 45px with touch. The pointer decides, not the width (rule 37).
- Aligned to the 16px band edge with the icon slot convention, tokens only.

**Non-Goals:**

- Any change to the presentation lease, takeover, recovery or the preload API.
- Moving the bar into the header or the tab dot; it remains the one place an observer can take control.
- Promoting the bar into `@terminay/design-system`: it is used in one place.

## Decisions

1. **Quiet button, not outlined.** Rule 30 reserves quiet for text actions in a row or strip. The bar is a status with one optional action, like `LostStrip`'s "Try now". Alternative: keep outlined at a smaller size. Rejected: it still reads as a slab and adds a second shape to a 32px band.
2. **Device mark in the icon slot.** A lucide `MonitorSmartphone` icon through the design system's `Icon`, in a `tds-slot`, coloured `--tds-second`. It says "another device" without a status word (a `StatusDot` must sit beside one of the eight words, and none fits). It is decorative: the sentence carries the meaning.
3. **Shorter wording.** "Another device has control." / "No device has control." and a single action, "Take control". "Take back" implied the observer once had control, which is often untrue (a phone opening a desktop's terminal). The accessible name "Take control of this terminal" keeps the target explicit for screen readers.
4. **Small secondary text.** `--tds-size-small` in `--tds-second`, like other dense metadata bands, so the terminal stays the strongest thing in the pane. The sentence may wrap at large text sizes (rule 38); the bar then grows rather than clipping. The row wraps too: the sentence keeps a 10em basis, so once it has less room than that the action drops to its own line, right-aligned, instead of covering words.
5. **No vertical padding, and the height is the target's.** The quiet button has `min-height: var(--tds-hit)` (32px mouse, 44px touch), so with no padding on the bar the band is that plus its 1px rule. Rule 6's 36px/48px heights are for list rows; this is a strip beside a terminal, like the lost strip and the 26px status bar (rule 54), where every pixel is a terminal line. Alternative: rule 6's heights. Rejected: on a phone that keeps a 48px slab for one short sentence.
6. **16px inset at every width.** The `terminay-ui` hard lines give a band beside a terminal the 16px edge at every width, as `LostStrip` uses; the 24px page edge from 600px is for pages, not terminal panes.
7. **Wording.** "Another device" is kept from the existing contract. A second Desktop window on the same client never becomes an observer: a second attach from the same client takes over that client's lease. So a different holder is, in practice, another client, which people know as another device.
8. **The no-holder state** appears when the lease is released or has expired and the observer has not yet acquired it, for example after the holder disconnects, or after a renew fails with an ownership error. The panel already renders this case; only its wording changes.
9. **E2E seam.** No E2E path gives a Desktop panel a second live attachment. An E2E-only method on the embedded server's terminal operation registry, installed only under `TERMINAY_TEST` like the existing `__terminayTestTerminalHandoff`, makes a synthetic client take over a session's lease and then release it. It goes through the lease authority's normal `onChanged` path, so the panel hears the same `presentation` event a real second device causes. It is never reachable in a production build, so no Electron privilege or session boundary is widened.

No security or architectural boundary is crossed: the product change is renderer markup and CSS inside one terminal panel, and the test seam exists only in test builds. The project/window and terminal-session boundaries are untouched.

## Risks / Trade-offs

- [Tests or tooling match the old wording] → A search found no E2E or unit test on the old text. Task 3 adds an E2E that asserts the new text.
- [The quiet action is less discoverable] → It is the only control in the bar, bold in link colour at a full pointer target, and the sentence explains why it is there.
- [Panes under 320px, in a split] → The sentence wraps and the bar grows; nothing is cut.

## Migration Plan

Ships with the renderer. Rollback is reverting the commit; no stored state changes.

## Open Questions

- None.
