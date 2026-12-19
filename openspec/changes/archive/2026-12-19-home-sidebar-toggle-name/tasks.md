## 1. Reproduce

- [x] 1.1 Add a test to `e2e/home-sidebar.spec.ts`, tagged `// @covers workspace-dashboard: Home sidebar toggle`, that finds the leading toggle by its place in the bar and asserts its accessible name and that `aria-pressed` follows the sidebar by click and by command. Verify: run through `npm run test:e2e` on unchanged code and record that it fails for the reason in #1334.

## 2. Home's toggle

- [x] 2.1 In `src/App.tsx`, render `SidebarToggle` (leading side, "Toggle Home sidebar", open while the Home sidebar shows) while Home is selected, with `tds-dark` on its box; leave the project's button as it is. Verify: the test from 1.1 passes, and `e2e/workspace-dashboard.spec.ts` still finds the toggle box beside the Home control.
- [x] 2.2 In `src/App.css`, fit the 32px toggle in the bar with a 14px icon, with no colour of its own. Verify: the 1280 screenshots, with a dark and a light system setting, show it aligned and legible, shown and hidden.
- [x] 2.3 Extend `e2e/home-sidebar.spec.ts`: the tooltip, the project's "Toggle folders" after leaving Home, a light icon under a light system setting, not pressed after Escape closes the drawer, no toggle on a compact workspace, and screenshots of Home with the sidebar shown and hidden at 1280 and 390 wide. Split its toggle helper into Home's and a project's. Verify: `npm run test:e2e -- e2e/home-sidebar.spec.ts e2e/workspace-dashboard.spec.ts` passes.

## 3. Verify

- [x] 3.1 Sync the delta into `openspec/specs/workspace-dashboard`. Verify: `openspec validate --all` and `node scripts/spec-coverage.mjs` pass.
- [x] 3.2 Run the static checks. Verify: `npm run lint`, `npx tsc --noEmit`, `npm run check:ui`, `npm run test:ui-adherence` and a bounded `node --test scripts/task16-app-feature-ownership.test.mjs` pass.
- [x] 3.3 Read back the pull request's CI statuses. Verify: `pr-wait-ci.sh` reports every status on the head commit as `success` or `skipped`. Result: #1356, all 55 statuses `success` on 3691292c3.
