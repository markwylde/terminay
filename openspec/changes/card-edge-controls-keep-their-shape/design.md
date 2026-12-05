## Context

From 600px a `Form card` is a bordered card with 10px corners and `overflow: hidden`. For #808 the design system gave the card's corners to whatever sits on its top and bottom edge, so a focus ring drawn on an edge part (the recent-projects search, a list row) follows the corners instead of being clipped square. The rule picks its targets by position alone:

```css
.tds-card > :last-child,
.tds-card > :last-child > :last-child,
.tds-card > :last-child > :last-child > :last-child { border-end-*-radius: 10px }
```

(and the same for `:first-child` and the top corners). The deeper two levels exist so a row inside a list (`card > ul > li > .tds-row`) is reached. They also reach controls inside a part: a `SwitchRow`'s switch (`card > .tds-row:last-child > .tds-switch:last-child`) gets 10px bottom corners against its 99px pill top, and in a card that holds only `Actions`, the first button (`card > .tds-actions:first-child > .tds-button:first-child`) gets 10px top corners against its 6px bottom. Issue #885 shows both on the bot Profile page. The switch is 20px tall, so with 99px top and 10px bottom corners the browser scales every corner by 20/109: its bottom corners shrink to about 1.8px, which reads as cut off.

The same rule bends more than the issue shows: the `Delete…` button at the end of the Delete card's last row (`card > .tds-row > .tds-row-action > .tds-button`), code at the end of a `CardPart` (`card > .tds-card-part > .tds-code`, on the Automations, trigger editor and bot Environment pages), a row's mark, and the bot avatar at the start of the Identity card.

The change stays inside the design system's stylesheet. It crosses no security or process boundary.

## Goals / Non-Goals

**Goals:**
- Controls inside a card keep their own corners on every side, on every screen.
- An edge part still takes the card's corners, so the #808 focus-ring fix stays.
- The check that catches this runs over every card in the kitchen sink, not only the screens in the issue.

**Non-Goals:**
- Changing card, switch or button radii themselves.
- Restyling the bot Profile page.

## Decisions

**Only edge parts reached through plain wrappers take the card's corners.** A direct child of the card keeps the rule unchanged. At depth two and three, the element that gets the corners must be one of the parts that draw a focus ring or highlight — `.tds-row`, `.tds-find`, `.tds-field`, `.tds-choice-field`, `.tds-card-part` — and every element between it and the card must not itself be a part (`.tds-row`, `.tds-find`, `.tds-field`, `.tds-choice-field`, `.tds-card-part`, `.tds-actions`, `.tds-empty`, `.tds-banner`, `.tds-code`, `.tds-col-heads`). So a list row (`card > ul > li > .tds-row`) and search still take the corners; a control, a mark, code or a product's own element inside a part does not. A part normally pads its contents off the card's edge; where a product removes that padding (the bot build output's log), the content keeps its own corners and the card's `overflow: hidden` clips its focus ring at the corners, as it did before #808.

The `:is()` limits only the element that gets the corners; the `:not()` limits the wrappers above it.

Alternative considered: exclude control classes (`:not(.tds-switch, .tds-button, …)`). Rejected because each new control, and every product element inside a `CardPart` (the bot avatar in the Identity card, for example), would need adding to the list before it stopped being bent. A positive list of parts fails safe: something unlisted keeps its own shape and at worst has its focus ring clipped square, the pre-#808 state.

Alternative considered: drop the deeper levels. Rejected because a list row's focus ring on a card's bottom edge would be clipped square again.

**Tests measure corners, not pixels.** At 960px the kitchen-sink check walks every element inside every card except the edge parts above and requires its top and bottom corners to match, so a control, mark or piece of code that is bent fails by name. The bot Profile check first confirms its cards are rounded, then does the same for the Remember rules switch, the Save button and the Delete button on the real screen.

## Risks / Trade-offs

- [A part class added later is not in the list, so its focus ring on a card edge is clipped square, or a padded part not listed as one lets the corners through to its contents] → Rule 16 in the design-system rules names the lists; the kitchen-sink check fails on any bent content, so a missing wrapper shows up.
- [A selector with `:is()` at depth three costs more to match] → Cards are small; the selector is already scoped under `.tds-card`.
