## Why

A brief filesystem hiccup at startup can revoke every paired device. If reading `remote-devices.v1.json` fails with `EMFILE` (too many open files), `EIO` or `EACCES`, Terminay decides the file is corrupt, moves it aside and starts with an empty device list, so every phone and browser has to pair again. The same hiccup on a canonical store, such as the server settings, discards the current save and rolls back to `.previous`, and on a rebuildable record, such as a session-holder record, drops a live terminal's record. Nothing on disk was wrong; the read just failed that once (Gitea #746, seen on a host at its inotify limit).

The cause is `readOptional` in `packages/server-core/src/durableFile.ts`. It maps every read error other than `ENOENT` to an empty buffer, which `decode` then reports as blank, so a failed read and zero-filled content take the same corrupt path. ADR-0088 decision 2 says "a file that cannot be read, parsed or validated" is corrupt, which invited that reading.

## What Changes

- Corruption is judged only from content that was read in full: blank bytes, a failed parse or a failed validation. A read that fails with any filesystem error other than not-found is not corruption.
- `readStateFileSync` / `readStateFile` and every `load*State` helper throw a typed `StateReadError` (`code: 'state_read_failed'`) for such a failure, for the target and for its `.previous` copy, before anything is renamed. The original system error is its `cause`, so storage-failure reporting (ADR-0150) can still name it. Nothing is moved aside, no `.previous` is restored or read in its place, no secret store is reset, no rebuild is reported, and no recovery notice is queued.
- Callers that catch a load error and then write the store, or act as if it were empty, stop doing so for a `StateReadError`:
  - Push enrolments and the extension provider vault (secret stores) let it propagate instead of opening empty and overwriting the file on the next save; the provider vault retries the load on the next call.
  - The recording-roots index (server and Desktop) does not rewrite the index during a run whose load failed.
  - Forge settings and worktree prompt preferences let the load fail instead of returning defaults that the next save would write over the file.
  - The forge and worktree-insight services that wrap those stores no longer swallow the error into defaults, and retry the load on the next call.
  - MCP capability digests that cannot be read are neither restored nor saved over in that run.
  - A session-holder record that cannot be read fails the holder scan, instead of treating the holder as gone and ending its terminals. During a holder launch, where the record check is a file-watch listener, it fails that launch rather than throwing out of the event.
  - The headless vault keeps the original error as `cause` when it rewraps it.
- Desktop startup holds a `StateReadError` as itself, not as `StateUnreadableError`, so the recovery document offers Retry (relaunch) only. It never offers Start fresh, and never queues a "started fresh" notice, for a file that was not read. After startup, a passing read error on the device or remote-access settings keeps the settings last read and does not block saving.
- Doc comments that said a load of these stores "never stops startup" are corrected.
- A new ADR, 0173, supersedes ADR-0088 decision 2's "cannot be read" wording. The `durable-state-files` change's delta loses the word "unreadable" from its corrupt-state requirement and scenarios, so the two changes agree.
- Unit tests reproduce the defect for `EMFILE`, `EIO` and `EACCES` across secret, canonical and rebuildable state, plus a real `chmod 000` permission error, and cover each caller fix.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-runtime-and-protocol`: a state file that fails to read is not corrupt; the load fails with a read error, the file is left in place, and nothing overwrites it in that run.

## Impact

- `packages/server-core/src/durableFile.ts` (`readOptional`, `StateReadError`, `isStateReadError`, doc comments), exported from the package index.
- Callers: `packages/server-core/src/push/enrolments.ts`, `extensions/providerVault.ts`, `recordingService/storage.ts`, `forge/stores.ts`, `forge/service.ts`, `worktreeInsights/stores.ts`, `worktreeInsights/service.ts`, `sessionHolder/factory.ts`, `settings/headlessVault.ts`; `apps/terminay-server/src/mcp/host.ts`; `electron/recording/service.ts`, `electron/main.ts` (`holdStartupStateError`, comments), `electron/desktopStateFiles.ts`, `apps/terminay-server/src/remote/hostedHostKey.ts`, `packages/server-core/src/sessionHolder/tails.ts` (comments).
- Tests: new `packages/server-core/test/durable-file-read-errors.test.mjs` and `state-read-error-callers.test.mjs`; a case in `apps/terminay-server/test/mcp-host.test.mjs`.
- ADR: new `openspec/adr/0173-a-failed-read-is-not-corrupt-state.md`, `openspec/adr/README.md` index.
- `openspec/changes/durable-state-files/specs/server-runtime-and-protocol/spec.md` wording.
- User-visible: a transient read error at startup shows the existing "could not finish starting" recovery with Retry, where it used to reset devices or roll back settings silently. Rebuildable stores that still skip on any error (close records, session tails, app-window records, the launch marker) never write over the file they skipped, so they are left as they are.
