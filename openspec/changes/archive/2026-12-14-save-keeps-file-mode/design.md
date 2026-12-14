## Context

A file session save and a file explorer create both end in the host storage's `atomicWrite(path, bytes, signal)` (`FileSessionStorage` / `FileCatalogStorage` in `packages/server-core/src/fileService`). Each server host supplies its own:

- Desktop-embedded server: `nodeFileCatalogStorage.atomicWrite` in `electron/serverTerminalAuthority.ts`.
- Standalone server: the storage built in `createDefaultProjectFileServices` in `apps/terminay-server/src/cli.ts`.

Both do `writeFile(`${path}.terminay-${24 hex}`, bytes, { flag: 'wx', mode: 0o600 })` then `rename`. The replacement therefore always has mode 0600, and the temporary name is 34 bytes longer than the target's. The sparse save (`sparseSave.ts`) already uses a fixed name (`.terminay-save-<uuid>.tmp`) but creates its temporary file with the target's full mode, which the umask filters (0664 becomes 0644 under umask 022) and which carries setuid/setgid bits. Desktop's single-payload saves in `electron/main.ts` use `.<name>.<uuid>.download`. Desktop's streamed host save (`electron/hostFileSaves.ts`) already uses `.terminay-<uuid>.download` and writes downloads chosen in a save dialog.

All of this runs in privileged server or Electron main code; the renderer never names a temporary path, so no renderer/host boundary moves (ADR-0011).

## Goals / Non-Goals

**Goals:**

- A save or create keeps working for every name up to NAME_MAX.
- A replaced file keeps its permission bits exactly, independent of the umask, and its content is never readable by more people while it is being written than after.
- One implementation for whole-file writes, shared by both server hosts and Desktop's single-payload saves.

**Non-Goals:**

- Keeping ownership, ACLs, extended attributes or hard links. A rename replaces the inode; keeping those needs privileges or an in-place write, which loses atomicity. This was already true.
- Settings, macro and other Terminay state files: their names are fixed and short and they are private on purpose (ADR-0088).
- Desktop's streamed host save (ADR-0130): it writes in chunks through its own handle, already has a fixed temporary name, and writes a download the user placed; it is not changed.
- Moving `file.mutation-revision` / `file.save-sparse` registration (issue #1030).
- Windows modes. Windows has only a read-only attribute; `fchmod` there sets or clears it from the owner write bit, which is what keeping the mode means on that platform. The mode tests skip on Windows.

## Decisions

1. **Helper in `@terminay/server-core` (`fileService/atomicFileWrite.ts`).** Exports `writeFileAtomically(destination, bytes, { signal, mode })` and `atomicTemporaryPath(destination)`, re-exported from the package index. Both hosts already depend on server-core (`electron/main.ts` imports its sources directly; `cli.ts` through the package). Alternative: fix each host's copy — that is how the copies drifted; rejected.

2. **Temporary name `.terminay-<24 hex>.tmp` in the target's directory.** 38 bytes whatever the target's name, so any name the filesystem accepts can be written; 96 random bits make a collision negligible. Same directory keeps the rename on one filesystem and atomic. A leading dot keeps an interrupted write out of most listings.

3. **Mode.**
   - Existing target: `stat` it first. The temporary file is created `wx` with mode 0600, written, then given `target.mode & 0o777` with `FileHandle.chmod` before it is closed and renamed. The content is owner-only while incomplete, and the final bits are exact because `fchmod` ignores the umask. setuid, setgid and sticky bits are dropped: the kernel clears setuid/setgid when an unprivileged process writes a file, and an in-place edit would lose them the same way.
   - Missing target: created `wx` with 0666, which the umask filters, like any new file. A new file's final permissions are the same as its temporary file's, so nothing is exposed.
   - A caller may pass `mode` to fix the final permissions whatever the target had. The bundle export passes 0600, keeping the protection it has today for plain-text item content (server-import-export, "Secrets and literal content").
   - The replacement is a new inode owned by the server's user and group. When its group differs from the target's, the group bits are capped at the target's other bits (`keptPermissionBits`): members of the new group were "other" to the old file, so a save never lets them read what they could not. Owner bits go to the server's user, who could already write the file.
   - `fchmod` errors `EPERM`, `ENOTSUP`, `EOPNOTSUPP` and `ENOSYS` leave the filesystem's own mode; any other error fails the save. On a file this process has just created, `EPERM` comes from a filesystem that cannot hold that mode: FAT and exFAT mounts refuse any chmod their `fmask` does not allow, and before this change such saves succeeded because a create mode is silently ignored there.
   Alternatives: create the temporary file with the target's mode (exposes partial content to the group, and the umask filters it); `chmod` after the rename (the visible file has the wrong mode for a moment). Rejected.

4. **Failures.** A `stat` error other than `ENOENT` fails the write before anything is created. A target that is not a regular file fails before writing (`EISDIR` for a directory). The temporary file is removed only if this call created it, after its handle is closed (Windows cannot remove an open file), so an `EEXIST` never removes someone else's file. The signal is checked before the write and before the rename, never after the rename: once the file is replaced, the write has happened and reports success.

5. **Durability.** The temporary file is `fsync`ed before the rename, as the sparse save does. The directory is not flushed; ADR-0088's full durable-replace rule is for Terminay's state files, and user documents are outside it.

6. **Links.** The helper `stat`s, so it follows links. Session saves and creates pass the canonical target (the resolver resolves links before the write, per "Saving through a symbolic link keeps the link"), so there is no link to follow. A Desktop dialog destination that is a link is replaced by a regular file, as before, now with the link target's mode.

7. **Desktop single-payload saves use the helper.** `savePreviewDownload` and `saveImportExportBundle` lose their name-derived temporary names; the bundle passes `mode: 0o600`. A new preview download gets new-file permissions (0644 under umask 022) instead of 0600, as a browser download and the streamed host save already do; a download that replaces a file keeps that file's mode.

8. **Sparse save** keeps its own streaming loop and temporary name, creates the temporary file 0600 and applies the same kept bits (`keptPermissionBits`) with `FileHandle.chmod` before its `sync`. Nothing else in it changes, to stay clear of issue #1030.

## Risks / Trade-offs

- [A target replaced between the helper's stat and its rename keeps the earlier mode] → The file session's pre-save check (ADR-0195) already refuses a save whose disk changed; the window is the one it already has.
- [Files created from the explorer are now readable per the umask, not 0600] → That is what every editor and `touch` does; a server that wants private files runs with a private umask. Stated in the file-explorer spec.
- [Parallel issue #1030 edits the same host files] → The change is confined to the `atomicWrite` bodies; origin/main is merged before pushing.
