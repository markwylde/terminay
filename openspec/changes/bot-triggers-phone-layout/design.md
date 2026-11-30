## Context

`.bots-trigtable-wrap` is a size container. At 520px its rows become two-column
grids, but `table` and `tbody` keep table layout, so an anonymous table cell
sizes itself to the widest `nowrap` content and the wrapper's `overflow:
hidden` clips the rest. Cells then auto-place, so a row's columns depend on how
long its last-firing text is.

## Goals / Non-Goals

**Goals:**
- A Triggers page that reads well at 320-520px, with every control reachable.

**Non-Goals:**
- Changing the table above 520px, the editor sheet, the bot tab header, or what
  any control does.
- A different set of Coming up firings.
- The columns the table hides between 521px and 760px.

## Decisions

- **The page is the container.** `.bots-trigpage` becomes the named container
  `bot-triggers` so Coming up and the list switch together; the list's own
  container goes. A viewport query was rejected: a narrow pane has the same
  problem. The existing 520px and 760px thresholds stay.
- **One markup, CSS cards.** Cells gain stable class names and the card is a
  two-column grid: the status and switch share a line and every other cell
  spans the card, in `order`. Named areas were rejected because an undrawn
  line's row would keep its gaps; `table` and `tbody` become blocks so a card takes its
  width from the list. A second, card-only React tree was rejected because
  every row action and test hook would exist twice.
- **Closed by default.** Laying every field out per card fits a phone but is
  too much to read with several triggers. A card keeps what tells triggers
  apart and what can be acted on at a glance; details are one press away.
- **The details control shares the switch's cell**, so the table gains no
  column; wide pages hide it. Which card is open is panel state and is not
  saved. Pressing a card's name or body still opens the editor.
- **Labels are generated content** from a `data-label` attribute on the cell,
  so the table's cell text is unchanged. They replace the column headers that
  cards do not have.
- **Empty values collapse.** A Last checked or Next cell without a value is
  marked and not drawn in a card, rather than drawing a dash per line. Paused is a value.
- **Touch targets.** Card buttons grow to 36px; the 18px switch keeps its size
  and extends its hit area with a pseudo-element.

This is renderer presentation only and crosses no security or architectural
boundary.

## Risks / Trade-offs

- [Changing `display` on table elements can drop table semantics in some
  browsers] → A test asserts the rows stay in Chromium's accessibility tree;
  control names are unchanged.
- [Run now, Sessions and Delete take two presses on a phone] → Accepted for a
  list that can be scanned.

## Open Questions

None.
