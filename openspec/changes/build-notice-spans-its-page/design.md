## Context

`BuildBanner` is drawn on four surfaces: the Bots page, the compact Bots page, a bot's own page, and Settings › Bots (the last two through `EngineSummary`). Settings follows the device's light or dark setting; the others are always dark. Each places it directly in the page, outside any `Form card`. It wraps a `Row` in `.bots-build-banner`, which paints the row's ground at every width and forces a 36px height.

From 600px of page `.tds-row` has `max-width: 984px`, a 12px hang and a 6px radius. Those suit a line in a list, whose ground only shows on hover. Painted permanently, they show as the cut-off, inset box in #1324. Inside a card the shared styles lift the cap, but the notice is not in a card.

ADR-0156 puts shared UI in `@terminay/design-system`, measured against its rules. This change crosses no security boundary: it is renderer layout only.

## Goals / Non-Goals

**Goals:**

- One shared part for a page's notice, whether or not it can be pressed.
- The notice meets rules 1, 3, 4, 6 and 20 at every width.

**Non-Goals:**

- Changing `Row`, its 984px stop, or any list.
- Changing when the notice shows, its words, or the progress sheet.

## Decisions

**Extend `Banner`.** `Banner` is the page-wide notice and already takes its side padding from the ruler. It gains a second form: `onPress` (with `pressData`) and, only with it, `onDismiss` (with `dismissData`). The types keep that form apart from `detail`, `action`, `second`, `technical` and `progress`, which need more than one line or would sit under the press target. Dismiss without `onPress` is left out, as nothing needs it. Alternatives:

- Lift `max-width` and the hang in `bots.css`. Rejected: one-off styling that fights the shared part, which is how this arose.
- Put the notice in a `Form card`. Rejected: a card is for a group of settings, and it would inset the notice below a header where every other notice is a band.
- A new component. Rejected: it would repeat `Banner`.

**A pressed banner is one line.** Its title is the button, stretched over the band the way `Row` stretches its own, so Dismiss stays a separate control above it. It reuses the row's parts (`.tds-row-press`, `.tds-row-action`, `.tds-end-next`), as `NotificationRow` does. The title cuts with an ellipsis and stays whole in the button's name. The band is as tall as a one-line row: 36px for a mouse, 48px for touch (rule 6). A right chevron says that it opens something (rule 8).

**A pressed banner is not a live region by default.** `Banner` defaults to `role="status"`. The build notice changes with every build step, so as a live region it would read each one aloud, which it does not do today. A banner with `onPress` therefore has no role unless one is given.

**Grounds.** At rest the notice takes `--tds-overlay`, the ground of the notices it stacks with, instead of `--tds-row`. Hover, on the band and on Dismiss, uses `--tds-overlay-hover`: `--tds-hover` is darker than the overlay ground and would barely show.

**`BuildBanner` keeps a plain wrapper.** An unstyled `div` around the banner still carries the observer's `ref`, which decides when a ready notice has been seen, and `data-terminay-build-banner-state`. `Banner` needs no `ref`.

## Risks / Trade-offs

- [Touch height grows from a forced 36px to 48px] → It is what rule 6 asks of one line, and Dismiss is already 44px tall.
- [Other banners could change] → New styles apply only to `.tds-banner[data-press]`; the existing design-system suite covers the rest.
