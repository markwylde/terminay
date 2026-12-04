## 1. Reproduce

- [x] 1.1 Add `e2e/home-workflow-title-open.spec.ts`. It shows that a column has no separate Open button, that its heading spans the header's full content width, and that the heading opens the terminal by mouse and by keyboard. Run it on unchanged code and confirm it fails because the Open button is there. Verified by `npm run test:e2e -- e2e/home-workflow-title-open.spec.ts` failing before the fix.

## 2. Column heading

- [x] 2.1 Remove the Open button and draw the label as a quiet `Button` that opens the terminal. The label comes first in its spoken name, it is touch-sized while narrow, and it carries `data-workflows-home-open`. Verified by the reproduction test passing.
- [x] 2.2 Update `scripts/workflows-home-ui.test.mjs` for the heading's markup and name, including an untitled workflow and an unrestorable column. Verified by `npm run test:workflow-ui`.
- [x] 2.3 Confirm `e2e/home-workflows.spec.ts` still opens terminals through `data-workflows-home-open`, now on the heading. Verified by `npm run test:e2e -- e2e/home-workflows.spec.ts`. The heading's height and its touch-sized hit area while narrow are checked by the reproduction test.
- [x] 2.4 Capture before and after screenshots of a column. Verified by the screenshots attached to the pull request.

## 3. Checks

- [x] 3.1 Lint, typecheck, and UI adherence. Verified by `npm run lint`, `npx tsc --noEmit -p tsconfig.json`, and `npm run check:ui` passing.
- [x] 3.2 Validate the change. Verified by `openspec validate --all`.
- [x] 3.3 Read back the pull request's Gitea commit statuses. Verified by every status being `success` or `skipped`.
