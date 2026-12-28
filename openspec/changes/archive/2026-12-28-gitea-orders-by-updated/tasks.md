## 1. Tests

- [x] 1.1 Regression test: an old item updated today is on page 1. Verify: it fails on unchanged code.
- [x] 1.2 Tests, tagged `@covers built-in-extensions: Gitea forge queries`: more than 500 matches (single and Involved), items sharing a second, an update between pages, UTC offsets, a server page cap. Verify: each asserts the full order with no repeats.
- [x] 1.3 Adjust the merged-filter test to the new paging. Verify: it passes.

## 2. Gitea source

- [x] 2.1 Read ahead and sort by `updated_at`, windowing with `since`/`before` above 500 items. Verify: 1.1 and 1.2 pass.
- [x] 2.2 Cursor records the last item returned, within 1,024 characters. Verify: paging tests end and pass `validateForgePage`.

- [x] 2.3 Drop the `mergeStreams` export and update the README. Verify: typecheck passes and README matches.

## 3. Checks

- [x] 3.1 `npm test -w terminay-gitea`, `npm run typecheck -w terminay-gitea`, lint, `openspec validate --all`, `node scripts/spec-coverage.mjs`. Verify: all exit 0.
