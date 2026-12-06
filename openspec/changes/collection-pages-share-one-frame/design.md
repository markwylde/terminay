## Context

All of Home's collection pages already use `Page`, `PageHeader` and `Dark`, but each builds the part under the header differently:

- **Tabs** (`WorkspaceDashboard.tsx`) puts a List/Board/Projects switch and "Group by project" in the header. Under the search it has a card of summary chips.
- **Bots** (`BotsSection.tsx`) has `Search` and a `FilterStrip`, then a card grid. Beside it is a resizable rail it shares with bot tabs.
- **Workflows** (`WorkflowsHome.tsx`) has a `Form card` of search, multi-select status `Button`s, five `MenuButton`s and two switches. Its view lives in `terminay.workflowsHome.view.v1`. At 600px or less, a View options card replaces the bar. The page uses `panes`, so the horizontal columns scroll rather than the page.
- **Pull requests and Issues** (`ForgeHome.tsx`, `ForgeViews.tsx`) have a scope `FilterStrip`, State/Group/Account `ViewMenu`s and no text filter. Their rows sit in repo cards under `h3.forge-group__head`, beside a detail pane. Their preferences live in `terminay.forge.${kind}.view.v1`.
- The terminal's workflow bar (`WorkflowDrawer.tsx`) draws `WorkflowStrip` (a `done/total` count, `SmallMap` and words) and `MetroMap` from a `Workflow`. `MetroMap` holds its own `useNow` and its station selection, and is a fixed-width canvas.

The POC canvas the user reviewed settled these points:

- one frame for every page;
- Bots open in cards, Workflows in long cards, and Pull requests and Issues in lists, each switchable;
- Workflows Stack uses the tab's workflow bar, collapsed with expandable icons;
- the vertical Columns view stays.

Reviewing the first build, the user rejected the always-on search card and filter row ("why do they need to always be there if we're showing everything"). They asked for filters and search behind toggles, for Display to hold everything about drawing, and for the Bots page's container engine to move to Settings. They chose, from options put to them:

- one quiet header row: Search (a bare icon), Filter, Display, then the page's actions, as Linear does;
- status counts inside Filter, and in the header only what needs the user, as a link;
- the Bots rail dropped, its engine in Settings and a Banner on the page only when the engine is in trouble.

## Goals / Non-Goals

**Goals:**
- One frame on the five pages above, built from new shared parts.
- One view vocabulary, with the user's choice remembered per page.
- Workflows Stack and List views.
- Grid views for the forge pages and a List view for Bots.
- The forge text filter its spec already asks for.

**Non-Goals:**
- Automations and Recordings (single view, and already close to the frame).
- Phone (`*CompactPage`) layouts.
- A Board view outside Tabs.
- Making Tabs' summary chips filters.
- Anything fetched, or any server state.

## Decisions

