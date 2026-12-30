## Why

Switching from Nightly to Stable during an update download can leave Install latest stuck. Desktop can offer the Nightly build as ready under Stable, with a release link that points to the wrong tag. The updater shares one active download across checks, so the Stable request can attach to the earlier Nightly transfer. See #1520.

## What Changes

- Cancel an in-progress payload transfer when the selected channel changes and wait for the updater to release it before checking the new channel.
- Disregard stale download progress and completion. Keep the confirmed Install latest action tied to the version it names and clear its progress when a different version completes.

## Capabilities

### Modified Capabilities

- `settings-shortcuts-and-desktop-integration` gains a requirement for changing Desktop update channels during downloads.

## Impact

Desktop updater orchestration and regression tests. The Electron main process continues to own feed selection, verification, and installation.
