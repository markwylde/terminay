## Why

A person installing a package is told it was refused because another package owns its extension id, but by then the refused code has already run as the installed extension, with its data folder and secret scope (#1485). The server compared owners only after probing the package.

## What Changes

- The server checks which package owns the extension id before it probes a new package.
- A refused install runs none of the package's code and leaves the installed extension, its host and the registry as they were.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `extension-platform`: a package claiming an id owned by another package is refused before any of its code runs.

## Impact

`packages/server-core/src/extensions/installer.ts`. npm and uploaded installs and updates share this path; a refusal also leaves no package directory behind. Release built-ins are unaffected. No protocol or data format change.
