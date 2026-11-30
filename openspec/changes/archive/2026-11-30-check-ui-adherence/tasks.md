## 1. Counts

- [x] 1.1 `scripts/ui-adherence/counts.mjs` with today's totals recorded, `npm run check:ui`, in `smoke`. Verified by unit tests for rising, falling, comments and tests, and by the recorded totals equalling the present ones.

## 2. Review

- [x] 2.1 `scripts/ui-adherence/review.mjs`: change selection, prompt, read-only reviewer, settled findings, report, comment, override. Verified by unit tests with a stand-in reviewer.
- [x] 2.2 A real review. Verified by running it on a planted change (seven violations found, each with its rule) and on two merged changes (one clean, one with findings on its new lines).

## 3. Workflow

- [x] 3.1 `.gitea/workflows/ui-adherence.yml`. Verified by a test of its token scope, pin and triggers, and the CI contract tests.
- [x] 3.2 The status on this pull request. Verified by "Check UI Adherence" reading back `success` with its comment posted, and by a pushed planted violation failing it before it is removed.

## 4. Finish

- [x] 4.1 Skill and docs name the check. Verified by the skill-copies test.
- [x] 4.2 `openspec validate --all`, lint, and every Gitea status green. Verified by the commit status.
