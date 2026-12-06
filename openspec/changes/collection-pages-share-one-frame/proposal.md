## Why

Home's list pages show collections of things, but each builds its header, search, filters and view controls differently:

- Workflows has six controls and two switches across two rows.
- Pull requests and Issues have scope chips and menus but no search.
- Bots has its own filter strip.
- Only Tabs lets you choose how items are laid out.

Moving between pages means re-learning where everything is, and you cannot see a page's items in another shape. One frame and one set of views gives every page a good default, and you can still switch to another shape.

## What Changes

**One frame on every wide collection page.** Tabs, Bots, Workflows, Pull requests and Issues share it, in this order:

- **Header:** the title, a count, an "Updated" time, Refresh or Reset view, and at most one primary action.
- **Search card:** the search field, with the **view switch** at its end.
- **Filter row:** filled quick filters, with counts when known, on the start side. The page's menus sit on the end side (Group, Sort, State, Account, Projects), then one **Display** panel. Display holds the drawing options as switches and choices, and opens joined to its button.
- **Group headings:** pages whose groups fold (Workflows, Pull requests, Issues) use one shared heading: a swatch, a kind, a name, a count and a fold control.

**One view vocabulary.** Views are named from one set: **List** (rows under column headings), **Grid** (cards), **Stack** (long full-width cards), **Columns** (tall side-by-side cards) and **Board** (status columns). Tabs keeps its **Projects** view too.

- Each page offers the views that suit it and opens in its default.
- Your choice is remembered per page on this device.
- A page with one view shows no switch.

**Per page:**

| Page | Views | Default |
|---|---|---|
| Tabs | List, Board, Projects | List |
| Bots | Grid, List | Grid |
| Workflows | Stack, Columns, List | Stack |
| Pull requests, Issues | List, Grid | List |

- **Tabs:** the view switch moves into the search card. "Group by project" moves to the filter row. The summary chips stay a summary.
- **Bots:** the List view is rows under headings, keeping the same actions.
- **Workflows:**
  - **Stack** shows each workflow with the workflow bar a terminal tab shows. Collapsed, it reads `done/total`, the small step map and the current steps. Expanded, it shows the full step map.
  - **Columns** is the tall card with the vertical step timeline.
  - **Display** holds Layout, Notes, Show finished and Narrow columns.
  - A narrow pane keeps today's View options layout and shows Columns.
- **Pull requests and Issues:** they also get the text filter that their spec already requires.

**Design-system rule 23.** Things known by their picture open as tiles. A page may also offer List as a view the user picks.

**Unchanged:** Automations, Recordings and the phone layouts (`*CompactPage`).

## Capabilities

### New Capabilities
- `collection-pages`: the shared frame for Home's collection pages: header, search card and view switch, filter row and Display panel, group headings, the view vocabulary, and per-page view memory on the device.

### Modified Capabilities
- `design-system`: the shared parts behind the frame (view switch, collection bar, display panel, group heading, card grid, collection card, and a header count), plus rule 23's allowance for an optional List view.
- `workspace-dashboard`:
  - Tabs' view switch and "Group by project" move into the frame.
  - Workflows gains its Stack, Columns and List views and a remembered view.
  - Workflows' group layout applies to Columns.
  - Its toolbar on a wide pane becomes the frame, with Display.
- `terminay-bots`: the Bots section offers Grid and List.
- `pull-requests-and-issues`: the sections offer List and Grid, have a working text filter, and use shared group headings.

## Impact

- **`packages/design-system`:** new parts, kitchen sink entries, rule 23 (its source, the guide and both skill copies), and the e2e entry list.
- **Pages:**
  - `src/workspace/WorkspaceDashboard.tsx`
  - `src/workspace/bots/BotsSection.tsx`
  - `src/workspace/workflows/WorkflowsHome.tsx`, with `workflowsHomeView.ts` and `WorkflowDrawer.tsx`, whose strip and map are exported for reuse
  - `src/forge/ForgeHome.tsx`, `ForgeViews.tsx` and `forgeModel.ts`
- **Storage:** view memory goes in localStorage on the device only. Nothing reaches server-owned state, and no privileged boundary is touched.
- **Tests:**
  - Node DOM and model suites: `test:workflow-ui`, `test:bots-ui`, `test:forge-ui` and the dashboard suites.
  - e2e suites for these pages, with new coverage for switching views.
