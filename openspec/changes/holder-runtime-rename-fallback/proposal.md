## Why

On Windows, persistent terminals can stop starting. When the copied holder runtime fails its check while a holder is still running from it (its files were damaged or removed on disk after the holder started), Windows refuses to rename or delete that directory. The rename that sets the damaged copy aside runs outside any error handling, so preparing the runtime throws and no new terminal can start until every old holder has gone (issue #772).

## What Changes

- When the damaged copy cannot be set aside because it is in use, the runtime is copied again under a unique name beside it, and new holders start from that copy. The damaged copy, and the holders running from it, are left alone.
- While the damaged copy stays in use, later preparations reuse a verified copy beside it instead of making another.
- Once the damaged copy is free, it is set aside and replaced under its usual name, as before.
- Pruning keeps the copy the current preparation returned, and every copy a holder still runs from, and removes the others. A copy pruning cannot remove no longer fails terminal start.
- A new ADR relaxes the in-force "every holder of one build runs from that build's single copy" rule for this recovery case.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-runtime-and-protocol`: adds the requirement that recovering a damaged holder runtime never fails because a holder is still running from it.

## Impact

- `electron/sessionHolderRuntime.ts`: `prepareHolderRuntime` falls back to a uniquely named copy and reports the directory it chose; `pruneHolderRuntimes` keeps that directory and tolerates directories it cannot remove.
- `electron/main.ts`: passes the prepared runtime's directory to pruning.
- `scripts/session-holder-runtime.test.mjs`: tests that simulate Windows refusing to rename or delete a directory in use.
- `openspec/adr/0189-…`: supersedes ADR-0095 (session holders) in part.
- Windows Desktop only. macOS, Linux and unpackaged builds do not copy the runtime and are unaffected.
