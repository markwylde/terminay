## Context

`HeadlessPassphraseVaultAdapter` keeps the current envelope and data key in memory. Every mutation reads `this.envelope`, builds a candidate at `revision + 1`, awaits `persist`, then assigns the candidate. The envelope storage (`VaultEnvelopeStorage`, `FileVaultEnvelopeStorage`) writes whatever it is given; it has no expected revision. Several server services share one adapter through `ServerVaultService`, so overlapping calls are ordinary: two services saving a token at the same time, or a key rotation while a bot saves its token. `lock()` zeroizes the data and protector keys in place, while `rewrap` may still hold the data key across its scrypt derivation.

The fix stays inside the server's vault boundary (ADR-0003, as amended by ADR-0118): the adapter is the only holder of the data key, and plaintext never leaves it except through `withSecret`. Nothing here crosses the renderer or protocol boundary.

## Goals / Non-Goals

**Goals:**
- Overlapping mutations never lose a write, and memory never holds a data key that does not decrypt the installed envelope.
- One failed mutation never blocks later ones.
- A lock always wins: no mutation leaves the vault unlocked, or persists an envelope built from a zeroized key, after `lock()`.

**Non-Goals:**
- An expected-revision check in `VaultEnvelopeStorage` or `FileVaultEnvelopeStorage`. One adapter owns one envelope file per server; ordering inside the adapter is enough, and a compare-and-swap there would only turn the same race into an error. This is about the adapter's envelope storage only; the canonical state repository's rejection of a stale vault envelope on its expected revision ("Headless vault persistence and hygiene") is unchanged.
- Queuing reads. `withSecret` decrypts synchronously from an envelope and key that are installed together, and it must not be queued: `BotTokenService.copy()` calls `put`/`replace` from inside a `withSecret` callback, which would deadlock.
- Caller-level check-then-act races. `BotTokenService.save()` and the worktree credential store choose `put` or `replace` from `status()` outside the queue. Two concurrent saves of the same id through them now fail the second with "secret already exists" instead of silently overwriting; making those callers atomic is a separate change.
- Changing `ServerVaultService`, the envelope format, or the embedded Electron vault.

## Decisions

1. **One promise queue for every mutation.** A private `mutationTail` promise; `enqueue(task)` runs `task` after the tail settles and moves the tail to the new task's settled state with both outcomes swallowed (`.then(noop, noop)`), so a rejection reaches only its caller and never the next mutation. `unlock`, `put`, `replace`, `remove`, `rewrap` and `rotate` all go through it. Alternative: an expected-revision check with retry. Rejected: a retry would re-encrypt under a key that may have rotated, and still needs ordering against `rotate`. Alternative: a storage-level lock. Rejected: the race is between reading in-memory state and installing it, not in the write itself.
2. **State is read inside the queued task.** `requireKey()`, the envelope, the revision limit and the id-exists checks run when the task starts, not when it was called, so a `put` queued behind `rotate` encrypts under the rotated key, a `replace` queued behind a `put` of the same id finds it, and a `put` still waiting when `lock()` runs fails as locked once it starts. Alternative: snapshot state at call time and rebase on run. Rejected: rebasing is the same work as reading late, with more ways to be wrong.
3. **Caller bytes are copied before queuing.** Argument shape and size checks stay synchronous, and the secret or passphrase bytes are copied at call time, so a caller that reuses or zeroes its buffer after calling cannot change what is written. The copies are zeroized when the task ends. Invalid input to a locked vault now reports the input error before the lock, as `unlock` and `rewrap` already did. Alternative: copy inside the task. Rejected: the caller's buffer may have changed by then.
4. **`lock` is immediate and fences mutations through a lock generation.** `lock()` is not queued: it zeroizes the keys at once and increments a `lockGeneration` counter. `unlock`, `rewrap` and `rotate` record the generation when they are called, not when their queued task starts, so a lock at any point after the call (including while the mutation still waits in the queue) wins. Each checks it when its task starts.
   - `unlock` re-checks the generation after deriving its key, before creating, decrypting or persisting anything, and again before installing keys; on a change it zeroizes them and rejects with `vault is locked`. A first unlock locked during its derivation therefore creates no vault. One locked during its envelope write keeps that envelope (memory matches storage), so a later unlock with the same secret opens it.
   - `rewrap` re-checks the generation after deriving the new protector key and before building anything from the data key; if it changed, it rejects with `vault is locked` and persists nothing. If a lock lands during its write, it installs the persisted envelope, zeroizes the new protector key and rejects with `vault is locked`, so its caller does not assume the vault is open.
   - `rotate`, `put`, `replace` and `remove` have no await before their write, so their candidate is always built from a live key. A lock during their write keeps the persisted envelope and resolves (the change was made); `rotate` then zeroizes its new data key instead of installing it.
   Alternative: queue `lock()` too. Rejected: a lock must not wait behind a slow write or an scrypt derivation, and other callers (restart lock) rely on it taking effect at once.
5. **Re-entrancy invariant.** Nothing awaited inside a queued task (storage writes included) may await a mutation on the same adapter, or the queue deadlocks. `VaultEnvelopeStorage` implementations only write bytes, and reads stay unqueued so callbacks that mutate from `withSecret` keep working.

## Risks / Trade-offs

- [A slow storage write delays every mutation behind it] → Mutations are rare and each already waits on its own write; correctness outweighs the delay.
- [A queued `unlock` waits behind a slow `rotate`] → Acceptable; unlock already costs an scrypt derivation.
- [Copied secret and passphrase bytes stay on the heap while queued, including after a lock] → They are zeroized as soon as their task runs and ends, which for a locked vault is an immediate rejection; the window is bounded by the mutations ahead of them.

## Migration Plan

None. No format change; rollback is reverting the commit.

## Open Questions

None.
