## Why

A user who flips two server settings in quick succession, or two clients that
change settings at the same moment, can lose one of the changes without any
error: the setting snaps back and the other client's edit vanishes (Gitea
#745). The server settings repository lets updates overlap. Each one reads the
current revision, builds revision N+1, and waits for a durable commit before
it records the result. Protocol frames are dispatched concurrently, so two
updates can both build revision N+1 from revision N, and the second commit
overwrites the first.

## What Changes

- Server setting updates (set, merge, replace, reset) are applied one at a time
  in the order the server accepts them. Each one starts from the state the previous update
  committed, so every accepted update gets its own revision and none is lost.
- An update that names an expected revision is checked against the committed
  state at the moment it is applied, so two clients that race on the same
  revision get one success and one revision conflict, not two successes.
- An update that fails (rejected command or failed commit) does not stop the
  updates queued behind it.
- An update retried with the same command id while the original is still
  queued is applied once and returns the original outcome.
- Settings are read and migrated once even when several requests need them
  first at the same moment, and an in-memory state is kept only after its
  migration commit succeeds.
- No protocol, wire format or UI change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-owned-workspace-state`: adds three requirements. "Server setting
  updates are applied in turn" (no update lost, stale expected revisions
  rejected, failures do not block later updates). "A retried server setting
  update is applied once". "Server settings are loaded once".

## Impact

Out of scope: the remembered command outcomes are not yet bounded in size, as
the main spec requires. That is a separate, pre-existing gap.

- `packages/server-core/src/settings/repository.ts`: `ServerSettingsRepository.apply()`.
- New test `packages/server-core/test/settings-concurrency.test.mjs`.
- Every caller of the repository (settings protocol handlers, MCP
  `update_settings`, composition) gets ordered updates with no code change.
