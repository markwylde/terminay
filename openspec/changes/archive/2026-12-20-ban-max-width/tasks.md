## 1. Reproduce

- [x] 1.1 Write the width-cap check and its test and run them on unchanged code. Verified by both failing with 270 places at `eb859a9d0`.

## 2. Rules and records

- [x] 2.1 Make rule 20 the ban and drop rule 23's stop, and remove the wording from every other rule, the visual guide and its drawings, and both copies of the `terminay-ui` skill. Replace the rules test that asserts the 640px launch column. Verified by `packages/design-system/test/rules.test.mjs`.
- [x] 2.2 Record ADR-0225 and index it, with what it supersedes. Verified by `openspec/adr/README.md` listing it.
- [x] 2.3 Correct the active changes that restate a removed cap. Verified by `openspec validate --all` and by searching `openspec/changes` for the old wording.

## 3. Remove the caps

- [x] 3.1 Design system and kitchen sink. Verified by the check and by `e2e/design-system.spec.ts`, which measures that a form, prose, a list, search and code end on the pane's trailing edge at 1440px.
- [x] 3.2 Launch pages. Verified by `e2e/launch-pages.spec.ts` at 390px and 1440px.
- [x] 3.3 App styles, dialogs, sidebars, tabs, app-window tabs and the hosts' pages. Verified by the check, `windowLayout.test.ts` and the E2E suite.
- [x] 3.8 A document fills its pane at every zoom level. Verified by `e2e/documentation-zoom.spec.ts`.
- [x] 3.4 Bot checklist, progress and files. Verified by a browser test measuring them against their message.
- [x] 3.5 Pictures shrink to fit and small ones keep their size, in messages, documents and pull requests. Verified by browser tests of both.
- [x] 3.6 Resizable panes have no maximum of their own, and a stored width over the old one is kept. Verified by their model tests and `e2e/workflow-panel-width.spec.ts`.
- [x] 3.7 Write every breakpoint as a range, and have `check:ui` count ranges. Verified by the check, the responsive tests and `scripts/ui-adherence/ui-adherence.test.mjs`.

## 4. Enforce

- [x] 4.1 Add the CI job, with a five-minute limit, and have `critical-path` wait for it. Verified by `scripts/ci-docs-only-gate.test.mjs`, `scripts/provider-portable-ci.test.mjs`, `scripts/ci-critical-path.test.mjs` and `scripts/script-test-reachability.test.mjs`.
- [x] 4.2 Sync the deltas into the main specs and rename the tags of the renamed requirement. Verified by `node scripts/spec-coverage.mjs`.

## 5. Checks

- [x] 5.1 `openspec validate --all`, `node scripts/spec-coverage.mjs`, `npm run check:ui`, lint, typecheck, unit, browser and E2E suites pass. Verified by their output.
- [x] 5.2 Before and after screenshots of each affected screen are in the pull request. Verified by opening it.
- [x] 5.3 Every pull-request status on the head SHA is `success` or `skipped`. Verified by reading back the combined commit status.
