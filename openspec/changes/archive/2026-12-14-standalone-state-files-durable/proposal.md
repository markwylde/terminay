## Why

After a power loss, a standalone Terminay server can refuse to start, every time, with a stack trace. A settings change, a macro edit or a device pairing that was being saved can come back as an empty or zero-filled file. The server then stops on a JSON parse error, sets nothing aside and has no earlier copy to fall back to, so the operator has to find the file by hand (Gitea #1043).

Technically, the standalone server's own settings (`settings.v1.json`), macros (`macros.v1.json`) and paired devices (`remote-devices.v1.json`) are still written with a plain `writeFile` and `rename`, with no flush and no `.previous`, and read with a `JSON.parse` that rethrows everything but a missing file. The desktop already reads and writes the same stores through the durable-file helpers (ADR-0088, ADR-0173); the standalone server never moved onto them.

## What Changes

- The standalone server's settings and macros are canonical state: each save is flushed to stable storage and keeps the last good copy as `<file>.previous`. A corrupt file falls back to `.previous` and is kept aside as `<file>.corrupt-<timestamp>`.
- The server reads its macros at startup, as the desktop does, so a corrupt macros file cannot fail later, mid-session. A corrupt settings or macros file with no good `.previous` stops startup with the store's name (`server-settings`, `macros`) and exit status 1, never a stack trace, and changes nothing on disk, as a corrupt workspace already does.
- The paired-devices list is a revocation store: each save is flushed, it keeps no `.previous`, and a corrupt list, or one the device registry would refuse, is kept aside and reads as no devices, so every device pairs again. It never rolls back to an older list that could re-admit a revoked device.
- After startup the server writes one line to stderr for each store it restored from `.previous` or reset, so the operator is told (ADR-0088).
- A read that fails for a reason other than the bytes (EMFILE, EIO, EACCES) still changes nothing on disk (ADR-0173).
- The three file stores move out of `cli.ts` into `standaloneStateFiles.ts`, so they can be tested without starting the CLI.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-runtime-and-protocol`: adds "Standalone settings, macros and paired devices survive power loss", which pins the standalone server's three stores to the durable write and the recover-by-kind read that "Canonical state durability" and "Corrupt state preservation" already require.

## Impact

- `apps/terminay-server/src/cli.ts`, `apps/terminay-server/src/stateUnreadable.ts`, new `apps/terminay-server/src/standaloneStateFiles.ts`, `apps/terminay-server/src/index.ts`.
- Uses `loadCanonicalState`, `loadSecretStateSync`, `writeFileDurably` and `writeFileDurablySync` from `@terminay/server-core`. No new dependency, no protocol change.
- Data root files gain `settings.v1.json.previous` and `macros.v1.json.previous`. Existing files load unchanged.
- `docs/operations/standalone-server.md` lists settings and macros among the canonical files that have a `.previous`.
- New test `apps/terminay-server/test/standalone-state-files.test.mjs`.
- The delta is synced into `openspec/specs/server-runtime-and-protocol/spec.md` in this change's pull request so the `@covers` tags resolve; the change folder is archived afterwards without re-applying it.
