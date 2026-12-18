## 1. Reproduce

- [x] 1.1 Add a test to `scripts/bots-ui.test.mjs`, tagged with both new `terminay-bots` requirements, that renders Settings › Bots with reason `not-installed` and the server's real `detail` at 1280 and 390 wide, and asserts the message is not repeated and ends in a full stop, and the Engine mark is not a bare dash. Verified by it failing on unchanged code for those reasons.
- [x] 1.2 Add `e2e/bots-no-engine.spec.ts`, tagged the same, which opens the real Settings window with no engine and asserts the same. Verified by it failing through `npm run test:e2e` on unchanged code.

## 2. Fix

- [x] 2.1 Move `ENGINE_REASON_TEXT` from `useBotEngine.ts` to `src/workspace/bots/botsModel.ts` behind `engineReasonText`, and add `engineChoiceNeeded` and `engineStatus`, covering every reason, no reason, and several engines with no choice. Verified by cases in `src/workspace/bots/botsModel.test.ts`: sentences ending in a full stop, none repeated, never Offline.
- [x] 2.2 `BotEngineSummary.tsx`: draw only `engineReasonText` in the card and the banner, `engineStatus` in the Engine row, the value as designed, and the banner's title when a choice is needed. Verified by 1.1 passing and by `scripts/bots-ui.test.mjs`: the per-reason cases send a non-empty `detail` and check the row, plus a chosen stopped engine, no reason, and several engines in the card and the banner.

## 3. Checks

- [x] 3.1 `npm run lint`, `npm run check:ui`, `npx tsc --noEmit`, `node --test --test-force-exit --test-timeout=120000 --experimental-strip-types src/workspace/bots/botsModel.test.ts scripts/e2e-shard-test-list.test.mjs`, and `npm run test:bots-ui` pass.
- [x] 3.2 Sync the deltas into `openspec/specs/terminay-bots/spec.md` and `openspec/specs/bot-container-engine/spec.md`, then `node scripts/spec-coverage.mjs` and `openspec validate --all` pass.
- [x] 3.3 `e2e/bots-no-engine.spec.ts` and the engine tests of `e2e/bots.spec.ts` pass under `npm run test:e2e`; screenshots at 1280 and 390 wide are reviewed against the design system rules.
