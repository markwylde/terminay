## Context

Design-system parts choose between phone and wide looks with `@container
tds-page`, and a card stacks each label over its control with `@container
tds-pane (width <= 479px)`. The New bot dialog is a hand-built backdrop and
460px box outside any page or pane, so no query matches.

The change stays inside the untrusted renderer. It crosses only the styling
boundary between the product and `@terminay/design-system`.

## Goals / Non-Goals

**Goals:** the dialog's choices and fields look and size as the design system's
do elsewhere.

**Non-Goals:** rebuilding the dialog, its width, saving or Escape handling; other
hand-built dialogs.

## Decisions

- `.tds-dialog-host` in the design system declares the backdrop a `tds-page`
  container and its child a `tds-pane` container. The existing queries then give
  the wide look, stacked because the box is under 480px. No look is written twice.
- The measure is the Bots page's width, not the window's ("layout follows the
  width of the Page").
- In the wide look the card is inset and rounded, so `bots.css` keeps its bottom
  border and lines the header and buttons up with the card's words at 24px.
- Rejected: copying the wide rules into `bots.css` (they would drift); widening
  the dialog (a visible layout change); styling Choice only (Name would stay 48px
  beside a 32px box).

## Risks / Trade-offs

- Every wide rule now applies inside the dialog → it holds only a form card and
  its buttons; screenshots and measurements cover it in both themes.
