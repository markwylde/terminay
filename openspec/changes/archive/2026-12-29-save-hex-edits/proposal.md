## Why

A file edited in HEX becomes dirty, but Save rejects the draft and the byte changes cannot reach disk. Issue #1498 covers a small binary file and its edited byte.

## What Changes

- Save the exact bytes of an edited HEX draft using the file viewer's server-owned save flow.
- Check the file on disk and the shared server draft revision, and preserve the panel draft if the save is refused.
- Include a leading UTF-8 BOM in the bytes and offsets the HEX editor uses.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `file-viewer`: Saving a HEX draft persists its exact bytes and uses the shared save and conflict semantics.

## Impact

The renderer file gateway and shared file viewer client send byte drafts over the existing file-session commands.
