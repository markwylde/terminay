## 1. Reproduce

- [x] 1.1 Add tests to `packages/server-core/test/headless-vault.test.mjs` with a storage whose writes are held open: two overlapping `put` calls, and a `put` overlapping `rotate()` whose write lands last. Verified: on unchanged code both fail — both puts resolve but only `second.token` survives; after the rotation every read fails with `vault decryption failed`.
- [x] 1.2 Strengthen the held-storage helper so it waits with a short timer rather than spinning, and assert the rotation test's persisted key envelope changed and the revision advanced by two. Verified: the reproduction tests still fail on unchanged code for the same reason.

## 2. Fix

- [x] 2.1 Add a single mutation queue to `HeadlessPassphraseVaultAdapter` and run `unlock`, `put`, `replace`, `remove`, `rewrap` and `rotate` through it, reading envelope, keys and existing entries inside the queued task and copying caller bytes at call time. Verified: both reproduction tests pass, plus tests for `put` then `replace` of the same id in call order, `rewrap` overlapping `put` (the new unlock secret opens the vault and both secrets read), `unlock` then `put` called together on a new vault, and a caller zeroing its value buffer right after calling `put`.
- [x] 2.2 Add a lock generation: `lock()` increments it; `unlock` installs keys only when it is unchanged and otherwise rejects as locked; `rewrap` re-checks it after key derivation and before using the data key; `rotate` and `rewrap` install no key after a lock during their write. Verified: tests for a lock during a held rotation (stays locked; unlock reads every secret), a lock during `rewrap`'s derivation (rejects as locked, nothing persisted, old secret still unlocks and reads), a lock during `rewrap`'s write (rejects, stays locked, new secret unlocks), a lock during `unlock` (rejects, stays locked), and a `put` waiting in the queue when `lock()` runs (rejects as locked).
- [x] 2.3 Check a failed write does not wedge the queue, and that reads are not queued. Verified: a test fails one queued `put`'s write and the `put` queued behind it succeeds and survives a reopen; a test reads with `withSecret` and calls `put` from inside a `withSecret` callback while another write is held.

## 3. Check

- [x] 3.1 Build workspace deps (`npx turbo run build --filter=@terminay/server-core... --filter=@terminay/server...`), then run `timeout 1200 npm run test:ci -w @terminay/server-core`, the standalone server's `apps/terminay-server/test/headless-vault.test.mjs` under `node --test --test-force-exit --test-timeout=120000`, `npm run lint` and `npm run typecheck:workspaces`. Verified: all exit 0.
- [x] 3.2 Run `openspec validate vault-mutations-run-one-at-a-time` and `openspec validate --all`. Verified: this change is valid with no warnings, and `--all` reports no failure in this change (its other failures exist on main).
