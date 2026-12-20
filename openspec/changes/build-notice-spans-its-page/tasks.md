## 1. Reproduce

- [x] 1.1 Add E2E tests in `e2e/bots.spec.ts` that measure the ready notice on a bot's page and on the Bots page at 1280 and 390px — verified by the tests failing on unchanged code for the reasons in #1324

## 2. Shared part

- [x] 2.1 `Banner` takes `onPress` and `pressData`, with `onDismiss` and `dismissData` only beside them — verified by `packages/design-system/test/states.test.mjs` (built first): role, name, order of controls
- [x] 2.2 Style a pressed banner: full width, one line, row height, whole-band target, hover and focus, chevron on the ruler — verified in a browser by `e2e/design-system.spec.ts` at 1280px with a mouse and 390px under touch
- [x] 2.3 Show it in the kitchen sink's States entry, with and without Dismiss and a mark, and measure banners in the ruler sweep — verified by `e2e/design-system.spec.ts`
- [x] 2.4 Name it in the `terminay-ui` skill's component table — verified by both copies of the skill being the same

## 3. Build notice

- [x] 3.1 `BuildBanner` uses `Banner` inside an unstyled wrapper; remove `.bots-build-banner` from `bots.css` — verified by the tests from 1.1 passing
- [x] 3.2 Measure the failed notice and the one in Settings › Bots — verified by `e2e/bots.spec.ts`
- [x] 3.3 Opening, dismissing and retiring the notice are unchanged — verified by the existing build notice tests in `e2e/bots.spec.ts`

## 4. Verification

- [x] 4.1 Sync the delta specs into `openspec/specs/` and tag each added requirement's tests — verified by `node scripts/spec-coverage.mjs`
- [x] 4.2 Lint, typecheck, design-system tests, `npm run check:ui` and `openspec validate --all` pass — verified by their exit codes
- [ ] 4.3 Before and after screenshots of a bot's page and the Bots page at 1280 and 390px are on the pull request — verified by reading the rendered description back
- [ ] 4.4 Every Gitea commit status on the pull request's head is `success` or `skipped` — verified by reading the statuses back
