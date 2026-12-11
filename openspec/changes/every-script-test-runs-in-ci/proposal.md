## Why

A guard that never runs protects nothing. A pull request can widen a CI token's scope or drop an IPC provenance check, the test written to catch exactly that is never executed, and every status is still green (issue #1072). On main, 257 of the 479 `scripts/**/*.test.mjs` files are run by no pull-request workflow, and a run of them shows 77 failing, among them the CI-security, desktop-security-audit and trusted-IPC-sender guards.

The technical cause: each script test is wired into CI by hand, through a `package.json` script or a workflow step, and nothing notices a file that is wired into neither.

## What Changes

- A contract test walks from every pull-request workflow's `run:` commands through `npm run`, `npm run --workspace`, `turbo run`, file globs, and the shell and Node runner files and Dockerfiles they name, and fails, listing them, when a `scripts/**/*.test.mjs` file is reached by none and is not in an explicit quarantine list.
- The quarantine list (`scripts/script-test-quarantine.json`) maps each held-back file to a reason. The contract test also fails on an entry without a reason, an entry for a file that does not exist, and an entry for a file CI already runs.
- Five new pull-request jobs run every script test not already run elsewhere: `script-tests` for those that need no build, `script-tests-built` for those that import workspace build output, and `script-tests-browser`, `script-tests-bots-1` and `script-tests-bots-2` for those that drive headless Chromium or need the built application, run in the E2E image. Each has a hard five-minute limit, lists its files explicitly, and fails when any file fails. `npm run test:ci` runs them all.
- Rotted guards are fixed where their contract still holds (the security guards among them), deleted where they pin a superseded design, and quarantined only where they need infrastructure a Linux pull-request job does not have (a packaged app, macOS, real agent CLIs). The pull request lists each deletion and quarantine with its reason.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `pull-request-ci`: adds "Every script test runs in pull-request CI or is quarantined", "Each quarantined script test has a reason" and "Script-test jobs are bounded and fail on any failure"; "Independent verification runs in separate jobs" counts the script-test jobs among the jobs that between them run `npm run test:ci`.

## Impact

- New `scripts/script-test-reachability.mjs`, its test, and `scripts/script-test-quarantine.json`.
- `package.json`: `test:scripts`, `test:scripts:built`, `test:scripts:browser`; `test:ci` runs them and `test:bots-ui`.
- `.gitea/workflows/ci.yml`: jobs `script-tests`, `script-tests-built`, `script-tests-browser`, `script-tests-bots-1` and `script-tests-bots-2`; `scripts/provider-portable-ci.test.mjs` and `scripts/e2e-container-contract.test.mjs` know them.
- Many `scripts/*.test.mjs` files fixed or deleted. No product behaviour change, except where a fixed guard exposed a real hole (listed in the pull request).
