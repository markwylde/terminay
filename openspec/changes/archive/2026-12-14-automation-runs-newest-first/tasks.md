## 1. Reproduce

- [x] 1.1 Add a regression test to `packages/server-core/test/automation-mcp.test.mjs` that records five runs for one automation (run 1 failed, run 5 succeeded), asserts `list()` reports the succeeded run as `last_run` with its status, outcome and start time, and asserts `runs(id, 2)` returns `["run-5", "run-4"]`, tagged `// @covers mcp-server: Automation management tools`. Verify: after `cd packages/server-core && npm run build`, `node --test --test-force-exit --test-timeout=120000 test/automation-mcp.test.mjs` fails on unchanged code with `lastOutcome: 'failed'`, `lastStartedAt: '2026-09-27T12:01:00.000Z'` and `runIds: ['run-1', 'run-2']`; the command and output are kept for the pull request.

## 2. Implementation

- [x] 2.1 In `packages/server-core/src/automationService/mcp.ts`, read `last_run` from the newest end (`runLog.list(id).at(0)`) in `list()`. Verify: `cd packages/server-core && npm run build && node --test --test-force-exit --test-timeout=120000 test/automation-mcp.test.mjs` reports `lastOutcome: 'succeeded'`.
- [x] 2.2 In `packages/server-core/src/automationService/mcp.ts`, return the newest page newest first (`runLog.list(id).slice(0, page)`, no `.reverse()`) in `runs()`. Verify: the same command now returns `["run-5", "run-4"]`.
- [x] 2.3 Sync the delta into the main spec: replace the `Automation management tools` requirement block in `openspec/specs/mcp-server/spec.md` with the change's MODIFIED version, so `main` carries the new wording and scenario before the change is archived. Verify: `git diff openspec/specs/mcp-server/spec.md` shows only that requirement, and `openspec validate --all` passes.

## 3. Verification

- [x] 3.1 Run `cd packages/server-core && npm run build && node --test --test-force-exit --test-timeout=120000 test/automation-mcp.test.mjs`. Verify: every test passes, including the new one.
- [x] 3.2 Run the server MCP suites that cover this requirement: `cd apps/terminay-server && npm run build && node --test --test-force-exit --test-timeout=120000 test/mcp-app-gapfill.test.mjs test/mcp-permissions.test.mjs`. Verify: all pass, confirming nothing downstream relied on the old order. (`test/stdio.test.mjs` needs `dist/release-integrity.json`, written only by `build:postcompile`; it is exercised by CI's `test:ci`.)
- [x] 3.3 Run `npx turbo run build --filter=@terminay/server-core...` and `npx tsc --noEmit` for `packages/server-core`, plus `node scripts/spec-coverage.mjs`. Verify: build and type-check are clean and spec coverage reports no new gap for `mcp-server`.
- [x] 3.4 Run `openspec validate automation-runs-newest-first` and `openspec validate --all`. Verify: no error for this change.
- [x] 3.5 Run `npx biome lint packages/server-core/src/automationService/mcp.ts packages/server-core/test/automation-mcp.test.mjs`. Verify: clean.

## 4. Pull request

- [x] 4.1 Commit, push the branch to `origin` (Gitea) and open the pull request with `tea`, body containing `Closes #1058`, the OpenSpec change name, and a Reproduction section with the before (failing) and after (passing) test output. Do not merge. Verify: `tea pr list --repo markwylde/terminay` shows the pull request.
- [x] 4.2 Wait for CI with `~/work/terminay-bin/pr-wait-ci.sh` and fix failures until every status is `success` or `skipped`. Verify: the final non-empty status list, read back from Gitea, is green.
- [x] 4.3 After the maintainer merges, archive the change in its own pull request on `issue-1058-archive-automation-runs-newest-first` with `openspec archive automation-runs-newest-first --skip-specs` (task 2.3 already synced the spec into `main`), left for the maintainer to merge. Verify: `openspec validate --all --archived` passes.
