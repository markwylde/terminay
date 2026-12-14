# ADR-0204: Replacing a user's file keeps its mode and uses a fixed-length temporary name

Status: accepted
Date: 2026-12-13

## Context

Every write that replaces or creates a file the user owns — an editor save, a file explorer create, a Desktop download into a chosen folder — writes a temporary file beside the target and renames it over the target (ADR-0130, ADR-0195). Each host had its own copy of that write. The copies created the temporary file with mode 0600 and named it after the target plus a suffix, so every save reset a file's mode to 0600 and a name within 34 bytes of NAME_MAX could not be written at all (issue #1029). The sparse save had already moved to a fixed name and had drifted from the others.

## Decision

1. **One helper for whole-file writes.** A write that atomically replaces or creates a user's file from bytes in memory goes through `writeFileAtomically` in `@terminay/server-core`. Hosts do not write their own temporary-then-rename. The sparse save streams into its own handle and follows points 2 and 3 itself.
2. **Fixed-length temporary name** in the target's directory, never derived from the target's name.
3. **The replacement keeps the target's permission bits** (`mode & 0o777`). The temporary file of an existing target is written owner-only and given those bits with `fchmod` before the rename, so the umask cannot clear them and partial content is never readable by more people than the finished file. setuid, setgid and sticky bits are not carried. The replacement is a new file owned by the writing process's user and group; when that group differs from the target's, the group bits are capped at the target's other bits, so a save never opens the content to a group that could not read it. A filesystem that refuses the mode (EPERM, ENOTSUP, EOPNOTSUPP or ENOSYS from `fchmod`, as FAT and exFAT do) keeps its own. A new file gets the default permissions for the server's user (0666 filtered by the umask). A caller may fix the mode instead, for a file that must stay private.
4. **Desktop's streamed host save (ADR-0130) is outside this decision.** It writes a download the user placed through a save dialog; like a browser download, the result has new-file permissions even when it replaces a file. It already has a fixed-length temporary name.

## Alternatives rejected

- **Fix each host's copy.** The copies are how the bug and the drift happened.
- **Write in place.** Keeps the inode, ownership and mode, but a failed or interrupted write leaves a truncated file; the atomic save contract forbids that.
- **chmod after the rename.** Leaves the visible file with the wrong mode for a moment.

## Consequences

- Any name the filesystem accepts can be saved or created.
- A save keeps the executable bit and group permissions; Git sees no mode change.
- Ownership, ACLs, extended attributes and hard links are still not kept by a replace; that needs privileges or an in-place write.
- Terminay's own state files keep ADR-0088's durable-replace rule and their private mode; they are outside this decision.
