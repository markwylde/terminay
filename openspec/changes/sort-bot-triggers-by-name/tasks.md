## 1. Reproduce

- [x] 1.1 Add a server-core test that creates triggers `alpha`, `Bravo`, `charlie`, `delta`, switches `alpha` off and on, and asserts the listed order never changes; run it on unchanged code and record that it fails because `alpha` moves to the end. Verified: `npx turbo run build --filter=@terminay/server-core...` then, in `packages/server-core`, `node --import ../../scripts/test-exit-watchdog.mjs --test --test-force-exit --test-timeout=120000 --test-name-pattern='never moves it' test/bot-triggers.test.mjs` fails with `[ 'Bravo', 'charlie', 'delta', 'alpha' ]`.

## 2. Shared order

- [x] 2.1 Add `compareBotTriggers` to `packages/protocol/src/bots.ts` (module-level `Intl.Collator('en', { sensitivity: 'accent', numeric: true })` on name, then id by code unit) and export it. Verified: `npm run build --workspace @terminay/protocol` exits 0.
- [x] 2.2 Add and export `sortedTriggers` in `src/workspace/bots/triggersModel.ts`, returning a new array ordered by `compareBotTriggers`. Verified by 2.3.
- [x] 2.3 Add a `triggersModel.test.ts` case tagged `// @covers bot-triggers: Triggers are listed by name` that feeds `sortedTriggers` unsorted input with mixed case, numbers, an accent and two names equal but for case, and asserts the order and that the input is not mutated. Verified: `npm run test:workspace-models` passes.

## 3. Server and UI

- [x] 3.1 Sort `BotTriggers.list()` with `compareBotTriggers`; leave the runtime tools' id sort. Verified: after `npx turbo run build --filter=@terminay/server-core...`, the 1.1 test passes, plus new server-core cases asserting `charlie`, `Bravo`, `alpha` list as `alpha`, `Bravo`, `charlie`; an edit without rename keeps position; a rename moves to its new place; names equal but for case list in id order across a toggle.
- [x] 3.2 Render the Triggers tab's rows and cards through `sortedTriggers`. Verified: a `scripts/bots-ui.test.mjs` case whose fake server sends triggers out of name order asserts the rendered rows are in name order (it fails with the sort removed), plus 4.1.

## 4. End to end and spec sync

- [x] 4.1 In `e2e/bots.spec.ts`, add a test tagged `// @covers bot-triggers: Triggers are listed by name` that creates three triggers out of name order, asserts name order, toggles the first off and on, and asserts the order is unchanged after each, with screenshots before and after the toggle. Verified: `npm run test:e2e -- e2e/bots.spec.ts --grep "listed by name"` passes.
- [x] 4.2 Sync the delta into `openspec/specs/bot-triggers/spec.md`. Verified: `openspec validate --all` and `node scripts/spec-coverage.mjs` exit 0.
- [x] 4.3 Run `npm run smoke` (build, lint and typecheck gate), `npm run test:workspace-models`, and the server-core trigger suite. Verified: all exit 0.
