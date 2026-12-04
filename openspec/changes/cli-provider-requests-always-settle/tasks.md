## 1. Reproduce

- [x] 1.1 Add `test/provider-cli.test.mjs` tests where the provider CLI spawns a helper with inherited stdio, and the request times out or is cancelled; verified failing on `main` (`22c36a07`) with "request never settled".

## 2. Fix `runCli`

- [x] 2.1 Move the outcome logic from the `close` handler into one `settleFromExit(code, signal)`; verified by the existing provider timeout, oversize, cancellation and success tests still passing.
- [x] 2.2 Listen for `exit`: record code and signal, clear the request timeout and abort listener, and arm a `CLI_STDIO_DRAIN_GRACE_MS` (500 ms) timer that settles from the recorded exit if `close` has not arrived. Verified by the 1.1 tests passing.
- [x] 2.3 In `finish`, clear the grace timer and destroy stdin, stdout and stderr; add no-op `error` listeners on stdout and stderr. Verified by a test whose helper keeps writing and dies of EPIPE/SIGPIPE within one second of the request settling.
- [x] 2.4 Tighten the 1.1 tests to require settling within 1500 ms of the timeout or abort; verified passing.
- [x] 2.5 Add helper-holding tests for oversized output, a non-zero exit, a successful exit (full output returned), and a timeout that fires during the drain grace after exit 0 (resolves with output). Verified passing; temp directories removed in `t.after`.

## 3. Verify

- [x] 3.1 `npx turbo run build --filter=@terminay/server-core...`, then run `test/provider-cli.test.mjs` and `test/ai-service.test.mjs` under `node --test --test-force-exit --test-timeout=120000`; all pass.
- [x] 3.2 Run server-core typecheck, repository lint, and `openspec validate --all`; all clean.
