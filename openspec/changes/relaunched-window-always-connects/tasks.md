## 1. Reproduce

- [x] 1.1 Stress relaunches on unchanged code with a temporary E2E test (one data directory, busy kept terminal). Verified: 1 of 117 relaunches stuck, with `acceptedPorts: 2, receivedFrames: 0`.
- [x] 1.2 Add `scripts/local-endpoint-handoff.test.mjs`, which says hello on the first port and then finishes the load. Verified: it fails on unchanged code with `'port closed'` instead of `'client_hello'`.
- [x] 1.3 Add a `scripts/connection-registry.test.mjs` case for a retry after an unanswered attempt. Verified: it fails on unchanged code with `[false, false]` instead of `[false, true]`.

## 2. Fix

- [x] 2.1 In the Local endpoint binding, call the `did-finish-load` fallback without Electron's event, ignore in-page navigations, and set the handed-over mark from the handoff's result. Verified by `scripts/local-endpoint-handoff.test.mjs`, tagged `// @covers server-runtime-and-protocol: A document keeps its Desktop byte endpoint`, with cases for the load, the fallback, a failed handoff, a reload, a replacement and an in-page navigation.
- [x] 2.2 In the preload, end the previous Local endpoint's listeners when another arrives, and drop sends waiting for a port when a replacement is asked for. Verified by `scripts/local-preload-endpoint.test.mjs`, which runs the preload against a stand-in for Electron IPC and asserts both, and that a remote lane is unaffected.
- [x] 2.3 Re-arm recovery with a fresh endpoint. Verified by 1.3, tagged `// @covers connections-and-client-hosts: A failed connection attempt is retried on a fresh endpoint`, and by `web-session-recovery-retry`, `connection-registry-resume`, `remote-preload-unclaimed-recovery` and `remote-endpoint-reconnect-retry` still passing.

## 3. Milestones

- [x] 3.1 Add `ConnectionOptions.onHandshake` to server-core. Verified by connection tests: `hello-received` then `opened`; neither with no hello; no `opened` for a refused hello or a connection closed while answering; a throwing observer changes nothing.
- [x] 3.2 Forward the stages from `ServerTerminalAuthority` through a callback option and record `local-server.connection.accepted`, `.hello-received`, `.opened` and `.closed`. Verified by a test, tagged for `Local server connection milestones are recorded`, asserting the numeric window id, lane, sequence and `replaced` for a first, a replacing and an attached connection.
- [x] 3.3 Report the primary connection's milestones from `ConnectionRegistry`. Verified by registry tests, tagged for `Window connection milestones are recorded`: order on success, `attempt-failed` on failure and on an incompatible server, silence for an attached connection, and a throwing reporter changing nothing.
- [x] 3.4 Carry them through `terminayHost.reportConnectionMilestone` to main as `renderer.connection.*`. Verified by a host test: unknown values, extra arguments, an unbound sender and a subframe record nothing extra and never throw; and by a limiter test that a flood leaves lifecycle events recorded.

## 4. End to end and spec sync

- [x] 4.1 Run the 1.1 stress again with the fix, then delete the temporary test. Verified: no stuck relaunch in at least 117 cycles, and `git diff` shows no `stress1413`.
- [x] 4.2 In `e2e/terminals-survive-restart.spec.ts`, assert that the relaunch, told apart by its `launchId`, records the server and window milestones in order, with one accepted connection that replaced nothing. Verified: `npm run test:e2e -- e2e/terminals-survive-restart.spec.ts` passes.
- [x] 4.3 Check that `[failure diagnostics]` prints the milestones. Verified: a deliberately failed local run shows `local-server.connection.*` and `renderer.connection.*` lines.
- [x] 4.4 Sync the deltas into `openspec/specs/`. Verified: `openspec validate --all` and `node scripts/spec-coverage.mjs` exit 0.
- [x] 4.5 Build `@terminay/server-core` and its dependencies, then run lint, typecheck, build, the server-core connection tests, the scripts named in 2.x and 3.x, `local-desktop-diagnostics-boundaries`, `renderer-root-diagnostics`, `local-connection-fault-seam`, `trusted-ipc-sender` and `task20-desktop-security-audit`, all with `--test-force-exit --test-timeout=120000`, and `e2e/local-application-connection-recovery.spec.ts`. Verified: all exit 0.
