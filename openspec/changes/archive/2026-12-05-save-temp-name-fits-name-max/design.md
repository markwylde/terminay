## Context

`FileBufferService.saveSparseFile` writes the new bytes to a temporary file in
the target's directory and then `rename`s it onto the canonical target, so a
reader ever sees either the old or the new bytes. The temporary name is built
at `electron/fileViewer/fileBufferService.ts` as
`` `.${basename}.${randomUUID()}.tmp` `` — roughly 42 bytes longer than the
target name. On a 255-byte `NAME_MAX` filesystem, any target basename of 214
bytes or more makes the temporary `open` fail with `ENAMETOOLONG` before a
single byte is written. The reproduction test saves a 220-byte-named file and
fails with exactly that error on the unchanged code.

The file is opened via its canonical path, which must resolve inside the
canonical project root; symlink and out-of-scope targets are rejected before
any temporary file is created.

## Goals / Non-Goals

**Goals:**

- Saving a file succeeds for every legal file name the filesystem accepts,
  including one at `NAME_MAX`.
- Keep the atomic write-plus-rename and the existing revision/replace checks.
- Keep the temporary file in the target's own directory and cleaned up on
  failure.

**Non-Goals:**

- Changing how the sparse edits themselves are applied, bounded, or validated.
- Changing the canonical-path, symlink, or project-scope checks.
- Supporting `NAME_MAX` values below the fixed temporary name length.
- Other name-derived temporary names that handle Terminay's own files rather
  than a user's (`electron/main.ts` preview download and bundle export, which
  keep the same bug, and `durableFile.ts`/`desktopInstanceIdentity.ts`, which
  are safe because their targets are fixed). Recorded as a follow-up.

## Decisions

**Use a fixed-length temporary name independent of the target name.**
The temporary path becomes
`` path.join(dirname(canonicalPath), `.terminay-save-${randomUUID()}.tmp`) ``,
a constant 55 bytes regardless of the target name. The directory is unchanged,
so the `rename` remains an atomic same-directory replace.

Alternatives considered:

- *Hash the target name* (e.g. `sha256(basename)`): also bounds the length, but
  adds hashing for no gain — a fixed prefix plus a UUID is shorter, simpler, and
  equally unique.
- *Truncate the long name and append the UUID*: still wastes a little of the
  name budget and adds branchy code for no benefit, since the temporary name
  does not need to resemble the target.
- *Use a short name with a bounded retry on `EEXIST`*: `randomUUID` collisions
  are not a practical concern, and `wx` already refuses to adopt an existing
  file, so no retry is needed.

**Rejected: write to a temp file in the system temp directory.** It would
break atomicity, because `rename` across filesystems is not atomic and cannot
replace the target in place.

**Boundary.** This decision crosses no authority boundary. The temporary file is
created in the same canonical project directory the target already resolved to,
only after the existing canonical-root, symlink, and project-scope checks have
passed; it grants no reach the save did not already have. Only the temporary
file's name changes.

## Risks / Trade-offs

- [A hard crash or power loss leaves a `.terminay-save-*.tmp` beside the target,
  and its name no longer shows which file it belonged to] → The `finally`/`catch`
  paths remove the temporary file on every handled failure, and `wx` prevents
  adopting a stale file; only an unhandled process death leaves one behind,
  where it is inert until the next save of that file. This is the accepted cost
  of no longer deriving the name from the target.
- [UUID collisions could make `open` fail with `EEXIST`] → The name includes a
  version-4 UUID; the previous name did too, and the exclusive create already
  guarded this. No regression.

## Migration Plan

Single-file production change with no data or protocol migration. Rollback is
reverting the one-line temporary-name construction.

## Open Questions

None.
