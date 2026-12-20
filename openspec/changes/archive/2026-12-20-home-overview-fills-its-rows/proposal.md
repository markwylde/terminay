## Why

At 1280px the Home overview has empty holes beside Quick actions and Run history, and Quick actions leaves Settings alone on a second line with half its card empty (#1341). Home is the first page a user sees, and it looks unfinished with the layout every user starts with.

The holes come from the grid's strict order. A widget that does not fit on the current row starts the next one, and nothing takes the cells it left behind.

## What Changes

- A widget grows into the cells beside it that the next widget could not use, so every row of the overview is full, the last one included. The stored order, sizes and focus order do not change.
- When the cells left over are between two tall widgets, the widget above them grows down instead.
- Quick actions' buttons share their lines evenly when they need more than one, so Settings is not left alone under a full line.
- Both behaviours are shared parts of the design system, `TileGrid` and `TileActions`, and rule 23 says that a grid of tiles of mixed sizes has no holes. Cards of one size (`CardGrid`) keep their own width on a short last row.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `design-system`: adds the tile grid that fills its rows and the line of actions that shares its lines.
- `workspace-dashboard`: the overview's grid leaves no empty cells, a wide widget spans at least two columns, and Quick actions leaves no button alone.

## Impact

- `packages/design-system`: new `src/tiles.tsx`, its styles, a kitchen sink entry, rule 23 and its drawn guide, both copies of the `terminay-ui` skill, and their tests (`test/tiles.test.mjs`, `test/rules.test.mjs`, `e2e/design-system.spec.ts`).
- `src/workspace`: `HomeOverview.tsx`, `homeOverviewWidgets.tsx`, `homeOverview.css`.
- `e2e/home-overview.spec.ts`, and `openspec/coverage-gaps.json`, which loses "Home overview grid order".
- No server, protocol or stored-setting change.
