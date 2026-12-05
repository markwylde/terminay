## 1. Reproduce

- [x] 1.1 Add a test to `packages/server-core/test/automation-executor.test.mjs` that fires ten `terminal.idle` runs without awaiting each other under a bound of eight. Verified: on unchanged code it fails with `10 runs in progress at once; the limit is 8`.

## 2. Reserve the slot

- [x] 2.1 In `executor.ts`, add a reserved-slot count; `fire()` checks `running.size + reservedSlots` and reserves a slot in the same synchronous step, releasing it in a `finally`. Verified by the burst test passing.
- [x] 2.2 Pass the reservation through `startCommand()` and `startSubjectAction()` to `begin()`, which releases it as it adds the run to `running`; release it before every `skip()`/`finishImmediately()` reached after reserving. Verified by the tests in 2.4.
- [x] 2.3 After `begin()`, recheck `disposed` in both start paths and finish the run as skipped (`executorUnavailable`) without acting. Verified by a test that disposes during a burst and finds no run terminal left alive.
- [x] 2.4 Add tests: a burst of exactly eight all start; a burst of subject-gone fires plus eight runnable fires starts all eight; a run log whose `record()` rejects once leaks no slot (eight later fires all start). Verified: all pass.

- [x] 2.5 Code review fixes: check a full automation space before reserving; recheck `disposed` after the launch resolver and macro repository awaits; make the dispose test wait for all fires to reach the run log. Verified by a test bursting eight run-command fires into a full space alongside two text writes, which both succeed (fails without the pre-reservation check).

## 3. Check

- [x] 3.1 From `packages/server-core`, after `npx turbo run build --filter=@terminay/server-core...`, run `timeout 600 node --test --test-force-exit --test-timeout=120000 test/automation-*.test.mjs`. Verified: all pass.
- [x] 3.2 Run `npm run typecheck`, `npm run lint` and `openspec validate --all`. Verified: all clean.