1. **The shared parts go in `@terminay/design-system`** (ADR-0156):
   - `SearchToggle`: the bare Search `IconButton` for the header. It also opens on `/`, unless focus is in a field, a dialog or a terminal (`.xterm`), so it never takes a terminal's keys.
   - `FilterMenu`: a `Button` that opens `Popup kind="panel"` with `anchor` (ADR-0166) of `fieldset` groups. Each choice is a pressed-or-not button with a tick and its count. The button carries a badge of how many are on.
   - `DisplayMenu`: the same panel, with `views` (a `ViewSwitch`) as Layout first, then the page's `Choice`s and `SwitchRow`s.
   - `CollectionBar`: a card under the header with the open `Search` and one removable chip per filter that is on, plus Clear for two or more. It returns nothing when it has neither.
   - `CollectionCount`: the header `note`, the total, then an alert link that applies the matching filter.
   - `GroupHead`, `CardGrid` (`repeat(auto-fill, minmax(min(100%, 280px), 1fr))`, owning the cards' inset) and `CollectionCard`.

   `CollectionCard` uses the `Row` pattern: the title is the press button, and its own controls sit beside it, never inside it.
   - *Alternative:* keeping search and filters always on, in a card under the header, was built first and rejected by the user. It cost two rows on every page to say "showing everything".
   - *Alternative:* putting Filter or Display on `MenuButton` checked items was rejected. Choices would close on each press, and Display holds switches (rule 28).
   - *Alternative:* a single data-owning `CollectionPage` was rejected, because the pages' models differ too much.
2. **Every narrowing is a Filter group, and multi-select.** A page's old single-select strip (Bots' All/Working/Needs you/Stopped, the forge scopes) becomes a group where none on means all. Group and Sort move from the toolbar into Display. Counts appear only where they are known; the forge pages do not fetch per scope.
3. **View memory reuses each page's existing store:**
   - Tabs: its mode key.
   - Workflows: a `view` field in `WorkflowsHomeView`, so Reset view and "changed" cover it.
   - Forge: a `view` field in its preferences, one per kind.
   - Bots has none, so it gets `terminay.view.bots-section.v1` through `localViewState.ts`'s guarded read and write. Any read that throws or names an unknown view falls back to the default.
4. **List is rows.** List is `ColumnHeads` and `Row` (rules 22 and 23), never a `table`. Rule 23 changes so that things known by their picture open as tiles but may offer List as a view the user picks. The rule's markdown, `guide.html` and both skill copies change together, and `rules.test.mjs` checks they match.
5. **Workflows Stack reuses the bar.**
   - `WorkflowDrawer.tsx` exports `WorkflowStripSummary` (count, `SmallMap` and words) and `WorkflowMap` (`MetroMap` with `client` left undefined, so no step actions are offered).
   - The expanded map sits in an `overflow-x: auto` box, so only the card scrolls sideways.
   - Each expanded card keeps `MetroMap`'s own `useNow` timer. Only expanded cards have one, so this is acceptable.
   - Expansion is `useState` in `WorkflowsHome` and is never stored.
   - The page passes `panes` only in Columns. Stack and List scroll the page vertically.
6. **Narrow Workflows is unchanged.** Under 600px of its own width, the section keeps View options and shows Columns, whatever view is stored. That width is measured by `useCompact`, which is not `useCompactHome`.
7. **The forge text filter is client-side.** It runs over loaded items in `forgeModel.ts` (`filterForgeItems`) from transient state. The empty state says "No loaded … match" and keeps Load more.

**Boundaries:** none is crossed. Everything is renderer presentation state on the device, so server-owned workspace state, the Electron privilege boundary and the project/window and terminal-session boundaries are untouched. The Workflows Stack view reads the `SessionWorkflow` projection the section already renders, and issues no workflow commands.

## Risks / Trade-offs

- **[Risk]** Tests that target moved controls break: `workflows-home-ui.test.mjs`, `bots-ui.test.mjs`, `forge-ui.test.mjs`, the dashboard suites, and the e2e `home-workflow-title-open`, `dashboard-list-row-chips` and `linked-folders` specs. → **Mitigation:** keep the data attributes on the moved controls. Specs that assume Columns choose Columns first or seed the stored view. Update them in the same PR.
- **[Risk]** `MetroMap`'s width overflows a card. → **Mitigation:** the scroll box, checked at 960px.
- **[Risk]** The `FilterStrip` folds early inside the wrapping row. → **Mitigation:** the filters slot takes `flex: 1 1 auto` and the menus `flex: none`. A strip that still does not fit folds into a choice, which is allowed (rule 14).
- **[Trade-off]** Forge Grid is new UI the user did not review card by card. It is the generic card, so it stays consistent.

## Migration Plan

There is no data migration: new keys and fields default to each page's default view. Rollback is reverting the PR.

## Open Questions

None. In force and honoured: ADR-0040 (Home presentation stays on the device), ADR-0106 (forge sections pull), ADR-0128 (the workflow drawer's metro map), ADR-0156 and ADR-0166.
