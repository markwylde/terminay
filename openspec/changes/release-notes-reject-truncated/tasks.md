## 1. Reproduce the truncation

- [x] 1.1 Add a `release notes reject a truncated reply instead of publishing it` test to `scripts/release-notes-openrouter.test.mjs` whose mock reply has `finish_reason: 'length'` and still contains `##`/`###` headings. Verified by running `node --test --test-force-exit --test-timeout=120000 scripts/release-notes-openrouter.test.mjs` on the unchanged generator and seeing it fail with `Missing expected rejection`.
- [x] 1.2 Record the failing command and output for the pull request's "Reproduction" section. Verified by that command, output and result appearing in the pull-request description.

## 2. Reject unfinished replies

- [x] 2.1 In `scripts/release-notes-openrouter.mjs`, reject a completion whose `finish_reason` is not `stop` before the markdown-structure check. Verified by re-running 1.1's command and seeing the truncated test pass while the finished-completion test still passes.
- [x] 2.2 Raise `max_tokens` from 2_500 to 8_000. Verified by asserting the request body's `max_tokens` is `8000` in the existing HTTP-contract test.
- [x] 2.3 Update the mock responses in `scripts/release-notes-openrouter.test.mjs` and `scripts/forge-release.test.mjs` to report `finish_reason: 'stop'`. Verified by both suites passing.

## 3. Tests and spec coverage

- [x] 3.1 Tag the truncated test with `// @covers forge-release-distribution: Generated release notes`. Verified by `node scripts/spec-coverage.mjs` exiting clean.
- [x] 3.2 Add a `finished completion is accepted` test, tagged with the same requirement, covering the "Finished completion" scenario. Verified by the suite passing.
- [x] 3.3 Add a canonical-forge preflight test in `scripts/forge-release.test.mjs` whose mock returns `finish_reason: 'length'` and assert the script writes no `RELEASE.md`, covering the "Truncated completion" scenario end to end. Verified by that suite passing.
- [x] 3.4 Fold the modified requirement into `openspec/specs/forge-release-distribution/spec.md` so the `@covers` tag resolves. Verified by `node scripts/spec-coverage.mjs` and `openspec validate --all` exiting clean.

## 4. Verification

- [x] 4.1 Run `npm run test:release-config`, `node scripts/spec-coverage.mjs` and `openspec validate --all`. Verified by all three exiting clean.
- [x] 4.2 Open the pull request and read back the Gitea Actions statuses on the head SHA, fixing any failure until every status is `success` or `skipped`. Verified by the reported final status list.
- [x] 4.3 Note in the pull request that the published v6.15.0 GitHub release body still needs a manual repair. Verified by the pull-request description containing that note.

Archiving the change into `openspec/changes/archive/` is a separate post-merge pull request, as the repository's workflow requires; it is not a task here.
