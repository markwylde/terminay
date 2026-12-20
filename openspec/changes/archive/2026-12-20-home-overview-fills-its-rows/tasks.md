## 1. Reproduce

- [x] 1.1 Add a test to `e2e/home-overview.spec.ts` that finds the grid cells no widget covers and the lines the quick actions stand on, at 1280px and 390px, and attaches a screenshot of each. Verified by running it with `npm run test:e2e` on unchanged code and recording that it fails at 1280px on the empty cells beside Quick actions, Run history and Recordings and on the lone Settings line.

## 2. Shared parts

- [x] 2.1 Add `placeTiles`, `TileGrid` and `TileActions` in `packages/design-system/src/tiles.tsx`, with styles, exports and a kitchen sink entry listed in `e2e/design-system.spec.ts`. Verified by `packages/design-system/test/tiles.test.mjs`, tagged for "A tile grid has no holes", which checks the spec's scenarios and every arrangement of up to six tiles in one to five columns for holes, overlaps and order.
- [x] 2.2 Test both parts in a browser in `e2e/design-system.spec.ts`: the grid is placed again as its pane narrows, and five actions stand on one line, then on even lines. Tagged for "A tile grid has no holes" and "A tile's actions share their lines". Verified by `npm run test:e2e -- e2e/design-system.spec.ts`.
- [x] 2.3 Say in rule 23, its drawn guide and both copies of the `terminay-ui` skill that a grid of mixed tiles has no holes, and which parts to use. Verified by a test in `packages/design-system/test/rules.test.mjs`, tagged for "The rules say a grid of mixed tiles has no holes".

## 3. Home

- [x] 3.1 Draw the overview with `TileGrid` and Quick actions with `TileActions`, and remove the grid and flex styles they replace. Verified by the test from 1.1 passing through `npm run test:e2e`, tagged for "Home overview grid order" and "Quick actions leaves no button alone", and covering a window where Quick actions stays two columns wide.
- [x] 3.2 In the edit mode test, check that a widget set to wide spans two columns and that no cell is empty while editing. Verified by `npm run test:e2e -- e2e/home-overview.spec.ts`.

## 4. Check

- [x] 4.1 Sync the deltas into the main specs and remove "Home overview grid order" from `openspec/coverage-gaps.json`. Verified by `openspec validate --all` and `node scripts/spec-coverage.mjs`.
- [x] 4.2 Build the design system, then run lint, `npm run check:ui`, the typecheck, the design system's tests and the Home model tests. Verified by each exiting 0.
- [x] 4.3 Open the pull request with the before and after output and the screenshots inline, and read back every CI status on its head commit. Verified by every status being `success` or `skipped`.
