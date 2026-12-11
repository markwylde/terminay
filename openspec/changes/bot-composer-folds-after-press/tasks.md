## 1. Reproduce

- [x] 1.1 Add a browser component test to `scripts/bots-ui.test.mjs` that opens the composer, presses a thread's reply bar, holds 120 ms, releases, and asserts the bar did not move while held, the thread opened, and the composer folded afterwards — verified failing on unchanged code with `timeout 400 node --test --test-force-exit --test-timeout=120000 --test-name-pattern="pressing a reply bar" scripts/bots-ui.test.mjs` ("reply bar moved from 580 to 659 while pressed"), after `npx turbo run build --filter=@terminay/design-system... --filter=@terminay/protocol...`

## 2. Fix

- [x] 2.1 `useAfterPress` (used by `BotComposer`'s blur): note the pointer whose press began in the current task, and defer the fold only for that pointer's press, then one more task — verified by the test in 1.1 passing
- [x] 2.2 End the press on that pointer's `pointerup`/`pointercancel` or buttonless `pointermove`, the window's own `blur`, `dragend`, or a five-second cap; cancel a pending fold on unmount — verified by the tests in 2.3
- [x] 2.3 Tests in the same file: a held press on the last reply above a thread's open reply box does not move it and the box folds after release; a cancelled press folds the box; Tab out of an open box folds it at once — verified by `timeout 400 node --test --test-force-exit --test-timeout=120000 --test-name-pattern="pressing a reply bar|cancelled press|Tab out" scripts/bots-ui.test.mjs`
- [x] 2.4 `e2e/bots.spec.ts`: the @mention case opens its thread with a 150 ms held click while the composer is open — verified by 3.3

## 3. Verification

- [ ] 3.1 The bots UI suites pass, run alone — verified by `timeout 2400 npm run test:bots-ui`
- [ ] 3.2 `npx tsc --noEmit -p tsconfig.json`, `npm run lint`, `npm run check:ui` and `openspec validate --all` pass
- [ ] 3.3 `bots` E2E cases pass — verified by `timeout 3600 npm run test:e2e -- e2e/bots.spec.ts`
- [ ] 3.4 Before/after screenshots of a held press on the reply bar are captured with `BOTS_UI_SCREENSHOTS=<dir>` on unchanged and changed code and attached inline to the pull request — verified by viewing the pull request
- [ ] 3.5 Every Gitea commit status on the pull request head SHA is `success` or `skipped` — verified by `~/work/terminay-bin/pr-wait-ci.sh <pr>` reading the statuses back
