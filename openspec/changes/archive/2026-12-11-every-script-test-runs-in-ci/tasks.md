## 1. Reproduce

- [x] 1.1 Add `scripts/script-test-reachability.mjs` and `scripts/script-test-reachability.test.mjs`. Verified: on unchanged main the contract test fails naming 258 files (257 plus itself); its fixture tests pass.
- [x] 1.2 Run the five tests named in the issue on unchanged main. Verified: task20-ci-security 3/29 fail, task20-desktop-security-audit 2/9, trusted-ipc-sender 2/3, spec-task-links 1/1, canonical-settings-frame-absence 1/1.

## 2. Triage the unreached tests

- [x] 2.1 Run every unreached script test under `timeout 180 node --test --test-force-exit --test-timeout=120000 --experimental-strip-types`, before and after `npm run build:workspaces`. Verified: per-file pass/fail list recorded for the pull request.
- [x] 2.2 Fix the five named guards; the three security guards are fixed, not deleted. Verified: all five pass.
- [x] 2.3 Fix each other failing guard whose contract still holds. Verified: each passes under the bounded command.
- [x] 2.4 Delete each failing guard that pins a superseded design, citing the superseding commit, ADR or covering test. Verified: no deleted file guarded a security boundary without an equivalent reached guard (reviewed against the list in the pull request).
- [x] 2.5 Quarantine each test that needs infrastructure a Linux pull-request job lacks, with the reason. Verified: the contract test passes.
- [x] 2.6 Where fixing a guard changed product code, run that code's own suites. Verified: they pass.

## 3. Wire them in

- [x] 3.1 Add `test:scripts`, `test:scripts:built` and `test:scripts:browser` to `package.json` with explicit file lists, and run them and `test:bots-ui` from `test:ci`. Verified: each exits 0 locally (6 s, 26 s, 9 s, 178 s); every `test:scripts` file passed in a copy of the worktree with no build output, so it needs no build.
- [x] 3.2 Add `script-tests` and `script-tests-built` jobs (unit gate scaffolding) and `script-tests-browser`, `script-tests-bots-1` and `script-tests-bots-2` jobs (run in the E2E image, which holds Chromium and the built application) to `.gitea/workflows/ci.yml`, each with `timeout-minutes: 5`. Verified: `provider-portable-ci.test.mjs`, `e2e-container-contract.test.mjs`, `ci-docs-only-gate.test.mjs` and `task20-ci-security.test.mjs` pass.
- [x] 3.3 Write `scripts/script-test-quarantine.json`. Verified: the reachability contract test passes.

## 4. Check

- [x] 4.1 `npm run lint`, `openspec validate --all` and `openspec validate --all --archived`. Verified: exit 0 and no warning for this change.
- [x] 4.2 Pull-request CI green. Verified: all 39 commit statuses on PR #1118 head 1fdd65e2 are success.
