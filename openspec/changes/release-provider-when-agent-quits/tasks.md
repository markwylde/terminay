## 1. Reproduce

- [x] 1.1 Failing bridge test: agent quits, then a busy command and a BEL (verified: fails with status idle, attention false)

## 2. Fix

- [x] 2.1 Reducer and service `releaseProvider` accept `agentGone` (verified by the unseen-result, unfinished and raw-output tests)
- [x] 2.2 A foreground change does not unread a provider terminal (verified by the seen-result test)
- [x] 2.3 `forwardActivity` releases when no root is left bound (verified: 1.1 passes; two-root test)
- [x] 2.4 Disabling agent integration releases providers (verified by its test)
- [x] 2.5 Update the existing unbinding test in `agent-service.test.mjs` (verified: it passes)

## 3. Verify

- [x] 3.1 `@covers terminal-activity-signals: Authority and fallback order` tests for every scenario; `node scripts/spec-coverage.mjs` passes
- [x] 3.2 server-core build, tests, lint and `openspec validate --all` pass
