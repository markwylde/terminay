## Why

Re-running `terminay daemon install` to change an option, or a rolling-channel upgrade that resolves to the build already running, can make new terminals fail to open and leave the server unable to restart after a crash (#1076). Installing the same version again deletes the running server's release directory and recreates it, so for the length of that recursive delete `current/bin/node`, the PTY helper and `ui/` are missing. The install layout already promises that a versioned directory is never edited once verified; reinstalling breaks that promise.

## What Changes

- Installing an archive whose version directory already exists keeps that directory when it is a real directory, its manifest is byte-for-byte the archive's, and its tree matches a fresh unpack entry for entry with no symbolic link and no group/other write or setuid bits, and each listed file still matches the manifest. The freshly unpacked copy is discarded and nothing under `versions/<version>` is touched.
- Otherwise the CLI moves the existing entry aside into its private staging directory, moves the verified copy into place, and only then deletes the displaced copy. If moving the verified copy in fails, the displaced copy is moved back.
- The verified copy gets its `0755` mode before it is moved in, not after.
- Builds on #1074 (upgrade rolls back from any failure after stop) and #1075 (install keeps no bad download): their callers are unchanged and still go through `installArchive`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `daemon-cli`: adds a requirement that installing a version which is already present never deletes it in place, so a running server keeps its files.

## Impact

- `apps/terminay-cli/src/install.ts` (`installArchive`), used by `daemon install`, `daemon upgrade`, the upgrade helper, and the container upgrade.
- Tests in `apps/terminay-cli/test/install.test.mjs`; the main `daemon-cli` spec gains the requirement in the same pull request.
- No change to the archive format, the install record, the unit, or the `current` link.
