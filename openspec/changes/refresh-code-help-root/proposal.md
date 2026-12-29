## Why

After someone changes a project's root and opens a file in the new folder,
code help can still report imports, definitions, and errors from the previous
folder. The server keeps reusing the project's language sessions with their
original working directory.

## What Changes

- Retire a project's language sessions when a different canonical root is
  committed. The next language request starts a session in the new folder.
- Preserve sessions when an edit is rejected before binding and for other projects.

## Capabilities

### Modified Capabilities

- `language-intelligence` ties session reuse to the current project root.

## Impact

The shared Server Core workspace and language services handle this for both the
standalone and embedded hosts. Protocol messages and extension APIs stay the
same.
