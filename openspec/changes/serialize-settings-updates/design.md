## Context

`ServerSettingsRepository.apply()` (`packages/server-core/src/settings/repository.ts`)
reads `this.current`, checks `expectedRevision`, builds a state with
`revision + 1`, awaits `backend.commit(next)`, and only then assigns
`this.current = next`. Protocol frames are dispatched concurrently, so a second
`apply()` can start while the first is awaiting its commit. Both read revision
N, both build N+1, and the later commit overwrites the earlier one. Both also
pass an `expectedRevision: N` check, so the optimistic-concurrency contract
that clients rely on does not hold under overlap.

A reproduction test (`test/settings-concurrency.test.mjs`) uses a backend whose
commit takes 10 ms. On unchanged code two concurrent `set()` calls both return
revision 1, and two calls expecting the same revision both succeed.

`AutomationRepository` already serializes its mutations through a promise
chain (`queue.then(operation, operation)`), and ADR-0002 gives the SQLite
state repository one serialized writer. This change follows that precedent for
the JSON-backed settings repository. It stays inside server-core and crosses no process,
transport or security boundary.

## Goals / Non-Goals

**Goals:**

- Overlapping `apply()` calls (set, merge, replace, reset) run one at a time in
  call order, each from the previous update's committed state.
- `expectedRevision` is checked against the committed revision when the update
  runs, so racing clients get exactly one success.
- A rejected command or failed commit does not wedge later updates.
- `load()` reads and migrates once even when called concurrently. It is called
  lazily by `settings.get` (`settings/protocol.ts`), the forge service and
  `apply()`, and at startup while bot startup is already running.

**Non-Goals:**

- Bounding the remembered command outcomes. That is a separate gap.
- Cross-process locking. One server process owns its settings file.
- Changing protocol messages, revision numbering or broadcast behaviour.

## Decisions

- **Serialize `apply()` with a private promise chain.** `apply()` becomes
  `this.enqueue(() => this.applyNow(envelope))`, where `enqueue` chains the work
  onto `this.queue` with `then(work, work)` and stores
  `next.catch(() => undefined)` as the new tail. This is the
  `AutomationRepository` pattern. The caller still gets the original rejection
  or result, and a failure cannot poison the chain.
  *Alternatives:* a mutex class (more code, same behaviour); a retry when the
  revision moved during commit (more commits, and the second write still has to
  rebuild from fresh state, which is serialization by another name); a
  compare-and-swap in the backend (the file backend has no atomic CAS).
- **Command-id dedupe and the revision check stay inside the serialized
  section.** A retried command with the same `commandId` that arrives while the
  original is queued then sees the original's recorded outcome, rather than
  applying twice.
- **`set`, `update` and `reset` keep delegating to `apply()`**, so every
  repository write goes through the one queue. The shell-profile catalogue
  (`shellProfiles/catalogue.ts`) reads `snapshot()` outside the queue and then
  writes the whole `shellProfiles` subtree. It stays correct because it is the
  only writer of that subtree and serializes its own writes through
  `mutationTail`. This change does not alter it.
- **`load()` shares one in-flight promise.** The first call stores
  `this.loading`, and later callers await the same promise. A failed load clears
  it so the next call retries. `current` and `loaded` are set only after a
  needed migration commit succeeds. Before, a failed migration commit left an
  unpersisted state in memory. The success audit runs after that, outside the
  failure branch, so a failed audit write is not recorded as a failed migration.
  `load()` returns the latest committed state, which may already include an
  update that committed while the migration audit was being written.
  `load()` is not put on the update queue: it would
  deadlock when `apply()` calls it from inside the queue.
  *Alternative:* load eagerly in the constructor (it cannot be awaited, and
  constructor errors are unhandled).
- **No awaited re-entrancy.** Work inside the queue never awaits another
  `apply()`. Listeners are called synchronously and are not awaited. Backend
  `commit` and `audit` hooks must not call back into the repository. A code
  comment on the queue records this.

## Risks / Trade-offs

- [A slow or hung commit delays every later settings update] → Updates were
  already bounded by commit latency. A hung commit was already a fault, and it
  now shows up as queued updates instead of silent data loss.
- [A listener that calls `apply()` from `onChange`] → The call queues behind
  the current update and runs after it, which is correct. It does not deadlock
  because listeners are not awaited.
- [A backend hook, or a future awaited listener, that awaits `apply()`] → It
  would wait on itself forever. Mitigation: the invariant above, recorded in
  code.
