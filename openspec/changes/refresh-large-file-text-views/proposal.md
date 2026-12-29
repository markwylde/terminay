## Why

After a project root changes, Performant text can show lines from the previous folder or fail to open a file that exists in the current folder. The server line index keeps using the content service it first saw for that project ID.

## What Changes

- Resolve Performant text metadata and lines from the project's current root on each request.
- Bind the lifetime of each project text index to the content service that owns its root.

## Capabilities

### Modified Capabilities

- `file-viewer` specifies which root supplies Performant text metadata and lines after a project root change.

## Impact

The shared server-core content adapter serves the standalone and Desktop-embedded hosts. The existing file protocol carries the same requests and responses.
