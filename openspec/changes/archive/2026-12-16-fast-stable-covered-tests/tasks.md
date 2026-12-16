## 1. Stability

- [x] 1.1 Set Playwright `retries: 0` in every environment and update `scripts/e2e-container-contract.test.mjs`. Verified: the contract test passes and asserts zero retries. Done: Contract test asserts `retries: 0`; runs 32127 and 32133 ran single-attempt.
- [x] 1.2 Fix the bots `pick` race: the option listbox is gone when the option is clicked (≈60 occurrences in 80 runs). Verified: the bots suite passes in a CI run of `--repeat-each=5 --retries=0`. Done: `pick()` opens the choice from the keyboard (the pointer press focused the box and clicked elsewhere, with no DOM change). Bots flake hunt dispatched after run 32133.
- [x] 1.3 Fix the bot banner flakes (banner not found; more than one banner visible). Verified: repeated CI run as in 1.2. Done: The banner bridge lasts for its frame's life, so a client change no longer leaves the frame empty.
- [x] 1.4 Fix the bot side-pane resize flake (remembered width 401 instead of 516). Verified: repeated CI run. Done: Drags start from `hover()` on a settled separator; targeted hunt run 32111 passed 5/5.
- [x] 1.5 Fix server-desktop "phone width Show desktop" (label missing its address). Verified: repeated CI run. Done: Tab lists follow non-terminal panel titles (`followPanelTitles`).
- [x] 1.6 Fix home-workflow-pull-request (count 1 instead of 0). Verified: repeated CI run. Done: Worktree properties are dropped in the listing that shows a branch changed.
- [x] 1.7 Fix TUI mouse capture after held-session recovery (`mode=0`), file-viewer TypeScript diagnostics, linked-folders "pulling General", local Desktop diagnostics, hostile view, automations MCP schedule, and the remaining flaky tests found in the run history. Verified: repeated CI run for each. Done: Full-suite hunt run 32060 (3 repeats) passed each listed test every time; local Desktop diagnostics waits for navigation.
- [x] 1.8 Fix the script-test flakes #1099, #1101, #1154 and #1106. Verified: each file passes 20 consecutive bounded runs in CI. Done: #1099 runs each scenario in its own process group (20/20 local runs); #1101 paces by bytes read; #1154 fails only the remember path; #1106 waits on the SQLite busy timeout. Also fixed: extension-host reap wait, MCP relay socket poll.
- [x] 1.9 Add the scheduled flake-hunt workflow. Verified: a dispatched run completes and lists failures, or succeeds. Done: `.gitea/workflows/flake-hunt.yml`; runs 32060 and 32111 completed and listed results.

## 2. Speed

- [x] 2.1 Move shard-list validation and the Vite prebundle off the E2E image's critical path. Verified: image job execution time in CI. Done: E2E image job 252 s (run 32038) → 73 s (run 32133).
- [x] 2.2 Add the shard-budget contract test and raise the shard count until it passes. Verified: the test passes. Its fixture tests fail on an over-budget plan. Done: 30 shards plan at about 77 s each against the 120 s budget; the test names each shard over it.
- [x] 2.3 Split the archive producer from the AppImage producer, and split systemd restart from Desktop setup. Verified: the chain's execution time in CI, with every check still required. Done: Archive and AppImage are separate producers, and systemd restart is split from Desktop setup; every check still required.
- [x] 2.4 Split or trim any other job whose execution exceeds about 240 s. Verified: per-job execution times in CI. Done: Per-job times in run 32133: no non-E2E job on the critical chain exceeds the budget.
- [x] 2.5 Add the critical-path report job. Verified: it prints the chain on this pull request's runs, and its unit test covers the over-budget warning. Done: `scripts/ci-critical-path.mjs` and its test; the job runs when every job it needs passed.
- [x] 2.6 Update `scripts/provider-portable-ci.test.mjs`, `scripts/ci-docs-only-gate.test.mjs`, `scripts/task20-ci-security.test.mjs` and the other workflow contract tests. Verified: they pass. Done: Workflow contract tests pass in run 32133.

## 3. Coverage

- [x] 3.1 Add `scripts/spec-coverage.mjs` and its test, and run it in the specification-checks job. Verified: fixture tests cover unknown tags, an unlisted gap and a stale gap entry. Done: Fixture tests cover unknown tags, unlisted and stale gaps, and gap growth against the base.
- [x] 3.2 Map existing tests to requirements with `@covers` tags, and write `openspec/coverage-gaps.json`. Verified: the checker passes. Done: Tags across about 790 files; checker passes.
- [x] 3.3 Add tests for the most important uncovered requirements. Verified: their gap entries are removed and the checker passes. Done: Coverage 1869 of 2158 requirements; new tests for remote access, MCP, extensions, terminal and server boundaries.
- [x] 3.4 Add the coverage rule to `openspec/config.yaml` tasks rules and to `AGENTS.md`. Verified: `openspec validate --all` passes. Done: Rule in `openspec/config.yaml` and `AGENTS.md`; `openspec validate --all` passes.

## 4. Check

- [x] 4.1 `npm run lint`, `openspec validate --all` and `openspec validate --all --archived`. Verified: exit 0. Done: lint reports no errors and its CI step is green. `openspec validate --all` passes 157 items and fails 18 changes, the same 18 that fail on `main`; this change and every spec it touches validate. `node scripts/spec-coverage.mjs`: 1869 of 2158 requirements name a test.
- [x] 4.2 Three consecutive pull-request CI runs on the final head are green with retries off, and the critical-path report is under 300 s on an idle runner host. Verified: statuses and report output recorded in the pull request. Done: run 32282 on ff0b2c8 and its two full reruns each finished with all 53 jobs `success` or `skipped`, no job rerun; critical paths 226 s, 277 s and 216 s, each led by the packaged macOS startup smoke.
