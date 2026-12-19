## Context

`.tds-input` and `.tds-choice-box` both use `--tds-row` as their ground. Inside a card, `.tds-card .tds-input` replaces the field's ground with `--tds-page`, once for every width and again from 600px. In the light palette `--tds-row` is white and `--tds-page` is `#f5f6f8`, so the field turns grey and the choice does not. In the dark palette the two are `#1f2227` and `#1a1c20`, a difference that reads as a sunk field and not as a disabled one.

Settings follows the system's palette. Workspace pages such as New automation are inside `.tds-dark`, which holds the dark palette on a light system too.

## Goals / Non-Goals

**Goals:**
- Fields and choices in a card are one box in the light palette, fixed once in the shared style.
- Fields in the dark palette are drawn exactly as now.

**Non-Goals:**
- Making a field's ground equal to a choice's in the dark palette. The issue reports no problem there and asks for those pages to stay as they are.
- Fields outside a card, which already use the choice's ground.
- Focus, error and disabled looks, and the phone layout where a choice is a row.

## Decisions

1. **A token for the ground of a field in a card.** `--tds-card-field` is `var(--tds-page)` in the dark palette and in the held-dark surface, and `var(--tds-row)` in the light palette. It names those tokens, not their colours, so it cannot drift from them and their contrast checks cover it. `.tds-card .tds-input` uses it. *Alternative:* use `--tds-row` directly. Rejected: it would also change every dark field. *Alternative:* a `prefers-color-scheme: light` rule on `.tds-card .tds-input`. Rejected: it would reach fields inside `.tds-dark` on a light system and need a second rule to undo it, while a token already follows the palette of its surface.

2. **The ground is set once.** The rule from 600px that repeats the card field's ground is removed. The wide `.tds-input` rule has lower specificity than `.tds-card .tds-input`, so the card's ground already wins, and the tests check it at both widths.

No security or architectural boundary is crossed.

## Risks / Trade-offs

- [The token must be set in all three palette blocks] → the tests check a field on a light system, on a dark system, and in a held-dark page on a light system.
- [A white field on a white card has only its line to show it] → the line is `--tds-field-line`, above 3:1 on white, and it is what already shows a choice.
