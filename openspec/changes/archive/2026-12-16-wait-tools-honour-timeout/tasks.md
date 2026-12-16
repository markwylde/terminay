## 1. Reproduce

- [x] 1.1 Add `control-endpoint.test.mjs` "a wait longer than the ordinary request deadline is not cut off by it (#1059)" (manual clock; `wait_for_idle {seconds:180}`, `wait_for_command`/`wait_for_attention {timeout:600}`, advance 180 s). Verify: fails on unchanged code with `timeout`.
- [x] 1.2 Add `mcp-host-terminal-boundaries.test.mjs` "wait_for_idle on a busy terminal returns idle: false once its timeout elapses (#1059)" (`{seconds:30, timeout:0.2}`, terminal printing; asserts `timedOut: true`). Verify: fails on unchanged code, still blocked after 3 s.

## 2. One maximum wait

- [x] 2.1 Export `CONTROL_MAX_WAIT_SECONDS` (900) from `controlEndpoint.ts` (already re-exported by the package index). Verify: build passes.
- [x] 2.2 Use it for the dispatcher and terminal adapter defaults and the stdio schema's `timeout` and `seconds` maximum. Verify: `stdio.test.mjs` asserts every wait schema's maximum equals `CONTROL_MAX_WAIT_SECONDS` and that it is 900; `terminal-adapter.test.mjs` asserts the dispatcher rejects `timeout: 901` and `seconds: 901`.
- [x] 2.3 State the bound and the not-reached result in the three wait tools' stdio descriptions. Verify: `stdio.test.mjs` matches `timedOut` in each description.

## 3. Endpoint deadline for waits

- [x] 3.1 Arm the request deadline for the three waits at `ceil(bound * 1000) + requestTimeoutMs` (bound: valid `timeout`, else the maximum when absent; an invalid `timeout` gets the ordinary deadline), and re-arm the same deadline when `holdDeadline` resumes. Verify: test 1.1 passes; the existing "per-connection concurrency and deadlines are bounded" test still times a non-wait out at `requestTimeoutMs`.
- [x] 3.2 Add an endpoint test that a wait whose adapter never answers ends with `timeout` at `timeout * 1000 + requestTimeoutMs`, and at `900 s + requestTimeoutMs` without a timeout, not before. Verify: test passes, asserting the request is not aborted 1 ms before; a unit test of `controlRequestDeadlineMs` covers fractional and invalid timeouts.
- [x] 3.3 Add an endpoint test that a wait whose dispatcher holds and resumes the deadline (as an approval does) is not ended at `requestTimeoutMs` after resuming. Verify: test passes.
- [x] 3.4 Count pending waits in their own total pool (`CONTROL_MAX_WAITS_IN_FLIGHT_TOTAL`) instead of the shared total. Verify: endpoint test shows a pending wait leaves the ordinary slot free a wait over the pool gets `limit_exceeded`, and a finished wait gives its slot back.

## 4. Host `wait_for_idle` honours `timeout`

- [x] 4.1 In `host.ts`, start `waitForInactivity`, then a `timeout ?? CONTROL_MAX_WAIT_SECONDS` timer that yields a turn before declaring the timeout; abort the inner wait when the timer wins and return `{terminal, idle:false, timedOut:true}`; success returns `{terminal, idle:true, timedOut:false}`. Verify: test 1.2 passes.
- [x] 4.2 Add host tests: a quiet terminal returns `idle: true, timedOut: false` before its timeout, including when `seconds` equals `timeout`; cancelling a pending wait (closing the caller's connection) ends the inner inactivity wait rather than leaving it pending. Verify: tests pass.

## 5. Spec sync and checks

- [x] 5.1 Tag every new test `// @covers mcp-server: Bounded waits` and sync the delta into `openspec/specs/mcp-server/spec.md`. Verify: `node scripts/spec-coverage.mjs` passes.
- [x] 5.2 Build dependencies (`npx turbo run build --filter=@terminay/server...`), run the server suite with bounded `node --test`, root `npm run lint`, server typecheck. Verify: all pass, apart from failures shown to occur on `main` too.
- [x] 5.3 `openspec validate wait-tools-honour-timeout` and `openspec validate --all`. Verify: this change is valid and no new failure appears.
