## 1. Reproduce

- [x] 1.1 Add an e2e test at phone width: a kept run terminal exists, a project is in front, the switcher lists no Automations project, and the terminal opened from Command Bar search comes to the front in Home and closes there. Also assert that the terminal has left the automation's list after it is closed. Verify: it fails on `main`'s code through `npm run test:e2e` for the reported reason.
- [x] 1.2 Add unit tests of the source split `App.tsx` uses: the switcher's rail, filter and Needs you leave out the automation space and another view's project, and the Tabs sources list both. Verify: they fail when the split returns the Tabs sources for the switcher.

## 2. Fix

- [x] 2.1 Build the window's sources and the Tabs sources separately and give the switcher the first; keep "N tabs open" counting the second. Verify: 1.1 and 1.2 pass.
- [x] 2.2 Select Home when an automation terminal is activated, and do nothing for one that has gone. Verify: 1.1's activation step passes.
- [x] 2.3 Route an elsewhere agent's activation to its terminal's row. Verify: a unit test of the resolution, for a found terminal, an external agent and a terminal that has gone, plus the shared `activateDashboardRow` path covered by 1.1.

## 3. Checks

- [x] 3.1 Run the workspace unit suites, type checks and Biome. Verify: all pass, or a failure is shown to exist on `main`.
- [x] 3.2 Run the automations, compact switcher and rail drawer e2e specs through `npm run test:e2e`. Verify: all pass.
- [x] 3.3 Sync the deltas into `openspec/specs/`. Verify: each modified requirement there matches its delta.
- [x] 3.4 Run `openspec validate --all`. Verify: this change passes and no change fails that does not fail on `main`.
