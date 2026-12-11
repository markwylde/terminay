## Why

Terminay can overwrite a user's own files. If the recording directory was ever set to a folder that holds other things, such as a project checkout, every Desktop launch replaces each `package.json` (or any other `.json`) anywhere under that folder with recording metadata, and keeps no backup (issue #1036). Listing recordings does the same, and both the Desktop and the server recording services show such files as phantom recordings.

The overwrite is in `electron/recording/service.ts`. Startup recovery (`recoverInterruptedRecordings`, run from the service constructor in `electron/main.ts`) and `listRecordings` collect every `*.json` under each remembered recording root. `parsePersistedMetadata` treats any JSON object that is not a version-2 sidecar as an older-format sidecar and upgrades it in place with `writeJsonAtomically`, without checking that a recording cast sits beside it. The server's `NodeRecordingStorage.list()` (`packages/server-core/src/recordingService/storage.ts`) does not write such files, but lists every cast-less `.json` whose base name looks like an id (`package`) as an unavailable recording.

## What Changes

- A `.json` file under a recording root is treated as recording metadata only when it is a sidecar: a regular-file cast with the same base name sits beside it (`<id>.json` next to `<id>.cast`), or it is a complete sidecar on its own (a recording-metadata version, an opaque `recordingId`, and a `relativeCastPath` that is relative, ends in `.cast` and stays inside the root). A complete sidecar whose cast is missing stays listed as unavailable, and Desktop startup recovery still marks one left `recording` as `interrupted`.
- Desktop: an older-format sidecar is upgraded in place only when its sibling cast exists. Any other `.json` is not parsed as metadata, listed, upgraded or marked interrupted.
- Desktop lists a server-format (version 3) sidecar found in a shared root but never rewrites it.
- Server: `NodeRecordingStorage.list()` lists a cast-less `.json` only when it is a complete sidecar.
- Tests: `scripts/recording-service.test.mjs` (in `npm run smoke` through `test:recording-service`) and `packages/server-core/test/recording-legacy-root.test.mjs` prove an unrelated `package.json` is byte-for-byte unchanged and not listed, and that older-format sidecars beside their cast and complete cast-less sidecars keep working.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `recording`: adds "Recording roots touch only recording files".

## Impact

- `electron/recording/service.ts` (sidecar recognition in startup recovery and listing).
- `packages/server-core/src/recordingService/storage.ts` (cast-less sidecar recognition in `list`).
- `scripts/recording-service.test.mjs`, `packages/server-core/test/recording-legacy-root.test.mjs`.
- No API, preload, IPC, settings or UI change. No new dependency.
