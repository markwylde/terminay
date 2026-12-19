## 1. Reproduce

- [x] 1.1 Add a wording test to `scripts/extension-manager-harness-switches.test.mjs` and an icon test in `scripts/settings-category-icons.test.mjs`, tagged with the new requirements and listed in `package.json`. Verify: `node --test --test-force-exit --test-timeout=120000 <file>`, with workspace dependencies built, fails on unchanged code for the reasons in #1332.
- [x] 1.2 Add a test to `e2e/settings.spec.ts` for the icon and the install page's wording, with screenshots, and extend the install test with the review, button and completion wording. Verify: run through `npm run test:e2e` on unchanged code and record that it fails for the reasons in #1332.

## 2. Fix

- [x] 2.1 Give `extensions` a puzzle-piece icon in `src/components/settings/categoryIcons.tsx`. Verify: the icon test from 1.1 passes.
- [x] 2.2 Add `serverInSentence` in `src/components/ExtensionManager.tsx` and use it for every sentence there. Verify: the wording test from 1.1 passes for "This server", for another label, for the install and update reviews, and for both completion messages.
- [x] 2.3 Use it for the "Working on" message in `src/components/ExtensionSettingsSection.tsx`. Verify: the install test in `e2e/settings.spec.ts` sees "Working on this server…" during an install, and never "This server".

## 3. Verify

- [x] 3.1 Run the E2E tests from 1.2 again. Verify: `npm run test:e2e -- e2e/settings.spec.ts` passes, and screenshots show the wording at 1280 (dark and light) and 390, and the icon at 1280 and in the 390 category list.
- [x] 3.2 Sync the deltas into `openspec/specs/`. Verify: `openspec validate --all` and `node scripts/spec-coverage.mjs` pass.
- [x] 3.3 Run the static checks. Verify: `npm run lint`, `npx tsc --noEmit`, `npm run check:ui` and `npm run test:ui-adherence` pass.
- [ ] 3.4 Push the branch to `origin` and open the pull request with `tea`. Verify: every commit status on its head is `success` or `skipped`, and the "Review UI against the rules" review has no "Must fix" left. The change is archived in a pull request of its own after the merge.
