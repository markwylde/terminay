## Why

Saving two secrets at the same moment can silently lose one: both saves report success, but only one secret is in the vault afterwards, in memory and on disk (issue #1042). Worse, rotating the vault key while a secret is being saved can leave the vault unreadable: every secret read fails with "vault decryption failed" until the server restarts and the vault is unlocked again, and depending on which write lands last, either the rotation is silently rolled back on disk or the new secret is lost. A `rewrap` overlapping a save can likewise revert an unlock-secret change. Separately, locking the vault while a `rewrap` is deriving its new key wraps an all-zero data key and persists it, destroying access to every secret.

The headless vault adapter (`packages/server-core/src/settings/headlessVault.ts`) builds each new envelope from whatever envelope is in memory when a mutation starts, awaits the storage write, and only then installs it. Nothing orders mutations, and the envelope storage does no expected-revision check, so two overlapping mutations both start from the same revision and the one that finishes last overwrites the other. A `put` that overlaps `rotate()` encrypts under the old data key, then installs its envelope over the rotated one while memory keeps the new key. `lock()` zeroizes the in-memory data key in place, under any mutation that is still using it.

## What Changes

- The headless vault runs `unlock`, `put`, `replace`, `remove`, `rewrap` and `rotate` one at a time, in the order they were called, through a single promise queue. Each mutation reads the envelope, keys and existing entries only once it reaches the front of the queue.
- A mutation that fails, or whose write fails, does not stop the mutations queued behind it.
- `lock` still takes effect at once. A mutation never unlocks a vault that was locked while it ran: an interrupted `unlock` or a `rewrap` interrupted before its write rejects as locked and persists nothing new; a mutation whose write already started keeps that write (memory matches storage) but installs no key.
- Reads (`list`, `status`, `test`, `withSecret`) are not queued; they always see an envelope and data key that belong together.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-owned-workspace-state`: adds "Headless vault mutations apply in order" and "Headless vault lock wins over a mutation in progress", with scenarios for overlapping saves, a save and a replace of the same secret, a save overlapping a key rotation or a rewrap, a failed write not blocking later mutations, and a lock during a rotation, a rewrap, an unlock, or with saves waiting.

## Impact

- `packages/server-core/src/settings/headlessVault.ts` (`HeadlessPassphraseVaultAdapter`).
- `packages/server-core/test/headless-vault.test.mjs`.
- No protocol, API, envelope-format, preload or UI change. No new dependency. The embedded Electron vault (`electron/vault/safeStorageVault.ts`) already serialises its writes and is out of scope.
