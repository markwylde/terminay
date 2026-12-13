## Why

A green pull request does not yet mean the product works, and getting one takes too long.

- **A pass is not a pass.** Playwright retries every failed E2E test twice in CI. Over the 80 pull-request runs from 6 to 12 December 2026, 231 tests failed and then passed on a retry: about three per run, across 103 distinct tests. Most of these are races in the tests, a few in the product. Retries hide all of them. Script tests hang or flake as well (#1099, #1101, #1154, #1106).
- **Too slow.** From push to all-green, the queue-excluded critical path is 8 to 11 minutes. `changes → e2e-image → E2E shard` takes about 500–570 s, and `changes → linux-artifacts → standalone-systemd-restart` takes 440–690 s. The target is under 300 s with idle runners.
- **Coverage is unknown.** The main specifications hold 2,153 requirements. No test says which requirement it verifies, so nobody can tell which features have no test.

## What Changes

- **No retries.** E2E runs with `retries: 0` everywhere. Each known flaky test is fixed at its cause, whether in the test or in the product. A scheduled flake hunt runs the whole E2E suite several times on `main` without retries and lists every test that failed.
- **Script-test flakes fixed**: the session-holder hang (#1099), the WebSocket ping-flood timing (#1101), the bot-remember timing (#1154) and the SQLITE_BUSY lease race (#1106).
- **Under five minutes on the critical path.**
  - The per-commit E2E image does only the build. Shard-list validation and the Vite prebundle move off its path.
  - Shard count is sized so that each shard's estimated test time is at most 120 s. A contract test fails when the plan exceeds that.
  - The standalone archive is produced apart from the AppImage, and the systemd restart and Desktop setup checks run as separate jobs.
  - Any other job whose execution approaches the budget is split or trimmed.
  - A final CI job reports the run's queue-excluded critical path against 300 s.
- **Spec-to-test coverage.** A test declares the requirement it verifies with a `@covers <capability>: <Requirement>` comment. A checker in the specification-checks job fails when a tag names no requirement, and when a requirement has no test and is not listed in `openspec/coverage-gaps.json`. The gap list can only shrink: a listed requirement that gains a test must leave the list. Existing tests are mapped to requirements, and the most important gaps get new tests.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `pull-request-ci`:
  - Adds "E2E tests pass on the first attempt", "A scheduled flake hunt finds intermittent failures", "Every requirement names its tests or is a listed gap", "The coverage gap list only shrinks" and "CI reports its critical path".
  - Modifies "Balanced E2E shards" (shards sized by a per-shard budget, not a fixed eighteen) and "Reusable revision-matched verification artifacts" (separate archive and AppImage producers).

## Impact

- `playwright.config.ts`, `e2e/**` (flake fixes), product code where a flake is a real race.
- `.gitea/workflows/ci.yml`, a new scheduled flake-hunt workflow, `Dockerfile.e2e`, the shard planner and its contract tests.
- New `scripts/spec-coverage.mjs`, its test, and `openspec/coverage-gaps.json`. `@covers` comments across test files.
- `openspec/config.yaml`: the tasks rule asks that new requirements get tagged tests.
