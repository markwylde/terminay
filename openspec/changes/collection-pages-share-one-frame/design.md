## Context

All of Home's collection pages already use `Page`, `PageHeader` and `Dark`, but each builds the part under the header differently:

- **Tabs** (`WorkspaceDashboard.tsx`) puts a List/Board/Projects switch and "Group by project" in the header. Under the search it has a card of summary chips.
- **Bots** (`BotsSection.tsx`) has `Search` and a `FilterStrip`, then a card grid. Beside it is a resizable rail it shares with bot tabs.
- **Workflows** (`WorkflowsHome.tsx`) has a `Form card` of search, multi-select status `Button`s, five `MenuButton`s and two switches. Its view lives in `terminay.workflowsHome.view.v1`. At 600px or less, a View options card replaces the bar. The page uses `panes`, so the horizontal columns scroll rather than the page.
- **Pull requests and Issues** (`ForgeHome.tsx`, `ForgeViews.tsx`) have a scope `FilterStrip`, State/Group/Account `ViewMenu`s and no text filter. Their rows sit in repo cards under `h3.forge-group__head`, beside a detail pane. Their preferences live in `terminay.forge.${kind}.view.v1`.
- The terminal's workflow bar (`WorkflowDrawer.tsx`) draws `WorkflowStrip` (a `done/total` count, `SmallMap` and words) and `MetroMap` from a `Workflow`. `MetroMap` holds its own `useNow` and its station selection, and is a fixed-width canvas.

The POC canvas the user reviewed settled these points:

- one frame for every page;
- filled quick filters, then Group, Sort and Display;
- Bots open in cards, Workflows in long cards, and Pull requests and Issues in lists, each switchable;
- Workflows Stack uses the tab's workflow bar, collapsed with expandable icons;
- the vertical Columns view stays.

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
- The Bots rail.
- A Board view outside Tabs.
- Making Tabs' summary chips filters.
- Anything fetched, or any server state.

## Decisions

1. **The shared parts go in `@terminay/design-system`** (ADR-0156):
   - `ViewSwitch`: a `fieldset` of `Button pressed`, each with a label and an icon.
   - `CollectionBar`: a `Form card`. Its first part is `Search` plus the optional `ViewSwitch`, at the search's trailing edge, so the search keeps the card's top corners. Its second part (`filters` at the start, `menus` at the end, wrapping) is drawn only when either slot is filled.
   - `DisplayMenu`: a `Button` that opens `Popup kind="panel"` with `anchor` (ADR-0166), holding `SwitchRow`s and `Choice`s.
   - `GroupHead`, `CardGrid` (`repeat(auto-fill, minmax(min(100%, 280px), 1fr))`) and `CollectionCard`.
   - A `note` on `PageHeader`.

   `CollectionCard` uses the `Row` pattern: the title is the press button, and its own controls sit beside it, never inside it.
   - *Alternative:* putting Display on `MenuButton` checked items was rejected. Toggles would be `menuitemradio` and would close on each press (rule 28 wants switches).
   - *Alternative:* a single data-owning `CollectionPage` was rejected, because the pages' models differ too much.
2. **Quick filters are a slot.** Bots and the forge pages pass `FilterStrip`, which is single-select. Workflows passes its existing multi-select pressed buttons. Tabs passes its summary. Counts appear only where they are known; the forge pages do not fetch per scope.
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
