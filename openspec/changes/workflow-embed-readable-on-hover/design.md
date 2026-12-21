## Context

`.workflow-embed__toggle` is the card's button. Its `::after` is stretched over
the whole face so the face can be pressed anywhere. On hover the `::after` was
given `background: var(--workflow-hover)` and `pointer-events: none`.
`--workflow-hover` is `--tds-hover`, a solid colour, and the `::after` is
positioned, so it paints over all of the face's unpositioned content.
`pointer-events: none` removes the very area that made the button hovered, so
`:hover` turns itself off and on again as the pointer moves.

## Goals / Non-Goals

**Goals:** content stays drawn on hover; a steady hover; the whole face stays
pressable; both appearances; every place the card is used.

**Non-Goals:** a new look for the card, or any change to its content or markup.

## Decisions

- **The face takes the fill, not the overlay.** `.workflow-embed__face:has(.workflow-embed__toggle:hover)`
  sets the background, which paints behind the content. The `::after` stays
  transparent and only catches the pointer. `.workflow-embed__face:hover` was
  rejected: it would tint the card under the pull request link and More, where
  a press does something else. A translucent overlay was
  rejected: it would still wash out the text, and the palette has no such tone.
- **The `::after` keeps its pointer events.** The hover is then steady. The
  pull request link and the More button are positioned later in the face, so
  they stay above it and keep their own hover and press. Only the link is
  positioned, not the row it shares with the checks, so the checks do not
  swallow a press. Their tooltip repeats their text and is lost here.
- **The face's ground changes with its tint.** Hollow dots are filled with
  `--workflow-ground`; the hovered face sets it to the tint, so they stay hollow.
- **In a message the tint is `--tds-selected`.** A hovered message is already
  filled with `--tds-hover`; a card in the same colour would dissolve into it.
  This is the step the user's own tinted messages take on hover. On the
  Workflows page the card has no ground of its own, so it keeps `--tds-hover`. The tint is
  the card's own property, `--workflow-embed-tint`, so it does not depend on
  the order in which `WorkflowPanel.css` and `WorkflowEmbed.css` load.

No security or architectural boundary is crossed: this is renderer CSS.

## Risks / Trade-offs

- `:has()` is needed. It is already used across the bot styles, and the app's
  Chromium and supported browsers have it.
- A tap can leave `:hover` on with touch. The card then stays tinted until the
  next tap, with its content still drawn.
