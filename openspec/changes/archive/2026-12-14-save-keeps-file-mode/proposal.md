## Why

Saving a file in the editor silently changes it. Edit and save `deploy.sh` (mode 0755) and it comes back 0600: the script no longer runs and Git reports a mode change. Saving or creating a file whose name is 222–255 bytes fails with `ENAMETOOLONG`, although the filesystem accepts the name (issue #1029).

Both server hosts' `atomicWrite` (the Desktop-embedded server in `electron/serverTerminalAuthority.ts` and the standalone server in `apps/terminay-server/src/cli.ts`) write a temporary file with mode 0600 and rename it over the target, so the target's mode is lost. The temporary name is `<name>.terminay-<24 hex>`, 34 bytes longer than the target's, so a name within 34 bytes of NAME_MAX cannot be written. Desktop's single-payload host saves in `electron/main.ts` (preview download, Import & Export bundle) also derive their temporary name from the destination's.

## What Changes

- One shared atomic write helper in `@terminay/server-core` that every host uses to replace or create a whole file: a fixed-length temporary name beside the target that does not embed the target's name, written owner-only and given the target's permission bits with `fchmod` just before the rename, so the umask cannot clear them. A file that does not exist yet is created with the default permissions for the server's user. A caller may instead fix the mode (Desktop's bundle export keeps 0600).
- Both hosts' `atomicWrite` delegate to the helper.
- Desktop's preview-download and Import & Export bundle saves use the helper, so their temporary names are fixed-length too. A preview download that replaces a file keeps its mode; a bundle is always written 0600, as now.
- The sparse save keeps the file's mode exactly too: it writes its temporary file owner-only and sets the permission bits with `fchmod`, instead of creating it with a mode the umask filters.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `file-viewer`: a save, full or sparse, keeps the file's permission bits.
- `file-explorer-and-folder-tabs`: creating a file works for every name the filesystem accepts and gets the default mode for the server's user.

## Impact

- `packages/server-core/src/fileService/` — new atomic write helper, exported from the package index; `sparseSave.ts` sets its temporary file's mode.
- `electron/serverTerminalAuthority.ts`, `apps/terminay-server/src/cli.ts` — `atomicWrite` uses the helper.
- `electron/main.ts` — `savePreviewDownload` and `saveImportExportBundle` use the helper.
- Desktop's streamed host save (`electron/hostFileSaves.ts`, ADR-0130) already uses a fixed temporary name and is not changed.
- Tests: real-host tests for both servers (`scripts/file-save-keeps-mode.test.mjs`, `apps/terminay-server/test/standalone-file-save-mode.test.mjs`) and a unit test for the helper.
- No protocol, API or dependency change. Issue #1030 (moving `file.mutation-revision` and `file.save-sparse` into server-core) touches the same host code; this change keeps to the write itself.
