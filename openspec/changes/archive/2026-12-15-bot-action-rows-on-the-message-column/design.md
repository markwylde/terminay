## Context

Chat (`.bots-tx--chat`) lays each message out as a row with a 28px avatar, a 12px gap, then the message column. Rows bleed to the pane's edges with `--bots-row-inset` (16px under 600px, 24px from 600px), carry 8px vertical padding, and sit 4px apart. On a 390px phone that puts text at 56px.

`BotActionGroup` renders `.bots-actions` as a sibling after the message it follows. Main's rule, `margin: -10px 0 0 34px`, dates from a 22px avatar and an 18px gap. Its rows start 6px left of the text and ride 6px into the row above, and the group shows as a stacked list of up to three rows plus "Show N earlier actions". Only Chat and the thread panel show action groups, and both render `.bots-tx--chat` inside the bot tab, which is a `bot-tab` inline-size container.

The first version of this change aligned the rows to the avatar column at every width. markwylde rejected it on a phone: too much wasted left space, and the action list still read as detached. The brief for narrow Chat: drop the gutter, collapse the actions to one row inside their message, and use the design system's spacing.

## Goals / Non-Goals

**Goals:**
- Narrow Chat (bot tab < 600px):
  - text, thread bar and actions start on the 16px row edge;
  - the avatar is a 20px mark on the header line;
  - actions fold to one summary row, tap to open, inside their message's block.
- Wide Chat keeps its layout, with the action rows fixed onto the text column.

**Non-Goals:**
- Changing what a row says, grouping or folding rules, reveal behaviour, or the Hide tool calls setting.
- Restructuring message DOM: the avatar stays where it is and moves by CSS.

## Decisions

- **Decide by the bot tab's width.** `@container bot-tab (width < 600px)` is the existing switch for the thread overlay. Layout follows the pane, never the window (design-system hard line), so a narrow pane in a wide window gets the phone layout too.
- **Avatar on the header line by CSS.** The avatar is absolutely placed at the row inset and vertically centred on the header line (`--bots-head-h`). It is a 20px mark, and the header gets 28px of left padding: rule 3, labels 8px after a 20px mark. Alternative: render a second inline avatar in `MessageHead` and hide one per width. Rejected: two avatars in the DOM for one fact.
- **A summary row in the component, shown only by narrow CSS.**
  - `BotActionGroup` renders a `button.bots-actions__summary` (with `aria-expanded` and `aria-controls` pointing at the list) whenever the group holds more than one row. Its text and failure count come from a pure `summarizeActions(rows)`. Wide CSS hides it.
  - Narrow CSS shows it and hides the list and "Show earlier" until the group is open. Opening is local state; an open group shows every row, so "Show earlier" never appears inside it.
  - Alternative: measure width in JS. Rejected: CSS container queries already decide layout everywhere else.
  - Count: the summary counts rows, as "Show N earlier actions" does, so "4 actions" opens to four rows.
- **Join the group to its message block.**
  - Narrow CSS pulls the group up over the 4px transcript gap (`--bots-tx-gap`) and bleeds it to the row edges. The message before it drops its bottom padding to `--tds-g / 4`.
  - The group takes the message's tint (`.bots-msg--user + .bots-actions`) and its selection fill when the message is hovered, focused, has its menu or thread open, or when the group is hovered.
  - Spacing is from `--tds-g` (half for row padding, a quarter for the join) and `--tds-hit` for the summary's height.
- **Wide Chat: one column measure.** `.bots-tx--chat` defines `--bots-mark: 28px` and `--bots-col-gap: 12px`. The wide action group's left margin is `calc(var(--bots-mark, 28px) + var(--bots-col-gap, 12px))` with `padding: 8px 0`, so it keeps a message's rhythm. The unread thread pin derives its indent from the same measure; on narrow Chat it uses the row inset.

No security or architectural boundary is crossed: renderer CSS and one presentational component.

## Risks / Trade-offs

- [Thread panel at phone width] → It is inside the bot tab and uses `.bots-tx--chat`, so it gets the same narrow layout. This is intended.
- [Touch `hover: none` raises the header line to `--tds-hit`] → The avatar centres on `--bots-head-h`, so it follows.
- [An unread thread pin between a message and its group] → The pin keeps its own rule. The group joins after the pin, and the message's tint carries to it through `.bots-msg--user + .bots-pin + .bots-actions`.
- [Open state is per mount] → Opening a summary is a glance, not a setting; it resets when Chat remounts. Wide Chat's "Show earlier" expansion stays remembered per device as before.
