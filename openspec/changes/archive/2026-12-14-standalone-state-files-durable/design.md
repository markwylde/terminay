## Context

ADR-0088 makes every Terminay state file a durable replace (temporary file, flush, rename, directory flush) and recovers a corrupt file by its kind: canonical falls back to `.previous`, secret/revocation fails closed as empty, rebuildable reads as missing. ADR-0173 adds that a read error other than a missing file is not corruption and changes nothing on disk. The helpers live in `packages/server-core/src/durableFile.ts`, and the desktop's settings, macros and remote devices already use them (`electron/desktopStateFiles.ts`).

The standalone server's own three stores in `apps/terminay-server/src/cli.ts` predate that work: plain `writeFile`+`rename` (sync for devices, with a fixed `.tmp` name), no `.previous`, and `JSON.parse` that throws a `SyntaxError`. `exitOnUnreadableState` only recognises `StateUnreadableError`, so the `SyntaxError` escapes as a stack trace. Settings load during composition at startup; macros load on first use today; devices load before command dispatch. The server never drains the recovery notices the helpers queue.

The boundary is the standalone server's data root, owned by the privileged server process. Nothing crosses to a client; the stop message names the store only.

## Goals / Non-Goals

**Goals:**
- Same durability and recovery for the standalone settings, macros and paired devices as on the desktop.
- A corrupt store with no good copy stops startup through the existing clean `exitOnUnreadableState` path.

**Non-Goals:**
- Automatic fresh start for the standalone server (the operator still moves the file, per the runbook).
- Other standalone files. Workspace, automations and push enrolments are already on the helpers; `server-instance.v1.json`, the session-origin record and the direct TLS certificate are not, and are left for their own change.
- Taking the data-root lease for commands other than `start`. They already read the device list before this change; see Risks.

## Decisions

Boundary crossed: the data root, owned by the privileged server process. The paired-device list is also the remote trust boundary: what it holds decides which devices may connect.

1. **Kinds match the desktop.** `settings.v1.json` → canonical store `server-settings`; `macros.v1.json` → canonical store `macros`; `remote-devices.v1.json` → secret store `remote-devices`. The issue's "use keepPrevious" applies to the canonical two. Devices keep no `.previous`, because rolling a revocation list back could re-admit a revoked device (ADR-0088 decision 2). Alternative considered: canonical for devices too — rejected for that reason.
2. **Validation as on the desktop, and a little stricter.** Settings must be a plain object; macros an object or the pre-revision array that `normalizeMacroState` accepts, so duplicate ids fall back to `.previous` instead of escaping as a macro error at startup. A device list must be an array that `RemoteDeviceAuthentication.restore` accepts, checked on a throwaway registry, as `electron/main.ts` does; otherwise a malformed record would pass the load and crash `restore` at startup. Anything else is corrupt, not silently replaced. Alternative: shape checks only for devices, rejected for that crash.
3. **Macros load at startup.** `cli.ts` awaits `macros.load()` right after creating the repository, as the desktop does, so a corrupt macros file with no copy stops startup rather than failing a client later. Alternative: keep the lazy load, rejected because a headless server would report ready and then fail on first macro use.
4. **The operator is told.** The server drains `takeStateRecoveryNotices()` and writes one line per notice to stderr, naming the store, never a path: after reading the device list (every command), after composition, just before the readiness line (stores read while starting), and before an unreadable-state exit. Alternative: the log sink only, rejected because stderr is where the operator already reads the unreadable-state message.
5. **Push follows trust.** After the device list loads, push enrolments for devices it no longer trusts are removed, as a device save already does (ADR-0060), so a reset list sends no banners to phones that must pair again. Alternative: wait for the next device save to prune, rejected because banners would reach untrusted phones until then.
6. **Reuse `exitOnUnreadableState`.** `loadCanonicalState` throws `StateUnreadableError`; the repositories may wrap it, and `unreadableStateStore` already reads `cause`. Alternative: a new exit path per store, rejected as duplicate.
7. **Move the factories to `standaloneStateFiles.ts`.** `cli.ts` runs the server at import, so tests cannot load it. The module is exported from the package index like `standaloneIdentity.ts`. Alternative: test only through the CLI, rejected as too slow to cover every scenario.
8. **Settings migration backup and directory creation unchanged.** `writeSettingsMigrationBackup` keeps its own file, and each save still creates the data root with mode 0700 first, since the durable helpers do not.
9. **Spec sync in this pull request.** `scripts/spec-coverage.mjs` reads only `openspec/specs/`, so the delta is synced there now; the change folder is archived later with `--skip-specs`.

## Risks / Trade-offs

- [A corrupt devices list forces every device to pair again] → That is the fail-closed contract, documented in the runbook; the corrupt file is kept for diagnosis, and push enrolments are pruned with it.
- [Commands other than `start` (status, pairing, approvals) read the device list without the data-root lease, so a corrupt list may be set aside by one of them] → They read it before this change too; the fail-closed outcome is the same whichever process reads first, and the corrupt file is kept. Leasing those commands is a separate change.
- [A read error (EACCES, EIO) on the device list is not caught before `start`'s cleanup path] → It already escaped before this change; ADR-0173 guarantees nothing on disk changes.
- [Parallel PR #1192 also edits `cli.ts`] → The factories move as one block; conflicts resolve by keeping both intents.

## Migration Plan

None needed: existing files load as before; the first save after upgrade creates `.previous`. Rollback to an older server ignores the extra files.

## Open Questions

None.
