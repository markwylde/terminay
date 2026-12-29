## Context

Standalone Server and the Server embedded in Desktop both use `NodeRecordingStorage`. Its `registerRoot` reaches `privateDirectory` on recording start. The helper also runs for date directories and JSON writes, including the library index and recovery sidecars. The compatibility `TerminalRecordingService` exercised by the Desktop recording tests has analogous writes and also changes the configured root's mode during startup and listing.

## Goals / Non-Goals

- Respect the filesystem owner's permissions on existing directories, including a user-supplied library index parent.
- Keep new recording directories and files private on filesystems with POSIX modes.
- Keep Server ownership, file modes, and the paths used for persisted recordings and indexes.

## Decisions

Use recursive `mkdir` with `mode: 0o700` in `privateDirectory` and `ensurePrivateDirectory`. The filesystem applies the mode during creation even if two processes try to create the same folder. Root registration for discovery skips creation. The library index and sidecars continue to use private file modes for writes.

At the privileged filesystem boundary, resolve the date directory after creation and check it stays under the canonical configured root before opening a cast. A configured root may itself be an alias for a shared folder. Sidecars record paths relative to that canonical root. Server sets the final cast mode through the open descriptor, so the mode applies to the file it opened.

## Risks / Trade-offs

- A shared folder can grant other local users the ability to rename or remove its entries. Cast and sidecar modes protect file contents. A containment check rejects a date directory already pointing outside its root. Concurrent replacement by another local writer remains governed by the folder owner's filesystem policy.
- A restrictive process umask can narrow the requested directory mode. The creation request grants access only to the owner. Tests check the access bits and allow inherited setgid bits.
