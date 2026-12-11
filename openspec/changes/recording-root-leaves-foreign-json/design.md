## Context

`TerminalRecordingService` (Electron main process) keeps a library index of every recording root the user has configured. At construction it walks each root for `.cast` and `.json` files to mark recordings that were still `recording` as `interrupted` and to give a sidecar-less cast its sidecar. `listRecordings` walks the same files. Both pass every `.json` to `parsePersistedMetadata`, which accepts any JSON object, fills defaults for missing fields, and, when the object is not a version-2 sidecar, writes the result back over the file. A recording root can be any folder the user picked, so the walk meets files that are not recordings.

Reproduced with a new unit test on unchanged code: a temporary root holding `project/package.json` (no sibling `.cast`) is replaced at service construction by a version-2 sidecar with `relativeCastPath: "package.cast"` and `recordingState: "interrupted"`.

The server's `NodeRecordingStorage.list()` reads every `.json` without a sibling cast and passes it to `normalizeMetadata` with the file's base name as a fallback id, so `package.json` becomes an unavailable recording `package`. It never writes these files.

The boundary is ADR-0011's server filesystem boundary as it applies to recordings: the recording services may only create, rewrite or delete recordings' own files inside retained roots. Writing into an arbitrary user file breaks it. The change narrows what the services touch; it adds no path, IPC or authority.

## Goals / Non-Goals

**Goals:**
- Neither recording service treats as metadata, lists, or rewrites a `.json` file that is not a recording sidecar.
- Older-format sidecars beside their cast are still upgraded by Desktop, and complete sidecars whose cast is missing are still listed as unavailable.

**Non-Goals:**
- Retiring the Desktop recording service or its older-format upgrade.
- Repairing files an earlier build already overwrote.
- Other pre-existing issues in the same code that the review raised: the cast-header fallback rewriting a malformed `<id>.json` beside a cast, the root `chmod` at registration, size-bounding sidecar reads, and the older-format `relativeCastPath` default ignoring the date directory. Each touches only files beside a cast or the root itself, not unrelated files, and is left for its own issue.

## Decisions

1. **A `.json` is a sidecar when its sibling cast is a regular file, or when it is a complete sidecar on its own.** A sibling is the same directory and base name with `.cast` (the layout both services write), checked with `lstat` so a directory or a symlink named `<id>.cast` does not count. A complete sidecar is a JSON object with a recording-metadata `version` (2, Desktop's format, or 3, the server's), a `recordingId` matching the opaque id pattern, and a string `relativeCastPath` that is relative, ends in `.cast` and resolves inside the root. Desktop checks this once, at the top of `parsePersistedMetadata`, so recovery and listing share it; the server checks it in the cast-less branch of `list`. Alternatives: require the sibling cast for every `.json` — rejected, because Desktop writes the sidecar before the cast stream opens, so a crash in between leaves a complete sidecar without a cast, and the spec requires such an entry to be listed as unavailable; retire the Desktop service — larger than the bug and out of scope.
2. **Desktop upgrades only with a sibling cast, and rewrites a cast-less file only when it is a complete sidecar.** An object that is neither returns `null` before any write. A complete version-2 sidecar is never "upgraded", so the only write to a cast-less file is recovery marking a complete sidecar `recording` → `interrupted`, which is the service's own file. Alternative: leave cast-less sidecars untouched on disk and report them `interrupted` in memory, as the server does — rejected for this fix because it changes Desktop recovery behaviour the spec already relies on, and the file it writes is the service's own.

3. **Desktop never rewrites a server-format (version 3) sidecar.** A standalone Terminay Server's default root is the same `~/Documents/TerminaySessions` as Desktop's, so Desktop can meet version-3 sidecars there. It lists them (with the fields it understands), and, as the server does, reports a cast-less one left `recording` as `interrupted` in memory only. It neither upgrades nor recovers them on disk, because writing its version-2 shape would drop the server's fields. Found in code review: accepting only version 2 hid such a cast-less sidecar from Desktop's list. Alternative: write version 3 from Desktop — rejected, Desktop does not own that format.

## Risks / Trade-offs

- [An older-format sidecar whose cast is gone is no longer listed by Desktop] → It has no replayable data; before this change it was listed as unavailable. Accepted: telling it apart from an unrelated JSON file needs the cast.
- [A foreign JSON file that looks like a complete sidecar] → It must carry the metadata version, an id-shaped `recordingId` and a relative `.cast` path inside the root; ordinary project files do not.
- [Startup still reads every cast-less `.json` under a root] → Pre-existing; reading is not writing. A size bound is listed as a non-goal.

## Migration Plan

None. Rollback is reverting the commit.
