## Context

`acquireUserDataProcessLock` takes a Desktop user-data root by running
`BEGIN EXCLUSIVE` on `.terminay-process.lock.sqlite` and leaving the
transaction open (ADR-0055). An attempt has no busy handler, so it gets
`SQLITE_BUSY` as soon as any lock is in the way, and the lock reads that as
"held".

SQLite takes the exclusive lock in steps: shared, reserved, pending, then
exclusive. Without a busy handler each step fails at once if another
connection is in the way, and the attempt drops every lock it took. In a race:

- A holds shared and reserved, takes pending, and fails exclusive because B
  still holds shared. A gives up.
- B holds shared and fails reserved because A holds it. B gives up.
- C fails shared because A holds pending. C gives up.

Every starter is refused by a lock that is gone a moment later. Reproduced on
unchanged code:

- Issue #1089 and CI runs 31452 and 31468: 0 of 12 starters acquired one root.
- 12 real processes released at one instant, in a container limited to 2 CPUs
  with a tmpfs `TMPDIR` as in CI: 3 of 30 rounds had no winner.
- A second process that holds a read transaction (SQLite's shared lock) refuses
  a start every time. This is now a deterministic test.

**Boundary.** The lock stays in the Electron main process (`electron/`), which
owns filesystem authority. No renderer or preload surface changes (ADR-0011).
No trust boundary is crossed: the wait only changes how long one attempt waits
for a lock on a file this process already opens.

## Goals / Non-Goals

**Goals:**

- At most one starter ever holds a root. That still rests on SQLite's exclusive
  lock alone.
- Racing starters stop refusing each other: when contention clears within the
  wait, exactly one of them takes the root.
- A root that is really held is still refused, never with an error.
- The synchronous API and the retry options stay. Each attempt of the retry
  window now waits for contention as well.

**Non-Goals:**

- Wiring the lock into Desktop startup. That change decides how the lock
  composes with `app.requestSingleInstanceLock()`. A second instance that
  platform single-instance forwarding already turns away should never reach
  the 1 s wait.
- Changing the standalone server's lease or the server desktop holder, which
  make the same single attempt.

## Decisions

1. **Wait in SQLite's busy handler, not around it.** Open the database with
   `new DatabaseSync(path, { timeout })`. On `SQLITE_BUSY`, SQLite first drops
   the shared lock of any attempt that is not yet in a transaction, then
   sleeps and retries. The attempt holding pending keeps it while it waits for
   readers to drain. Pending blocks new shared locks, so the readers cannot
   come back, and that attempt takes exclusive. Whoever holds pending wins.
   With no pending holder, the first attempt to take reserved goes on to take
   pending. So the race resolves as soon as no starter is stalled holding a
   lock, and a starter that stalls for longer than the wait can still cause
   refusals.
   *Alternatives:*
   - Retry the whole acquire in a JavaScript loop. The retries race each other
     in the same way, and nothing holds pending between them.
   - Jitter. It makes the race less likely without resolving it.
2. **The default wait is 1 second.** In 100 rounds of the 2-CPU stress run the
   slowest winner took 86 ms. A second leaves more than ten times that for a
   loaded CI runner or a throttled container. The cost is that a refusal of a
   held root arrives about a second later per attempt.
   *Alternatives:*
   - A short wait (100–250 ms) leaves little margin under the throttling that
     made CI fail.
   - No default, with callers choosing, leaves the fault in place for any
     caller that forgets.
3. **`contentionWaitMs` is an option, clamped to what SQLite accepts.**
   - Non-finite values fall back to the default.
   - Fractions round up, so a positive wait never becomes 0.
   - Negative values become 0, which is the old single-shot behaviour.
   - Values are capped at 2^31 − 1.

   `DatabaseSync` throws on anything else, and that error would turn a start
   into `UserDataLockUnavailableError`.
   *Alternative:* reject bad values with a `TypeError`. The retry options
   already fall back rather than throw, and this follows them.
4. **A second acquire in the holding process is refused without waiting.**
   Held leases are keyed by resolved lock path. Within one process, SQLite's
   own lock table would make the thread wait for a lease that only that same
   thread can release. A retry window still retries, so the rebuild handover
   inside one process keeps working.
   The key is the lexically resolved path. A symlink or case-only alias of a
   held root misses it and is refused by SQLite after the wait, which is
   slower but still exclusive.
   *Alternative:* let SQLite refuse it after the wait. That is a pointless
   one-second stall.
5. **Held vs. failed is unchanged.** If `SQLITE_BUSY` is the primary code once
   the wait expires, the start is refused. Every other failure is still
   `UserDataLockUnavailableError` (ADR-0055 decision 5).
6. **The wait is a bounded retry after a failure, not a poll (ADR-0028
   decision 3).** SQLite retries only after `SQLITE_BUSY`, and it stops at the
   deadline.

## Risks / Trade-offs

- [Refusing a held root takes up to 1 s per attempt, or `retryAttempts` × 1 s
  + (`retryAttempts` − 1) × `retryDelayMs` across the window] → accepted. No caller exists yet. The
  wiring change must keep second instances on the platform single-instance
  path so they do not pay it.
- [A starter stalled longer than the wait while holding shared or pending] →
  others are refused, never with an error, and never as a second holder.
  Exclusivity does not depend on the wait.
- [The suite takes about 22 s longer in the serial fast gate (ADR-0036 budget)]
  → accepted to keep the shipped default under test. Tests about a holder
  rather than contention pass `contentionWaitMs: 0` and stay quick.

## Migration Plan

No caller exists. Rollback is a revert.

## Open Questions

None.
