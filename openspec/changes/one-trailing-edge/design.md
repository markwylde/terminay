## Context

Rule 1 sets one left edge: 16px under 600px and 24px from 600px. Rule 3 says every visible mark sits on it and that "The trailing edge matches". The kitchen sink test (`e2e/design-system.spec.ts`, `measure`) measures only leading edges, apart from a dialog's button row (rule 30).

From 600px a page header (`.tds-hd`) and a group heading (`.tds-group-head`) pad by `--tds-g` (24px) on both sides. Their last control therefore ends 24px from the pane's right. A trailing bare icon has a negative margin so that its glyph's ink, not its hit box, ends there.

Two shared parts break this from 600px:
- **`.tds-card`** (`Form card`, and the `CollectionBar` above a collection) has `margin-inline: 8px 16px`, a 1px border and 15px padding. Its words start 24px from the left and end 32px from the right.
- **`.tds-card-grid`** has `padding: 0 16px 0 8px` around cards with a 1px border and 15px padding, so its cards end their words in the same place.

The same "8px in and 16px short" was copied into these product surfaces:
- `WorkflowsHome.css`: `.workflows-home__scroller` and `.workflows-home__rows`, the two Columns layouts (`padding-inline: 8px 16px`). Their group headings restore only `padding-left: 16px`.
- `homeOverview.css`: `.home-overview__grid` (`padding-inline: 8px 16px`).
- `workspaceDashboard.css`: the board, lanes and projects add `padding-right: 16px` from 600px over their `0 8px` padding.
- `bots.css`: `.bots-agrid` (`padding: 12px 16px 24px 8px`).
- `botPanels.css`: `.bots-chatcol .bots-composer` (`padding-inline: 8px 16px`), and `.bots-trig__head` (`padding: 12px 16px 8px 0`, "the button ends where the card under it does").

Under 600px the shared parts and the Workflows tiles are bands from edge to edge with `--tds-g` padding. The Tabs dashboard and the bot composer have their own narrow layouts, and this change does not touch them.

## Goals / Non-Goals

**Goals:**
- From 600px, the trailing edge of every shared card's content lines up with the header's last control and every group's summary. The same holds wherever the shared inset was copied.
- Rule 3 says this plainly, and a test measures it so the next copy is caught.

**Non-Goals:**
- Changing the leading edge, any layout under 600px, or the cards' inner padding.
- The leading inset of the Tabs dashboard's columns (12px inside a box 8px in, so 21px), which is a separate leading-edge question. Only their box becomes symmetric here.
- Content that scrolls sideways on purpose, such as the Workflows Columns tiles and a row of tiles. Their first tile keeps the left edge, and their last ends where the scroll does. The scroller's trailing padding now matches its leading padding.
- Rows that rule 20 or rule 23 cap in width. They stop before the trailing edge by design. Rule 3's trailing parts are the ones that reach it.

## Decisions

1. **A box hangs the same distance past both edges.** The card and the grid sit 8px in on both sides. With 16px of card padding (a 15px pad plus a 1px border), the words end on the edge. The alternative was to keep 16px on the right and cut the card's right padding to 7px. Rejected, because the box would then hang 16px on the left and 8px on the right, which is exactly the asymmetry the issue shows.

2. **Strengthen rule 3 instead of adding rule 65.** Rule 3 already names the trailing edge, and code and reviews cite rule numbers (see `dialog-actions-end-on-the-verb`). The rule gains a paragraph that names the parts that end on the edge and the even hang. Its check stays `test`, which is now true for both edges.

3. **Measure what the rule names, the way the leading edge is measured.** The trailing reference is the right of the page's scroller (`.tds-page-in`, or the page, pane or launch column) less the edge, so a scrollbar that takes width is not counted as page. Checks:
   - A header's last visible action ends on the edge. A bare icon is measured by its glyph's ink, at its `--tds-ink-end` (1.7px for the sidebar toggle), like the leading check measures a back link by its chevron.
   - Each group's summary ends on the edge, or the heading's content box does when it has no summary.
   - Every settings card and every card grid hangs as far past the trailing edge as past the leading one.
   - A card whose box reaches the grid's content edge ends its content on the edge. When an auto-fill grid has fewer cards than columns, none reaches the end and none is checked.
   - A card grid, header or settings card moved one pixel is caught.

   The collection demo gains a group summary so the summary is measured. A Workflows E2E checks the issue's own screen in the app: Stack grouped by project, and Columns in Rows.

4. **Fix every copy, not only Workflows.** The issue says "possibly other pages", and the audit found the two shared parts plus five copies. The search covered both `padding-inline` and four-value `padding` shorthands. Each copy drops its extra 16px on the right. Where a heading sits above such cards, it pads both sides to the edge.

No security or architectural boundary is crossed. The change touches renderer CSS, the design-system package and tests only. It stays inside ADR 0186's shared collection frame, which keeps one geometry for `PageHeader`, `CollectionBar`, `GroupHead` and `CardGrid`.

## Risks / Trade-offs

- [Scrollbars take 8px of width] → The workspace styles `::-webkit-scrollbar` at 8px (`src/index.css`), so Chromium draws scrollbars that take layout width. A page's header and its cards share the page's scroller (`.tds-page-in`), so its scrollbar narrows them equally. The two scrollers nested under a header, Workflows' Rows and the Tabs dashboard's lanes, keep a stable 8px scrollbar gutter in place of their right padding. Their content then ends on the header's edge whether they scroll or not, and the Rows E2E measures it.
- [Another hand-rolled copy not in the audit] → The kitchen sink test now catches a copy in the shared parts. Rule 3's text names the trailing parts, and ADR 0174's UI review checks them on the running app.
- [The existing bots E2E checks the composer against the transcript (`composer - 40`)] → The composer grows 8px wider and still passes. The `bots` spec is in the E2E run.

## Migration Plan

This is renderer-only and ships with the workspace UI bundle. Rollback is a revert.

## Open Questions

None.
