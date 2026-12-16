## Context

`installArchive` (`apps/terminay-cli/src/install.ts`) unpacks into `versions/.staging-XXXX`, validates the tree against its signed manifest, then runs `rm -r versions/<name>` followed by `rename(unpacked, versions/<name>)` and `chmod(versions/<name>, 0o755)`. When `<name>` is the version `current` points at — re-running `daemon install`, or a rolling channel resolving to the running revision — the running server's files vanish for as long as the recursive delete takes. `layout.ts` and the `Install layout` requirement say a versioned directory is immutable once verified.

#1074 and #1075 changed the callers (`commands/upgrade.ts`, `commands/install.ts`, `commands/containerUpgrade.ts`) around this function; they all go through `installArchive` and keep their behaviour.

## Goals / Non-Goals

**Goals:**
- Never recursively delete `versions/<name>` while installing.
- Keep an intact copy of the same build instead of replacing it.
- Repair a damaged or different copy with the shortest possible window and a way back on failure.

**Non-Goals:**
- Making the swap of a damaged active directory fully atomic. Linux `renameat2(RENAME_EXCHANGE)` is not reachable from Node without a native addon; a damaged active copy is already broken, so a two-rename window is acceptable.
- Serialising concurrent installs of the same version (`daemon install` holds no lock against the upgrade helper). That race predates this change and is no worse after it.
- Cleaning `.staging-*` directories left by a crash; `installedVersions` already ignores dot-prefixed entries.
- Uninstall, which removes the whole versions tree by design.

## Decisions

1. **Reuse when the installed copy is the same build and intact.** `lstat(versions/<name>)` must be a real directory (not a symlink) with mode `0755`; its `artifact-manifest.json` must be byte-identical to the unpacked archive's; `validateUnpackedArchive` must pass on it; and each listed file's permission bits must equal those of the same file in the freshly unpacked copy, so a lost execute bit on `bin/node` or the PTY helper counts as damage. Then the existing directory is returned and the staging cleanup deletes the new copy. Comparing manifest bytes makes "same build" exact. Comparing modes with the fresh unpack rather than the manifest keeps the reuse decision equal to what a reinstall would have produced under the installing account's umask. Alternative considered: compare version/revision only — rejected, because a damaged or hand-edited copy would then be kept. The reused directory still satisfies `Archive verification`: it was verified when unpacked and has just been re-hashed.
2. **Otherwise, move aside, then move in.** `chmod(unpacked, 0o755)` first. If `versions/<name>` exists (any entry type), rename it into the scratch staging directory under `<root>.displaced`, a name that cannot equal the unpacked root, then rename the verified copy into place. If that second rename fails, rename the displaced copy back and rethrow the original error; if the restore also fails, throw an error naming both, and the displaced copy stays in the staging directory instead of being deleted. A fresh install skips the move aside. The existing `finally { rm(scratch) }` deletes the displaced copy. Alternative considered: `.old-<name>` beside the versions — rejected, because inside scratch it reuses the existing cleanup and stays out of `installedVersions`.
3. **Apply to every existing version, not only the active one.** The previous version kept for rollback deserves the same protection, and checking `current` would add a race with `activate` for no benefit.
4. **A test seam for the rename.** `installArchive` takes an optional `rename` so a test can fail the move-in and prove the restore. Production callers never pass it.

No security boundary changes: the files are still only those proven against the signed manifest, the symlink check keeps the reused path inside the prefix, and the work stays inside the install prefix owned by the installing account.

## Risks / Trade-offs

- [Reinstalling re-hashes the existing tree, doubling hash time] → Same cost already paid for the unpacked copy; only when the version directory exists.
- [A crash between the two renames leaves `versions/<name>` missing, with the old copy inside `.staging-*`] → Only on the replace path; `current` then dangles exactly as it would mid-`rm -r` before, and re-running install restores it.
- [A same-name upgrade that took the replace path does not restart the server (`upToDate`)] → The name pins the same version and revision, so the running process keeps its open files and new spawns use equivalent files; no restart is needed.
- [Deleting the displaced copy fails after the swap] → The install reports the error as before; the verified copy is already in place and the leftover sits under an ignored `.staging-*` name.
