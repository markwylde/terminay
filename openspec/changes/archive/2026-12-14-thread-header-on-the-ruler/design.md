## Context

`BotThreadPanel` renders its own `<header className="bots-thread__head">`: a flex row with `padding: 12px 12px 12px 18px` around a 32px `IconButton`, so the bar is 57px (12 + 32 + 12 + 1px border). The title starts 18px inside the panel and the thread body uses `padding: 14px 18px` with `--bots-row-inset: 18px`. Close's glyph box is 20px in a 32px button, so it ends 12 + 6 = 18px from the panel's edge; `close` inks 4.2px inside its box, putting its ink 22.2px from the edge, 1.8px past the 24px right ruler. The bot header's cog (`EntityHeader`, `.tds-hd`) is the last action, pulled out by `margin-right: calc((hit - 20px) / -2 - ink-end)` so its ink ends exactly on the ruler (`--tds-g`: 24px from 600px, 16px below). The buttons' boxes are 4px apart, which is what the issue's screenshot shows.

The thread panel is inside the bot tab's `.tds-page`, so it inherits `--tds-g`, and beside the chat its trailing edge is the tab's trailing edge. Below 600px it covers the whole page (`position: absolute; inset: 0`).

## Goals / Non-Goals

**Goals:**
- Thread header is a design-system header row: 48px from 600px with a mouse, title on the left ruler, Close on the right ruler, in line with the cog.
- A long bot name truncates without wrapping the row or hiding Close.
- The thread's messages start on the same ruler as its title.

**Non-Goals:**
- No change to the bot header, the thread composer, or Close's behaviour.
- No new design-system component or change to `PageHeader`.

## Decisions

- **Use `PageHeader` from `@terminay/design-system`** with Close as its only action. It is rule 15's "name and actions" row and already puts its last icon's ink on the ruler through `.tds-hd-actions > :last-child.tds-icon-button` and each icon's `--tds-ink-end`. Alternative: tune `.bots-thread__head` padding by hand. Rejected: it duplicates the `--tds-g`/`--tds-hit`/`--tds-ink-end` arithmetic and drifts when they change (ADR-0156: shared UI comes from one package).
- **Pass the bot's name inside the title, not as `note`.** The title is a flex line (`.bots-thread__title`): "Thread" is `flex: none` and the name is a `.tds-cut` span that shrinks, so the name takes the ellipsis in its own quiet style, "Thread" stays whole, and the row never wraps. A real space between them keeps the heading's accessible name "Thread <bot>". `note` is `flex: none` for short counts and would not truncate a 40-character name. Alternative: give `.tds-hd-note` truncation in the design system. Rejected: it changes every collection page's count for one caller.
- **Keep a `<header className="bots-thread__head">` wrapper** with only `flex: none`, so the column flex layout never shrinks it; the `.tds-hd` inside supplies height, padding and border.
- **Move the thread body's inset to `var(--tds-g)`** (`padding-inline` and `--bots-row-inset`), so the root message, divider and replies start on the title's ruler, as the chat transcript's `.bots-msgs` already does. The ruler is measured inside the panel's 1px divider (`border-left`), as the content box starts there.

No architectural or security boundary is crossed: renderer-only presentation.

## Risks / Trade-offs

- [The thread body is 6px wider-inset than before from 600px, 2px narrower below] → It matches the chat beside it; message text wraps a little earlier.
- [Under 600px with touch the `.tds-hd` row is 53px (44px hit + 4px block padding + border)] → That is the design system's phone header, the same as every other page header; the 48px contract is for 600px and up with a mouse.
- [The bots screens are always dark] → Light/dark screenshots show the header stays dark under a light system setting; there is no light thread header.
