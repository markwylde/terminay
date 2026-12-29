## Why

One folder the server cannot read can make the entire Documentation pane unavailable, even when a project has a readable README and guides. This is reported in issue #1503.

## What Changes

- Skip a descendant folder when its directory listing fails and continue discovering documents in readable folders.
- Mark the catalog partial so the pane can show the documents found and indicate that discovery was incomplete.

## Capabilities

### Modified Capabilities

- `documentation-sidebar-and-editor` specifies how bounded discovery handles unreadable descendant folders.

## Impact

The server-side Documentation catalog reports an additional partial reason through the existing catalog response. The Documentation tree already renders partial catalogs.
