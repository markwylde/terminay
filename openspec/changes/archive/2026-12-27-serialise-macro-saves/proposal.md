## Why

Saving a macro on two devices at the same time tells both that it worked but keeps only one (#1491). The macro repository checks the revision, waits for the file write and only then advances, so two overlapping commands both pass the check and the later write discards the earlier one.

## What Changes

- Macro commands (replace, upsert, remove, reset) are applied one at a time. A command that overlaps another is judged against the revision the earlier one produced: it is refused as a revision conflict, or, with no expected revision, applied on top.
- Overlapping first reads share one load, and the library counts as loaded only once any normalising backup and write have succeeded, so a command cannot race that write.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `macros`: "Server-owned revisioned macro persistence" states how overlapping commands behave.

## Impact

`packages/server-core/src/macroService/repository.ts`, used by both Terminay Server and the embedded server in Terminay Desktop. No protocol, file format or API change.
