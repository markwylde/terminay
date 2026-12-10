## Context

`SwitchRow` (`packages/design-system/src/fields.tsx`) renders a `.tds-row` holding a `button[role=switch]` with the label, the detail, and a decorative `<span class="tds-switch" aria-hidden>` after them. The button's `.tds-row-press::after` is absolutely positioned with `inset: 0`, so it covers the whole row and makes the row one press target. `.tds-switch` is `position: relative` and comes later in the tree, so it paints above that `::after` and is the hit-test target where it is drawn. It is not inside the button, so a press on it reaches no handler (issue #1005). The standalone `Switch` puts the span inside its button and is unaffected.

## Goals / Non-Goals

**Goals:**
- A press on the drawn switch changes a switch row exactly once.
- Words and detail keep changing it exactly once; a row that cannot be used stays unchanged.

**Non-Goals:**
- Changing the row's markup, roles, keyboard behaviour or visual design.

## Decisions

- **`.tds-switch { pointer-events: none }` in the shared stylesheet.** The drawing is never a control of its own: in `SwitchRow` and `Switch` it is an `aria-hidden` span, and `BotTriggersPanel` draws it inside its own `role=switch` button. Letting presses through sends them to the control it belongs to: the row's full-row press area for `SwitchRow`, the enclosing button for `Switch` and `BotTriggersPanel`, which already received them because the span is their descendant. Hover styles still apply because the row underneath is hovered.
  - *Alternative: move the span inside the button.* The button sits in `.tds-row-text`, which wraps text; moving the switch there changes layout and the CSS selectors that colour the switch from the row's state. More risk for the same result.
  - *Alternative: an `onClick` on the span.* Adds a second handler that has to mirror the `off` guard, and a second element that can be pressed; double-handling risk.
- **`.tds-row-press[aria-disabled="true"] { cursor: default }`.** A row that cannot be used marks its button `aria-disabled`, not `disabled`, so only `:disabled` reset the pointer. Before, the drawn switch hid the hand cursor over its own area; now the press area shows there too, so the unavailable row would gain a hand cursor over its switch. Resetting it for `aria-disabled` matches `Button`, `Switch` and `Choice`.
- **Tests press where the switch is drawn, by coordinates.** With the drawing letting presses through, Playwright's `locator.click()` on `.tds-switch` or `.tds-row-detail` refuses because another element receives the press. The tests use `page.mouse.click` at the centre of the drawn switch, which is what a person's pointer does and fails on unchanged code for the issue's reason.
- No architectural or security boundary is crossed: this is renderer-only styling in the design system.

## Risks / Trade-offs

- [A future control relies on clicking `.tds-switch` directly] → none does today (checked every use in `src/` and `packages/`); the spec now states the press belongs to the row.
- [The standalone `Switch` stops changing] → its span is inside its button, so the button is hit instead; the existing `list-card` test and a coordinate press on its drawn switch cover it.
