## Context

The design-system redesign moved the start chooser, Home's empty state and the empty folder onto shared parts, each on its own: the chooser kept its two tiles (capped at 320px) above a full-width card, Home's empty state became a full-width card of rows, and the empty folder got a primary `Button` with a product-styled `kbd` inside. Rule 20 ("cap the width, keep the edge") puts prose and fields on the left ruler and lets cards take the pane's width; it never anticipated a page whose whole job is to offer a few starts.

Reference patterns: VS Code's welcome page (Start: New File, Open Folder; Recent: name and path, More) and Zed's launchpad (a few actions with icons and up to five recent projects) both centre one narrow column, list starts as compact rows rather than buttons, and show shortcuts at the row's end.

## Goals / Non-Goals

**Goals:**
- One shared launch layout for the three pages, so they look and work alike.
- The starts on every launch page are drawn one way: a row with a mark, a name, an optional second line, and an optional shortcut.
- A wide window shows the column centred at a readable width; a phone shows the same column on its 16px edge with no change of order.

**Non-Goals:**
- Any change to what a start does, the chooser's keyboard model, search, Show more, Forget, or the folder browser.
- Changing rule 20 for any other page. Cards elsewhere still take their pane's width.
- A light theme for these surfaces: they stay held dark.

## Decisions

1. **`Launch` is a shared part built on `Page`.** It is used in three places, so it belongs in `@terminay/design-system` with a kitchen sink entry. `Launch` renders a `Page` (so the `tds-page` container, its `--tds-g`/hang variables and `useWide` all apply, and Home and the chooser do not nest a second page) whose content is one `.tds-launch-column` (`data-tds-launch-column`) holding a heading (`h2`, kept so tests and screen readers still find "Start Project 1") with an optional aside under it, then its children. Props: `title`, `aside`, `label`, `data`, `className`, `children`.
2. **640px border box, centred, from 600px.** 640px is rule 20's measure. The column's border box is `min(100%, 640px)` with `margin-inline: auto`. From 600px of pane there is a fixed space above it, the token `--tds-launch-top` (48px), never a share of the window (rule 26). Under 600px of pane the column is the pane, on the 16px edge. It is not vertically centred: the recent list's length would move the starts.
3. **The column is the ruler.** Inside it, section titles, cards and rows are the shared ones, so rule 1's 24px edge and rule 4's 52px label line hold from the column's edge. The design-system requirement "One left edge at every width" and rules 1, 3 and 16 say so, and the kitchen sink's edge test measures a launch page from its column.
4. **What a page says sits on its card.** "A card holds more than fields" keeps text off the bare page, so the sentence is the card's first part (`EmptyState`), as Home's empty state already does. The chooser has no sentence; its heading and card names say enough.
5. **Starts are `Row`s in a `Form card`.** The chooser's two tiles become rows with a mark in the project's colour and a second line. Home's sections and Search are rows already. New terminal becomes a row whose value is the shortcut and whose second line is the worktree path for a linked folder. Rule 8: Home's sections open a page and end in a right chevron; Open a folder opens a window and Home directory and New terminal act at once, so they end in no mark. This makes the empty folder's start match the others and drops the filled blue button.
6. **`Row` gains `pressRef` and `disabled`.** The chooser focuses its first start when shown and makes both starts unavailable while a choice is committed; `Row` had no ref or disabled state on its press. `disabled` sets the press button's `disabled` and dims the row like `off`, without replacing its second line.
7. **`Shortcut` is shared, as `.tds-shortcut`.** Home's `home-empty__key` and the folder's `folder-empty__key` were two product copies of a key chip. One `Shortcut` replaces both. (`.tds-key` is already `KeyStrip`'s button class.) The requirement covers shortcuts at the end of a launch page's start; menus and the command bar keep theirs.
8. **No page header on a launch page.** The column's heading replaces it; a header bar above a centred column would sit on a different ruler.
9. **Rules, guide and skill.** Rule 20 gains the launch page; rule 41 says a launch page's starts are rows on a card; rules 1, 3 and 16 say the column is the edge and the pane. `guide.html` matches, its checklist line about the page edge names the launch column, and its exceptions table gains "A launch page centres one 640px column", as markwylde allowed in #808. The `terminay-ui` skill (both copies) gains "A place to start → `Launch`".

Boundaries: none crossed. This is renderer presentation inside the existing project/window boundary; no preload, IPC, server or protocol change.

## Risks / Trade-offs

- [A centred column moves its left edge when the window resizes, which rule 20 warns against] → Limited to launch pages, which have no list-detail and are seen briefly; recorded as an exception rather than silently.
- [Existing E2E selectors on the tiles] → Data hooks (`data-terminay-start-action`, `data-terminay-home-empty-section`, `data-terminay-folder-empty-new-terminal`) move onto the rows' press targets unchanged.
- [The kitchen sink's edge test measures every part from the page edge, and its list of entries is fixed] → It measures from `.tds-launch-column` where there is one, and the Launch entry is added to its list.
- [Unit tests read the chooser's source and CSS for the tiles] → `scripts/project-start-chooser-ui.test.mjs` is updated to the rows.
