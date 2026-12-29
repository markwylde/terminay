## Why

Uninstalling an extension reports an error even after the extension is gone. Updating a disabled extension, rolling it back, or removing its npm override can make Settings report it as Failed.

## What Changes

- Return the updated extension list after uninstall and stop any remaining host for the removed extension.
- Keep disabled extensions stopped when an update, rollback, or override removal selects a slot. Publish the committed revision without carrying over a prior runtime failure.
- Activate the selected slot for enabled extensions and continue to report genuine activation failures.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `extension-platform` gains explicit outcomes for uninstall and slot changes while disabled.
- `built-in-extensions` specifies the runtime outcome when removing an override.

## Impact

Terminay Server's extension management commands return the corrected registry and runtime state through the existing protocol.
