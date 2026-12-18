## Context

Home's tabs live in a Dockview of their own (ADR-0040). Its tab row shares the `.workspace` chrome rules with project panel rows, including `.workspace .dv-tabs-container { overflow-x: auto !important }` in `src/App.css`. That rule makes the tab list a native scroller: once the tabs are wider than the row, Chromium draws a 10px horizontal scrollbar inside the 34px row, and Dockview's overflow menu (`∨ N`, which lists every tab not entirely inside the list's box) appears beside a row that also scrolls and shows half-cut tabs at both ends. Choosing a tab from that menu calls `scrollIntoView`, which scrolls the row further.

Sections already map to one tab id each (`section:<name>`), so reopening a section focuses its tab. New automation does not: each activation takes a fresh `draftId`, so every press adds a tab.

## Goals / Non-Goals

**Goals:**
- Every Home tab row (one per group when tabs are side by side) never scrolls or draws a scrollbar; it shows only whole tabs, the rest are in the overflow menu, and the tab in front is always in the row.
- New automation reuses that server's open blank draft.

**Non-Goals:**
- Project panel tab rows (rule 51 keeps them as they are).
- Restyling Dockview's overflow menu itself.
- Compact Home (below 600px), which draws no tab strip.

## Decisions

1. **Home-scoped CSS turns the scroller off.** Under `.home-tabs`, the tab list is `overflow: hidden` with its scrollbar suppressed, and Dockview's own scrollbar overlay is hidden. Scoping to `.home-tabs` leaves project rows untouched. *Alternative:* change the shared `.workspace` rule — rejected, it changes project rows, which rule 51 freezes.

2. **A small fitter keeps the row whole.** `src/workspace/homeTabStripFit.ts` holds a pure function that, given the list's box and each tab's box, returns which tabs fit whole and where the active tab should move. `HomeWorkspace` runs it, coalesced to one animation frame, whenever a Home tab list resizes, changes its children, or is scrolled (a capturing `scroll` listener on Home's root, since `scrollIntoView` scrolls even an `overflow: hidden` box). Each run resets the list's `scrollLeft` to 0 and marks every tab that does not fit whole with `data-terminay-home-tab-overflowed`, which CSS draws `visibility: hidden` — the tab keeps its layout box, so measurements are stable and Dockview's overflow test (geometry against the list's box) lists exactly those tabs in its menu. *Alternative:* `display: none` — rejected, it changes the geometry Dockview measures and makes the menu forget the tab.

3. **The tab in front is moved into the row, not scrolled to.** When the active tab of a group does not fit whole, the fitter moves its panel (Dockview `moveTo` within the same group) to the slot of the last tab that does fit, pushing that one into the menu; the next run re-checks and moves it one slot earlier if it is still too wide. This is what makes choosing from the menu, or opening a section whose tab is in the menu, bring the tab into the row. *Alternative:* move it to the start — rejected, it reorders the whole row on every pick.

4. **One blank draft per server.** `HomeWorkspace` remembers the draft id it opened for a blank New automation on each server; while that tab is open, New automation focuses it. A request carrying a form (Duplicate, a template start) always takes a fresh draft id, as before. The memory is in-renderer only; drafts are never restored (unchanged).

No security or architectural boundary is crossed: everything stays in Home's renderer-only tab host; no server, preload, or persisted state changes.

## Risks / Trade-offs

- [Dockview internals: class names `.dv-tabs-container`, `.dv-tab`, `.dv-scrollable`] → the fitter reads only DOM geometry and the chip's own `data-terminay-home-tab`; an E2E at 1280px asserts the observable contract, so an upgrade that renames them fails loudly.
- [Moving the active tab reorders the row] → it moves the fewest slots possible and only when the active tab is out of view, which matches what the menu implies.
- [Fitter feedback loop] → it only writes `scrollLeft`, a data attribute, and a move when the active tab is hidden; attribute writes don't trigger the child-list observer, and moves converge because the target slot only decreases.
