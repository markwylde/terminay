## 1. Root

- [x] 1.1 Wrap the workspace in `DesignRoot` and `ConfirmProvider`; scope the package's element rules to its own parts; keep the app's global button rule off them. Verified by the kitchen sink spec (edges unchanged, every native control classed) and by before and after screenshots of unconverted screens.

## 2. Formatters

- [x] 2.1 Replace hand-written size, age and duration formatters under `src/`. Verified by the updated unit suites and typecheck.
- [x] 2.2 E2E expectations for the new wording. Verified by the E2E shards.

## 3. Confirmations

- [x] 3.1 `askConfirm` in the package with a fallback. Verified by its unit test.
- [x] 3.2 Eleven call sites use the shared dialog or the error banner. Verified by `npm run check:ui` reading 0 browser dialogs and by the confirmation E2E tests in Docker.

## 4. Finish

- [x] 4.1 Screenshots at phone and desktop of a confirmation and of changed wording, before and after. Verified by the pull request.
- [x] 4.2 `openspec validate --all`, lint, typecheck, every Gitea status green. Verified by the commit status.
