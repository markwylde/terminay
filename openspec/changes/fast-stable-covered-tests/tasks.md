## 1. Stability

- [ ] 1.1 Set Playwright `retries: 0` in every environment and update `scripts/e2e-container-contract.test.mjs`. Verified: the contract test passes and asserts zero retries.
- [ ] 1.2 Fix the bots `pick` race: the option listbox is gone when the option is clicked (≈60 occurrences in 80 runs). Verified: the bots suite passes in a CI run of `--repeat-each=5 --retries=0`.
- [ ] 1.3 Fix the bot banner flakes (banner not found; more than one banner visible). Verified: repeated CI run as in 1.2.
- [ ] 1.4 Fix the bot side-pane resize flake (remembered width 401 instead of 516). Verified: repeated CI run.
- [ ] 1.5 Fix server-desktop "phone width Show desktop" (label missing its address). Verified: repeated CI run.
- [ ] 1.6 Fix home-workflow-pull-request (count 1 instead of 0). Verified: repeated CI run.
- [ ] 1.7 Fix TUI mouse capture after held-session recovery (`mode=0`), file-viewer TypeScript diagnostics, linked-folders "pulling General", local Desktop diagnostics, hostile view, automations MCP schedule, and the remaining flaky tests found in the run history. Verified: repeated CI run for each.
- [ ] 1.8 Fix the script-test flakes #1099, #1101, #1154 and #1106. Verified: each file passes 20 consecutive bounded runs in CI.
- [ ] 1.9 Add the scheduled flake-hunt workflow. Verified: a dispatched run completes and lists failures, or succeeds.

## 2. Speed

- [ ] 2.1 Move shard-list validation and the Vite prebundle off the E2E image's critical path. Verified: image job execution time in CI.
- [ ] 2.2 Add the shard-budget contract test and raise the shard count until it passes. Verified: the test passes. Its fixture tests fail on an over-budget plan.
- [ ] 2.3 Split the archive producer from the AppImage producer, and split systemd restart from Desktop setup. Verified: the chain's execution time in CI, with every check still required.
- [ ] 2.4 Split or trim any other job whose execution exceeds about 240 s. Verified: per-job execution times in CI.
- [ ] 2.5 Add the critical-path report job. Verified: it prints the chain on this pull request's runs, and its unit test covers the over-budget warning.
- [ ] 2.6 Update `scripts/provider-portable-ci.test.mjs`, `scripts/ci-docs-only-gate.test.mjs`, `scripts/task20-ci-security.test.mjs` and the other workflow contract tests. Verified: they pass.

## 3. Coverage

- [ ] 3.1 Add `scripts/spec-coverage.mjs` and its test, and run it in the specification-checks job. Verified: fixture tests cover unknown tags, an unlisted gap and a stale gap entry.
- [ ] 3.2 Map existing tests to requirements with `@covers` tags, and write `openspec/coverage-gaps.json`. Verified: the checker passes.
- [ ] 3.3 Add tests for the most important uncovered requirements. Verified: their gap entries are removed and the checker passes.
- [ ] 3.4 Add the coverage rule to `openspec/config.yaml` tasks rules and to `AGENTS.md`. Verified: `openspec validate --all` passes.

## 4. Check

- [ ] 4.1 `npm run lint`, `openspec validate --all` and `openspec validate --all --archived`. Verified: exit 0.
- [ ] 4.2 Three consecutive pull-request CI runs on the final head are green with retries off, and the critical-path report is under 300 s on an idle runner host. Verified: statuses and report output recorded in the pull request.
