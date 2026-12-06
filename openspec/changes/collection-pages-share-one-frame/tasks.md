## 1. Shared parts and rules

- [x] 1.1 Add `ViewSwitch`, `CollectionBar`, `DisplayMenu` (anchored `Popup kind="panel"`), `GroupHead`, `CardGrid` (`minmax(min(100%, 280px), 1fr)`) and `CollectionCard` (title is the press; its own controls sit beside it) to `packages/design-system/src`, with tokens only, plus a `note` prop on `PageHeader`. Verify that `npx turbo run build --filter=@terminay/design-system...` succeeds.
- [x] 1.2 Add kitchen sink entries for each part and add them to `ENTRIES` in `e2e/design-system.spec.ts`. Verify with `npx turbo run test:ci --filter=@terminay/design-system` (coverage) and `npm run test:e2e -- e2e/design-system.spec.ts` (edges from 320 to 1440px).
- [x] 1.3 Update rule 23 so that things known by their picture open as tiles and may offer List as a chosen view. Change it in `rules/2-wide-windows.md`, `kitchen-sink/public/guide.html` and both `terminay-ui/SKILL.md` copies. Verify with `rules.test.mjs` in the design-system `test:ci`.

## 2. Workflows

- [x] 2.1 Export `WorkflowStripSummary` and `WorkflowMap` (no client, so no step actions) from `WorkflowDrawer.tsx`, leaving the drawer's own rendering unchanged. Verify that typecheck passes and `npm run test:workflow-ui` still passes the drawer tests.
- [x] 2.2 Add `view` (`stack` | `columns` | `list`, default `stack`) to `workflowsHomeView.ts`, with an unknown stored value falling back to the default and Reset view covering it. Verify in `scripts/workflows-home-model.test.mjs`.
- [x] 2.3 Build the wide toolbar as `CollectionBar`:
  - status buttons as the quick filters;
  - Projects, Group and Sort as menus;
  - Display holding Layout and Notes as choices and Show finished and Narrow columns as switches, dimmed with "Applies to Columns" off Columns.

  Keep the narrow View options path and the data attributes. Verify in `scripts/workflows-home-ui.test.mjs`.
- [x] 2.4 Render the Stack view (cards with the strip, a per-card expand to the map in a sideways scroll box, transient), Columns (existing, `panes` only here) and List (`ColumnHeads` + `Row`), and use `GroupHead` for groups. While narrow, show Columns. Verify in `workflows-home-ui.test.mjs`, then update `e2e/home-workflows.spec.ts`, `home-workflow-title-open.spec.ts` and `workflows-narrow.spec.ts`.

## 3. Tabs dashboard

- [x] 3.1 Put the dashboard's search into `CollectionBar`, with List, Board and Projects as its `ViewSwitch`. Move the summary chips into the filter row's start and "Group by project" to its end (Board only), keeping `data-terminay-dashboard-mode`. Verify with `scripts/workspace-dashboard-untracked-ui.test.mjs` and the e2e specs `workspace-dashboard`, `dashboard-list-row-chips` and `linked-folders`.

## 4. Bots

- [x] 4.1 Put Search and `FilterStrip` into `CollectionBar` with a Grid/List `ViewSwitch`, remembered in `terminay.view.bots-section.v1` through `localViewState.ts`. Add the List view (headings, rows, and a More menu holding Chat, Configure and Enable/Disable). Verify with `npm run test:bots-ui`, `scripts/local-view-state.test.mjs` and `e2e/bots.spec.ts`.

## 5. Pull requests and Issues

- [x] 5.1 Add `filterForgeItems` to `forgeModel.ts`, matching title, number, author, repository and labels case-insensitively, plus a `view` field in the preferences (`list` | `grid`). Verify in `src/forge/forgeModel.test.ts`.
- [x] 5.2 Move the search, scope, State, Group and Account into `CollectionBar` with List and Grid, and put the count in the header `note`. Use `GroupHead` (fold kept transient) and add the "No loaded … match" state with Clear filter. Verify with `npm run test:forge-ui` and `e2e/forge-pull-requests-and-issues.spec.ts`.
- [x] 5.3 Render Grid as `CollectionCard`s that select the item and open the detail pane. Verify with a new case in `forge-ui.test.mjs` and the e2e spec in 5.2.

## 6. Checks

- [x] 6.1 Run `npm run lint`, the typecheck and `npm run check:ui`, recording any fall with `--update`. Verify that each exits zero.
- [x] 6.2 Run `openspec validate --all`. Verify that it exits zero.
- [x] 6.3 Add e2e coverage that switches views on Bots, Workflows and Pull requests and checks a reload remembers the choice. Capture screenshots of each page at 960px. Verify with `npm run test:e2e` on the touched specs.

## 7. One quiet header (review of the first build)

- [x] 7.1 Replace `QuickFilters` and the always-on `CollectionBar` with `SearchToggle`, `FilterMenu`, `DisplayMenu` holding Layout (`views`), `CollectionCount` and a `CollectionBar` of the open search and filter chips that draws nothing when empty. Update the kitchen sink entry and `test/collection.test.mjs`. Verify with `npx turbo run test:ci --filter=@terminay/design-system`.
- [x] 7.2 Move Workflows' search, status and project filters, view switch, Group and Sort into the header's Search, Filter and Display, with "N needs you" in the count; the narrow page uses the same header. Verify with `npm run test:workflow-ui` and `e2e/home-workflows.spec.ts`.
- [x] 7.3 Do the same on Tabs (status counts move from the summary card into Filter) and on Pull requests and Issues (Scope, State and Account in Filter, one at a time; the repository a pane opened becomes a chip). Verify with `npm run test:forge-ui`, the dashboard suites, and the `workspace-dashboard`, `forge-pull-requests-and-issues` and `forge-account-filter` e2e specs.
- [x] 7.4 Drop the Bots rail: Needs you becomes a Filter choice, the header's link and the card's status link; the engine moves to a server-place Settings › Bots category; the page shows an engine Banner only when the engine or image needs attention. Verify with `npm run test:bots-ui` and the `bots` and `settings` e2e specs.
- [x] 7.5 Run lint, the typecheck, `check:ui`, `openspec validate`, and the touched e2e specs in Docker, and refresh the PR's screenshots.
