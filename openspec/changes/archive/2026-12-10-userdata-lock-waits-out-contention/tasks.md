## 1. Reproduce

- [x] 1.1 Reproduce on unchanged code. 12 real processes released at one instant, in a `--cpus=2` container with a tmpfs `TMPDIR` as in CI, gave rounds where 0 of 12 acquired (3 of 30). Verified by the stress run's output.
- [x] 1.2 Add a deterministic test: another process holds SQLite's shared lock, releases it while a start waits, and the start must acquire. Verified: on unchanged code it fails every time (`a start waits out a transient lock and acquires`).

## 2. Implement

- [x] 2.1 In `electron/userDataProcessLock.ts`, open the lock database with a busy timeout. Add the `contentionWaitMs` option: default 1000 ms, non-finite falls back to it, rounded up, clamped to 0 to 2^31 − 1. Verified by the transient-lock and contention-value tests.
- [x] 2.2 Key held leases by resolved lock path, and refuse a second acquire in the holding process without waiting, while the retry window still retries. Verified by the in-process refusal timing assertion and the rebuild retry test.

## 3. Tests

- [x] 3.1 Add these tests to `scripts/user-data-process-lock.test.mjs`. Verified by the suite passing.
  - The transient-lock test, using a stdin handshake so the reader lets go only after the unwaited attempt.
  - A held root in another process is refused once a 100 ms wait expires.
  - Every out-of-range wait value (NaN, ±Infinity, -5, -0, -0.5, 0.5, 2^40) acquires a free root. Negative and fractional waits refuse a held root at once, and NaN falls back to the 1 s default, all without an error.
  - Another spelling of a held root is refused in the holding process without waiting.
  - Tests about a holder rather than contention use `contentionWaitMs: 0`.
  - The race tests keep the default.
- [x] 3.2 Rerun the stress harness on the fixed module: 100 rounds, 12 starters, `--cpus=2` container. Verified: every round had exactly one winner, and the slowest winner took 86 ms.
- [x] 3.3 Run the suite under Electron's runtime (`ELECTRON_RUN_AS_NODE=1`, Node 24.22.2). Verified by its output: 21 pass.

## 4. Verify

- [x] 4.1 `node --test --test-force-exit --test-timeout=120000 scripts/user-data-process-lock.test.mjs` passes repeatedly, and `npm run test:close-protection` passes.
- [x] 4.2 `npm run lint` and `npx tsc --noEmit -p tsconfig.json` report nothing new for the changed files.
- [x] 4.3 `openspec validate userdata-lock-waits-out-contention --strict` passes, and `openspec validate --all` reports no failure from this change.
- [x] 4.4 Flag in the pull request that `apps/terminay-server/src/dataRootLease.ts` and `packages/server-core/src/serverDesktop/holder.ts` make the same single attempt, so the maintainer can open a follow-up. Verified by the pull request description.
