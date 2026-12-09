## 1. Reproduce

- [x] 1.1 Rewrite `scripts/user-data-process-lock.test.mjs` with real-process tests for concurrent starters over a leftover lock and for a leftover lock whose pid belongs to an unrelated live process. Verified: on unchanged code both fail (4 of 12 starters acquired one root; the reused pid refused the start).

## 2. Implement

- [x] 2.1 Rewrite `electron/userDataProcessLock.ts` to hold an exclusive `node:sqlite` transaction on `.terminay-process.lock.sqlite` (ensure-exists with `wx`, `BEGIN EXCLUSIVE`, masked `SQLITE_BUSY` → `undefined`, other failures throw `UserDataLockUnavailableError`, database closed on every failure path, lock file never removed). Verified by the held/refused, killed-holder and unavailable-lock tests.
- [x] 2.2 Write the `{ pid, startedAt }` owner record to `.terminay-process.lock` by temp-file and rename after acquiring; remove it first on release; export `readUserDataLockOwner`. Verified by the owner-record test and the pid-reuse test.
- [x] 2.3 Drop `pid` and `isPidAlive` from `UserDataProcessLockOptions`, keep the retry options, make `release()` idempotent. Verified by `npx tsc --noEmit -p tsconfig.json` reporting nothing for the file and by the rebuild-retry and double-release tests.
- [x] 2.4 Add `node:sqlite` to `nodeBuiltins` in `vite.config.ts`. Verified by inspection and `npm run lint`.

## 3. Tests

- [x] 3.1 Extend `scripts/user-data-process-lock.test.mjs`: separate roots run independently; a refused in-process second acquire leaves the root held against another process; release keeps the lock file and frees the root; double release is harmless; a paused holder (SIGSTOP, POSIX only) still refuses; concurrent starters on a fresh root; a lease survives a caller that drops its handle and the process collecting garbage; a lock path that is a directory, a root that cannot be created and a corrupt lock database throw `UserDataLockUnavailableError`; starters racing after a killed holder; the owner record names the holder, survives a refused start, ignores junk and is overwritten over a reused pid; non-finite retry options; private file modes (POSIX). Every losing racer must report `refused`, never an error. Coordinate concurrent starters with a ready/go handshake over stdio instead of a timed busy-wait, and build the module for `node24`. Verified by the suite passing.
- [x] 3.2 Run the suite under Electron 45's runtime (`ELECTRON_RUN_AS_NODE=1`). Verified by its output.

## 4. Verify

- [x] 4.1 `node --test --test-force-exit --test-timeout=120000 scripts/user-data-process-lock.test.mjs` and `npm run test:close-protection` pass.
- [x] 4.2 `npm run lint` and `npx tsc --noEmit -p tsconfig.json` report nothing new for the changed files.
- [x] 4.3 `openspec validate userdata-lock-atomic-replace --strict` passes, and `openspec validate --all` reports no failure from this change (its 17 failures on `main` are pre-existing).
