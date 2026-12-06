## 1. Reproduce

- [x] 1.1 Extract the current cleanup verbatim into `scripts/mcp-cli-real-cleanup.mjs` (`removeWorkDirectory`) and add `scripts/mcp-cli-real-cleanup.test.mjs`, which runs a detached late writer under `agy-probe-home/.gemini/antigravity-cli` during cleanup. Verify: on unchanged cleanup the suite fails with `ENOTEMPTY ... agy-probe-home/.gemini/antigravity-cli`.

## 2. Fix

- [x] 2.1 Implement reaping in `removeWorkDirectory` per design decision 1: realpath'd root, refuse `/`, home and the temp root (realpath'd) for both reaping and removal, warn listing processes it ended, match `/proc/<pid>/cwd` and `/proc/<pid>/fd/*` separator-bounded, skip self and PID 1, `SIGKILL`, rescan up to 10 rounds, tolerate every read/signal error, no-op without `/proc`. Verify: the late-writer test passes.
- [x] 2.2 Remove with `maxRetries: 5, retryDelay: 100`; on a remaining error write a warning naming the directory and the error and resolve. Verify: a test with an injected failing `remove` asserts the warning contains both and that cleanup resolves.
- [x] 2.3 Add tests: a sibling `<work>-other` writer is not signalled (Linux only); an unreadable `procRoot` still removes the directory; an assertion thrown in `try` propagates unchanged when cleanup in `finally` fails. Verify: `node --test --test-force-exit --test-timeout=120000 scripts/mcp-cli-real-cleanup.test.mjs` passes 20 times in a row.
- [x] 2.4 In `scripts/mcp-cli-real-compat.test.mjs`, call `removeWorkDirectory(workDirectory)` in `finally` and give `runClient` `cwd: <work>/cwd`; copy the module in `Dockerfile.mcp-cli-compat`. Verify: `node --check` on the test file passes.
- [x] 2.5 Extend `scripts/mcp-cli-real-container-contract.test.mjs` to assert the Dockerfile copies the cleanup module and the compatibility test removes its work directory with `removeWorkDirectory`. Verify: the contract test passes.
- [x] 2.6 Add the cleanup suite and the contract test to `npm run smoke`, and the cleanup suite to `test:mcp-install`. Verify: `npm run lint` and `npm run test:mcp-install` pass, and the smoke `node --test` group containing them passes.

## 3. Verify

- [x] 3.1 Run `openspec validate --specs` and `openspec validate real-mcp-compat-cleanup-tolerates-late-writers --type change` (the checks CI runs; `--all` already fails on unrelated changes). Verify: both pass.
- [ ] 3.2 Open the pull request and read back every Gitea commit status. Verify: all are `success` or `skipped`, including "Real MCP CLI compatibility", whose log shows `agy passed the terminal environment to its MCP server`.
