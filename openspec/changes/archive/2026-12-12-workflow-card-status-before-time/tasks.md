## 1. Reproduce

- [x] 1.1 Add a `workflows-home-ui` test that a Stack card shows its current steps before its time, and see it fail on unchanged code; verified by `node --test --test-force-exit --test-timeout=120000 --test-name-pattern='#1094' scripts/workflows-home-ui.test.mjs` failing with "status must come before the elapsed time"
- [x] 1.2 Add Home workflows end-to-end assertions for the order and the time's placement, and see them fail on unchanged code; verified by `npm run test:e2e -- e2e/home-workflows.spec.ts -g "Home shows every workflow"` failing on "Project · 10s elapsed · Implement"

## 2. Stack card

- [x] 2.1 Draw a Stack card's line as project, current steps, then time, with the time in its own span; verified by the 1.1 test passing for running, needs-you, not-started, finished and grouped cards, and the existing Stack tests in `scripts/workflows-home-ui.test.mjs` updated to the new order and passing in full
- [x] 2.2 Keep the time directly after the steps in the line's type and baseline, never shortened before the steps, grouped or not; verified by the Home workflows end-to-end test measuring the gap, font size, colour and text baseline, and a narrowed grouped card whose steps are cut while the time stays whole, with before and after screenshots via `npm run test:e2e`
- [x] 2.3 Keep the Workflows trailing edge; verified by `npm run test:e2e -- e2e/workflows-trailing-edge.spec.ts`

## 3. Checks

- [x] 3.1 Lint, typecheck and UI rules pass; verified by `npm run lint`, `npm run check:ui`, and `tsc` in the E2E image build (`build:app`)
- [x] 3.2 Validate the change; verified by `openspec validate workflow-card-status-before-time` with no warning and `openspec validate --all` with no failure that main does not already have
