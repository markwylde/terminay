## 1. Reproduce

- [x] 1.1 Add `e2e/home-tab-overflow.spec.ts` (1280px, every section open: no scrollbar, no cut tab, menu holds exactly the hidden tabs; reopening sections (including one in the menu) and New automation add no tab; a new tab in a full row is shown whole; widening the window empties the menu; screenshots at 1280/390, dark and light). Verify: run through `npm run test:e2e` on unchanged code and record that it fails for the reason in #1325.

## 2. Tab row never scrolls

- [x] 2.1 Add `src/workspace/homeTabStripFit.ts` (pure fit computation) with `src/workspace/homeTabStripFit.test.ts` tagged `// @covers workspace-dashboard: Home tab strip never scrolls`. Verify: bounded `node --test` passes.
- [x] 2.2 Home-scoped CSS in `src/workspace/homeView.css`: no scroller or scrollbar on Home's tab list; overflowed tabs hidden. Verify: E2E scrollbar assertions pass.
- [x] 2.3 Wire the fitter in `HomeWorkspace.tsx` (resize, child changes, scroll; reset `scrollLeft`; mark overflowed tabs; move a hidden active tab into the row). Verify: E2E overflow-menu choice passes.

## 3. No duplicate tabs

- [x] 3.1 New automation focuses the server's open blank draft; Duplicate and template starts still open their own. Verify: E2E "reopening ... New automation" passes.
- [x] 3.2 Update `e2e/home-tabs.spec.ts` "several drafts" to open the second draft with Duplicate, matching "Automation tabs" (Two drafts at once) and tag it with "New automation reuses its open draft". Verify: `npm run test:e2e -- e2e/home-tabs.spec.ts` passes.

## 4. Verify

- [x] 4.1 Sync the delta specs into `openspec/specs/workspace-dashboard` and `openspec/specs/automations` (spec-coverage reads the main specs). Verify: `openspec validate --all` and `node scripts/spec-coverage.mjs` pass.
- [x] 4.2 Lint, typecheck and the Home unit tests pass; the new E2E passes through `npm run test:e2e`, with before/after output and screenshots recorded for the PR.
- [x] 4.3 Pull request CI statuses all `success` or `skipped`: PR #1346, all success on 3bb22299c
