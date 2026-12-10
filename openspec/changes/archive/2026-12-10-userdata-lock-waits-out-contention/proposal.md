## Why

Starters racing for one Desktop user-data root can all be refused, so no
process holds it (issue #1089). `scripts/user-data-process-lock.test.mjs` now
fails on every CI run with "0 of 12 starters acquired one root". That blocks
every pull request.

The lock (`electron/userDataProcessLock.ts`, ADR-0055) runs `BEGIN EXCLUSIVE`
on a lock database and treats the first `SQLITE_BUSY` as "held". But
`BEGIN EXCLUSIVE` climbs through SQLite's shared, reserved and pending locks,
and a starter holds each for a moment on its way. A starter refused by another
starter's transient lock gives up, and so does the one that refused it, so
every starter in a race can be refused. The fault is in the lock, not the test.

## What Changes

- Each attempt lets SQLite's busy handler wait out another starter's transient
  lock, for up to 1 second by default. The starter that reaches the pending
  lock takes the root, and the rest are refused. A root that is really held is
  still refused once the wait expires.
- A new option, `contentionWaitMs`, sets that wait. Non-finite values fall back
  to the default. Values are rounded up to whole milliseconds and clamped to
  SQLite's 0 to 2^31 − 1 range.
- A second acquire of a root this process already holds is refused at once,
  without waiting. Waiting is pointless there, because this process's only
  thread would have to release the root itself.
- Deterministic regression tests:
  - Another process holds SQLite's shared lock, as a racing starter does, and a
    start must wait it out.
  - A held root is refused once a short wait expires.
  - Out-of-range wait values never turn a start into an error.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None. The lock is still not wired into Desktop startup, so no product behaviour
changes. The change declares `skip_specs`, as `userdata-lock-atomic-replace`
did.

## Impact

- `electron/userDataProcessLock.ts`:
  - attempts open the database with a busy timeout
  - new `contentionWaitMs` option
  - held leases are keyed by resolved lock path
  - no caller exists yet
- `scripts/user-data-process-lock.test.mjs` (in `npm run test:close-protection`,
  part of `npm run smoke`):
  - adds the contention tests
  - runs in about 24 s instead of about 2 s, because every loser in the 20 race
    rounds waits out the shipped 1 s default
- `apps/terminay-server/src/dataRootLease.ts` and
  `packages/server-core/src/serverDesktop/holder.ts` make the same
  single-attempt `BEGIN EXCLUSIVE`. They are out of scope here, and the pull
  request flags them to the maintainer for a follow-up.
