## 1. Reproduce

- [x] 1.1 Add the trailing-edge measurement to `measure` in `e2e/design-system.spec.ts`: a header's last action (a bare icon by its glyph's ink), each group's summary, and each card that reaches a card grid's content edge. Verified by running it through `npm run test:e2e` on unchanged code and seeing it fail on the card grid (8px).
- [x] 1.2 Add `e2e/workflows-trailing-edge.spec.ts`: Home's Workflows in Stack; Display, group summaries and the card's content, status and Steps end on one line. Verified by running it through `npm run test:e2e` on unchanged code and seeing it fail by 8px.

## 2. The rule

- [x] 2.1 Rule 3 in `packages/design-system/rules/1-layout.md` names the trailing parts and the even hang; its do and don't mention the right edge. Verified by reading, and by `packages/design-system/test/rules.test.mjs` (numbers and titles unchanged).
- [x] 2.2 Rule 3's text in `kitchen-sink/public/guide.html` matches. Verified by reading.
- [x] 2.3 The kitchen sink draws a trailing ruler beside the leading one (`kitchen-sink/main.tsx`), and its collection demo's group has a summary (`entries.tsx`). Verified by the design-system package tests and the kitchen sink test in 1.1 measuring the summary.

## 3. Fix

- [x] 3.1 From 600px `.tds-card` and `.tds-card-grid` are 8px in on both sides; comments say so. The settings card test expects 8px on the right. Verified by `e2e/design-system.spec.ts` passing.
- [x] 3.2 `WorkflowsHome.css` scrollers and rows (group headings pad 16px on both sides), `homeOverview.css` grid, `workspaceDashboard.css` board, lanes and projects, `bots.css` roster grid, `botPanels.css` composer and Triggers heading drop the extra 16px on the right. Verified by the test in 1.2 passing and after screenshots of Workflows.
- [x] 3.3 Search `src/` and `packages/design-system/src/` for `8px 16px`, four-value `padding` with 16px right and 8px left, and "16px short". Verified by the grep output in the PR description listing no remaining box insets.

## 4. Checks

- [x] 4.1 A test moves a card grid and a header one pixel off the trailing edge and the measurement catches both. Verified by that test passing.
- [x] 4.2 `openspec validate one-trailing-edge`, `npm run lint`, `npm run check:ui`, and the design-system package tests (after `npx turbo run build --filter=@terminay/design-system...`) pass. Verified by their output.
- [x] 4.4 Fold in the code review: measure `.tds-card` and every card grid for an even hang, icons by `--tds-ink-end` and only visible actions, the page's scroller as the reference, a settings card in the one-pixel test, guide captions, and Workflows grouped by project in Stack and in Columns as Rows. Verified by the local kitchen sink sweep and `npm run test:e2e` on `design-system` and `workflows-trailing-edge`.
- [x] 4.5 Workflows' Rows and the Tabs dashboard's lanes scroll under the header with an 8px scrollbar: keep a stable gutter in place of their right padding. Verified by `workflows-trailing-edge` (Rows) and `workspace-dashboard` passing through `npm run test:e2e`.
- [x] 4.3 The E2E specs covering these screens pass through `npm run test:e2e`: `design-system`, `workflows-trailing-edge`, `home-workflows`, `home-overview`, `workspace-dashboard`, `bots`. Verified by their output; the full suite runs in CI and every PR status is read back.
