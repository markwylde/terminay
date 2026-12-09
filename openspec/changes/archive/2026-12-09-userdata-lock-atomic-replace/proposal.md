## Why

Terminay must never let two Desktop processes share one user-data root, and must
never refuse to start because of a lock a crash left behind. The user-data lock
in `electron/userDataProcessLock.ts` (issue #774) gets both wrong: starters
racing over a leftover lock can each remove and recreate it, so several acquire
the same root; and a leftover lock whose recorded pid now belongs to an
unrelated live process keeps the root locked for ever. Nothing in Desktop calls
the lock yet, so no user has hit either fault; this fixes it before anything
depends on it.

Both faults come from deciding ownership from a file's existence and a recorded
pid, which ADR-0055 rules out.

## What Changes

- The user-data lock holds its root the way the standalone server holds its
  data root (ADR-0055, `apps/terminay-server/src/dataRootLease.ts`): a lock the
  kernel keeps for the process and drops when the process ends, however it ends.
- A separate owner record names the holder for diagnostics only; it decides
  nothing, so a reused pid cannot hold a root and there is no read-remove-create
  window.
- A lock that cannot be taken for any reason other than being held is an error,
  never an unlocked start.
- **BREAKING** (internal API, no callers): the lock's options drop the
  injectable pid and liveness check; the rebuild retry options stay.
- `node:sqlite` is declared a Node builtin for the Electron main bundle, so the
  lock can be imported there when it is wired in.
- Real-process tests reproduce both faults and stay as regression tests.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None. The lock is not yet wired into Desktop startup, so no product behaviour
changes; the change declares `skip_specs`. The requirement that a user-data
root admits one live process belongs with the change that wires the lock in
beside the platform single-instance lock.

## Impact

- `electron/userDataProcessLock.ts` (rewritten); no caller exists.
- `scripts/user-data-process-lock.test.mjs` (run by `npm run test:close-protection`, part of `npm run smoke`).
- `vite.config.ts` (`node:sqlite` added to the main-process builtins).
- No new dependency: `node:sqlite` is in the pinned Node 24 and in Electron 45's Node 24.22.
