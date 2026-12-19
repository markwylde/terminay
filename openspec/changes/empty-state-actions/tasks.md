## 1. Reproduce

- [x] 1.1 Add `e2e/empty-state-actions.spec.ts`: each empty page and widget in #1338 has exactly one action, by name, and Bots has exactly one New bot, at 1280 and 390px, with a screenshot of each. Verify: run through `npm run test:e2e` on unchanged code and record that it fails for the reasons in the issue.

## 2. Pages

- [x] 2.1 Workflows, wide and phone: the empty state opens Settings › Workflows. Verify: E2E passes, and `scripts/workflows-home-ui.test.mjs` asserts the action.
- [x] 2.2 Recordings in Home, wide and phone: the empty state opens Settings › Recording; search, count, updated time and Refresh are hidden while nothing is recorded; the server choice stays; the phone's View options holds only that choice. Verify: E2E passes, and a new `scripts/recordings-empty-state.test.mjs` renders the loading, failed, empty, no-match, cleared-search and two-server states, wide and phone, and a day of recordings.
- [x] 2.3 `e2e/recordings.spec.ts`: clearing a search that matched nothing keeps focus in the field, and its helper no longer needs Refresh on an empty timeline. Verify: the suite passes.
- [x] 2.4 Bots: no New bot in the wide empty card; in a compact workspace no Add in the header while there are no bots. Verify: E2E and `scripts/bots-ui.test.mjs` pass.

## 3. Home widgets

- [x] 3.1 Workflows opens Settings › Workflows and Run history opens Automations. Verify: E2E passes.

## 4. Verify

- [x] 4.1 Sync the delta specs into `openspec/specs/`, with a `@covers` tag for each added or modified requirement, and remove "Recordings screens are built from shared parts in cards" from `openspec/coverage-gaps.json`. Verify: `openspec validate --all` and `node scripts/spec-coverage.mjs` pass.
- [x] 4.2 Lint, typecheck, `npm run check:ui` and the affected unit and E2E suites pass; screenshots at 1280 and 390px are reviewed against the rules.
