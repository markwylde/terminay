## 1. Reproduce

- [x] 1.1 Add a kitchen-sink test to `e2e/design-system.spec.ts` that, in the `fields` and `card` entries, presses the drawn switch of a `SwitchRow` by its on-screen coordinates (`page.mouse.click` at its centre) twice, then its words, its detail and the blank space between words and switch, expecting each press to change it exactly once; presses the drawn switch and words of the unavailable `Sync` row, expecting no change (the kitchen sink backs `Sync` with state so a change would show) and the default cursor over its switch and words, measured on the element actually under the point after scrolling it into view; checks Space changes the row from the keyboard; and repeats the switch press at 390px under touch. Verified by running `npm run test:e2e -- e2e/design-system.spec.ts -g "switch row turns over once"` on unchanged code and recording the failure for the PR's Reproduction section.
- [x] 1.2 Add a test to `e2e/terminal.spec.ts` that opens the Edit terminal tab dialog, presses the drawn **Track activity** switch by its coordinates twice and its words once, expecting one change per press, and saves screenshots of the row. Verified by `npm run test:e2e -- e2e/terminal.spec.ts -g "Track activity switch itself"` failing on unchanged code.

## 2. Fix

- [x] 2.1 In `packages/design-system/src/styles.css`, make `.tds-switch` let pointer presses through (`pointer-events: none`), and give `.tds-row-press[aria-disabled="true"]` the default cursor. Verified by both tests above passing under `npm run test:e2e`.
- [x] 2.2 Check the standalone `Switch` still changes from a press on its drawn switch without opening its row. Verified by the existing `list-card` test in `e2e/design-system.spec.ts` passing in the same run, extended to press its drawn switch by coordinates.

## 3. Checks

- [x] 3.1 Run `npm run lint`, `npx tsc --noEmit`, `npm run typecheck --workspace @terminay/design-system`, the design-system package tests (`npm run test --workspace @terminay/design-system`), `npm run check:ui` and `npm run test:ui-adherence`. Verified by their output.
- [x] 3.2 `openspec validate switch-row-switch-press` passes and `openspec validate --all` reports no failure in this change. Verified by their output.
