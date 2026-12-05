## Why

Saving a file whose name is 214 bytes or longer always fails. The atomic save
builds its temporary file name by appending `` `.` + name + `.` + UUID + `.tmp` ``
(about 42 extra bytes) to the target's own name, so any name that already
leaves less than that much room in the filesystem's 255-byte name limit
(`NAME_MAX`) makes the temporary `open` fail with `ENAMETOOLONG`. The user
cannot save the file at all, even though the file name itself is legal.

## What Changes

- The sparse atomic save builds its temporary file name from a short,
  fixed-length prefix plus a UUID, independent of the target file name, and
  still creates it in the target's own directory so the final `rename` stays
  atomic and on the same filesystem.
- Temporary-file uniqueness and cleanup-on-failure are unchanged; a failed
  write still removes the temporary file and leaves the target bytes untouched.
- A regression test saves a file with a 220-byte name through the service and
  asserts the write succeeds with no temporary file left behind.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `file-viewer`: the "Atomic save on disk" requirement states that a save whose
  target file name is at the platform's name limit still succeeds, replacing the
  file atomically and leaving no temporary file beside it.

## Impact

- Code: `electron/fileViewer/fileBufferService.ts` (temporary file name
  construction only; the sparse write, revision checks, and rename are
  unchanged).
- Tests: `scripts/file-viewer-performant.test.mjs`.
- No protocol, API, or dependency changes. Saves of shorter names behave the
  same, but the temporary file's name in the directory changes (visible to file
  watchers and `.gitignore` patterns).
