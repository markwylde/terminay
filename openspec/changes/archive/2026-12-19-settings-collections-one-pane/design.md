## Context

`SharedSettingsRouteBody` draws Settings as a design-system `SidebarPage`. A collection category hands it `SettingsCategoryParts` (`list`, `detail`, `detailTitle`, `detailActions`). From `SETTINGS_LIST_WIDTH + SETTINGS_DETAIL_MIN_WIDTH` of room the shell lays the list column and the detail side by side inside the page pane (`data-settings-layout="columns"`), each with its own header band; below that it already shows one at a time with a narrow-stage machine (`sidebar` / `list` / `detail`) and a back link through `SidebarPage`'s `inside`. Each category also draws its own empty message in the list (`emptyNote`, the macro library's "No workflows yet.") and another in the detail, and puts its add button in the list column's header band. ADR-0075 rule 2 fixed the three-pane presentation.

The stage is held by `SettingsWindow` (`narrowStage`) because each collection draws the shell through its own parent.

## Goals / Non-Goals

**Goals:**
- One level at a time for every collection at every width (rules 10, 22).
- One whole-section empty state when a collection is empty (rule 42).
- The add action and an item's controls in the page header.
- A single shell change that every collection inherits, so a future collection cannot reintroduce a third pane.

**Non-Goals:**
- Changing what a list or an item shows, its data, or its save model.
- Collections outside Settings (bots' memories and sessions, Pull requests) — they have no sidebar beside them.
- Remote access, which has no list (its `exposure` part draws a page).

## Decisions

1. **The shell drops the columns layout; the stage machine runs at every width.** `columns` goes; `insideItem` becomes `hasList && stage === 'detail'` regardless of width, so `SidebarPage`'s `inside` draws the back link (named by the category's label) and the item's title in the page header. `data-settings-layout` is `narrow` below the page's wide width and `page` above it; `data-settings-stage` is set whenever a collection or a narrow page is shown. *Alternative:* switch the categories to `ListDetail` — rejected: `ListDetail` puts list and detail side by side from 600px, which is the third pane again inside Settings.

2. **Entering a category shows its list.** The shell's place selection already sets `list`; `SettingsWindow` no longer forces `detail` when a URL names only a section (it uses `list`, which the shell turns into `detail` for a category without a list). A URL, command or search result naming an item still sets `detail`. Connect a server keeps `detail` so its pair form opens.

3. **`SettingsCategoryParts` gains `listActions` and `empty`.** `listActions` is drawn in the page header while the list is shown; `detailActions` while an item is shown. `empty`, when present, replaces the list as the whole section while the list stage is shown; it is an `EmptyState` in a `Form card`, so no empty message sits on the bare page. The status line stays beside either. The list column loses its header band (the page header names the category); `SettingsListColumn` keeps its accessible name. The detail loses its header band too. The shell's own stage, for a caller that does not hold one, starts on `list`; a category without a list draws its page on the `list` stage, so a collection entered while its data is on its way (connecting, a search being cleared, a place switch) still opens on its list instead of an item.

   Macros and Workflows can be changed from the list (reordering, categories), so their `listActions` add the unsaved state, Save and Discard while there are unsaved changes. Load and save errors, and Servers' notices and Extensions' error banner, are drawn above the list as well as above the item.

   `useSettingsShellNavigation()` gains `showList()`: deleting the open macro or workflow, forgetting the open server (a revoked server stays, marked revoked), and cancelling or finishing Add server return to the list; a category also reports `itemOpen: false` when its open item is gone any other way (discarded, uninstalled, changed elsewhere), and the shell shows the list (or to the empty state when it is now empty).

   Rows in `SettingsListSections` and the macro library end in the "next" chevron, since each opens a page (rule 8).

4. **The add action opens its item.** Each add button calls the shell's `showDetail()` after creating, as today. Extensions' "Install extension…" stops being a list row and becomes the header action, opening the install page.

5. **The empty state carries no button of its own.** Rule 41 asks for one action; it is the header's add action, which the empty sentence names ("Create one with New workflow."), as the issue asks. Repeating it as a second button would put two identical buttons on one screen. The empty state shows only when the collection is loaded and holds no item and no category; a filter that matches nothing keeps the list and its filter.

6. **The list fills the section.** `.settings-list-column` takes the pane's width; its rows are design-system rows that hold the edge.

Boundaries: none crossed. This is renderer layout only; data, preload and server authority are unchanged.

## Risks / Trade-offs

- [Comparing items costs a back press each] → Accepted by rule 22; the list keeps its filter and selection, so returning lands where you were.
- [Macros/Workflows keep unsaved edits when going back to the list] → The change set already lives in the editor owned by `SettingsWindow`, and unsaved items are marked in the list.
- [Existing E2E tests assume `columns` and header bands] → Update them in the same change.

## Migration Plan

Ship as one renderer change; rollback is a revert. No stored state changes.

## Open Questions

None. ADR-0219 supersedes ADR-0075 rule 2 ("sidebar, list column, and detail").
